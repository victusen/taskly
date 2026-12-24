import crypto from "node:crypto";

import { supabase } from "../config/supabase.js";

import {
  createGoogleAuthorizationUrl,
  exchangeGoogleCode,
  getGoogleAccount,
} from "../services/googleOAuthService.js";

import {
  createGoogleConnection,
  assertProjectCanConnect,
  assertOwnedProject,
} from "../services/emailConnectionService.js";
import {
  assertUserApiKey,
  setUserApiKeyEmailConnection,
} from "../services/apiKeyService.js";
import { assertProjectAccess } from "../services/projectAccessService.js";
import { upsertGoogleSheetsDatabase } from "../services/scheduleDatabaseService.js";

import {
  hashState,
} from "../utils/credentialCrypto.js";

const STATE_EXPIRY_MINUTES = 10;

const FRONTEND_URL = (process.env.FRONTEND_URL || "https://bzade.app").replace(/\/+$/, "");
const GOOGLE_DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const projectBack = (result, projectId, connectionId = null) => {
  const params = new URLSearchParams({ project: projectId, google: result });
  if (connectionId) params.set("google_connection_id", connectionId);
  return   `${FRONTEND_URL}/schedules?${params}`;
};

export async function startGoogleOAuth(
  req,
  res,
  purposeOverride = null,
) {
  try {
    const userId = req.user.id;
    const purpose = purposeOverride || (req.query.purpose === "database" ? "database" : "mail");
    const projectId = req.query.project_id;
    const apiKeyId = req.query.api_key_id ?? null;
    if (typeof projectId !== "string") {
      return res.status(400).json({
        success: false,
        message: "A valid project is required to connect Google.",
      });
    }
    if (apiKeyId !== null) {
      if (purpose === "database") {
        return res.status(400).json({
          success: false,
          code: "INVALID_API_KEY",
          message: "An API key cannot be linked to a Google Sheets connection.",
        });
      }
      await assertUserApiKey(userId, apiKeyId);
    }
    if (purpose === "database") {
      await assertProjectAccess(userId, projectId, {
        allowedStatuses: ["active", "paused"],
        allowedRoles: ["owner", "admin"],
      });
    } else {
      await assertProjectCanConnect(userId, projectId);
    }

    const nonce = crypto.randomBytes(32).toString("hex");
    const state = `${nonce}.project.${projectId}${purpose === "database" ? ".database" : ""}${apiKeyId ? `.apikey.${apiKeyId}` : ""}`;

    const stateHash =
      hashState(state);

    const expiresAt =
      new Date(
        Date.now() +
        STATE_EXPIRY_MINUTES * 60 * 1000
      ).toISOString();

    const { error } =
      await supabase
        .from("oauth_states")
        .insert({
          user_id: userId,
          provider: "google",
          state_hash: stateHash,
          expires_at: expiresAt,
        });

    if (error) {
      throw error;
    }

    const authorizationUrl = createGoogleAuthorizationUrl(state, { purpose });

    return res.status(200).json({
      success: true,
      authorizationUrl,
    });

  } catch (error) {
    if (error?.status && error?.code) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    console.error(
      "[GOOGLE OAUTH START]",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Unable to start Google connection.",
    });
  }
}

export function startGoogleSheetsOAuth(req, res) {
  return startGoogleOAuth(req, res, "database");
}

export async function googleOAuthCallback(req, res) {
  let databaseProjectId = null;
  const projectIdFromState = { value: null };
  let apiKeyIdFromState = null;
  req.auditContext = {
    action: "google_oauth.callback",
  };
  const resultUrl = (result) =>
    projectIdFromState.value
      ? projectBack(result, projectIdFromState.value)
      : `${FRONTEND_URL}/dashboard?google=${result}`;

  try {
    const { code, state, error: oauthError } = req.query;

    const stateMatch = typeof state === "string"
      ? state.match(/^([a-f0-9]{64})\.project\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\.database)?(?:\.apikey\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))?$/i)
      : null;
    if (!stateMatch) {
      return res.status(400).send("Invalid OAuth state.");
    }
    projectIdFromState.value = stateMatch[2];
    databaseProjectId = stateMatch[3] ? stateMatch[2] : null;
    apiKeyIdFromState = stateMatch[4] || null;
    if (databaseProjectId && apiKeyIdFromState) {
      return res.status(400).send("Invalid OAuth state.");
    }
    req.auditContext = {
      ...req.auditContext,
      action: databaseProjectId ? "google_sheets.connect" : "email_connection.google.connect",
      projectId: projectIdFromState.value,
    };

    // Finds the state and marks it used in one statement, so it works only once.
    const now = new Date().toISOString();

    const { data: oauthState, error } = await supabase
      .from("oauth_states")
      .update({ consumed_at: now })
      .eq("state_hash", hashState(state))
      .eq("provider", "google")
      .is("consumed_at", null)
      .gt("expires_at", now)
      .select("id, user_id")
      .maybeSingle();

    if (error || !oauthState) {
      req.auditContext = {
        ...req.auditContext,
        outcome: "failure",
        resultCode: "invalid_or_expired_oauth_state",
      };
      return res.status(400).send("Invalid, used or expired OAuth request.");
    }
    req.auditContext = {
      ...req.auditContext,
      userId: oauthState.user_id,
    };

    if (databaseProjectId) {
      await assertProjectAccess(oauthState.user_id, projectIdFromState.value, {
        allowedStatuses: ["active", "paused"],
        allowedRoles: ["owner", "admin"],
      });
    } else {
      await assertOwnedProject(oauthState.user_id, projectIdFromState.value);
    }

    if (oauthError) {
      req.auditContext = {
        ...req.auditContext,
        outcome: "failure",
        resultCode: "google_oauth_denied",
      };
      return res.redirect(resultUrl(databaseProjectId ? "database_cancelled" : "cancelled"));
    }

    if (typeof code !== "string" || !code) {
      req.auditContext = {
        ...req.auditContext,
        outcome: "failure",
        resultCode: "google_oauth_code_missing",
      };
      return res.redirect(resultUrl(databaseProjectId ? "database_failed" : "failed"));
    }

    const { client, tokens } = await exchangeGoogleCode(code);

    if (
      databaseProjectId &&
      !String(tokens.scope || "").split(" ").includes(GOOGLE_DRIVE_FILE_SCOPE)
    ) {
      req.auditContext = {
        ...req.auditContext,
        outcome: "failure",
        resultCode: "missing_drive_scope",
      };
      return res.redirect(resultUrl("missing_drive_scope"));
    }
    if (!databaseProjectId && !String(tokens.scope || "").split(" ").includes("https://www.googleapis.com/auth/gmail.send")) {
      req.auditContext = {
        ...req.auditContext,
        outcome: "failure",
        resultCode: "missing_gmail_scope",
      };
      return res.redirect(resultUrl("missing_scope"));
    }

    client.setCredentials(tokens);
    const account = await getGoogleAccount(client);

    let connection;
    if (databaseProjectId) {
      connection = await upsertGoogleSheetsDatabase({
        userId: oauthState.user_id,
        projectId: projectIdFromState.value,
        account,
        tokens,
      });
    } else {
      await assertProjectCanConnect(oauthState.user_id, projectIdFromState.value);
      connection = await createGoogleConnection({
        projectId: projectIdFromState.value,
        email: account.email,
        tokens,
      });
      if (apiKeyIdFromState) {
        await setUserApiKeyEmailConnection(
          oauthState.user_id,
          apiKeyIdFromState,
          connection.id,
        );
      }
    }

    console.log("[GOOGLE OAUTH] Connected", {
      userId: oauthState.user_id,
      connectionId: connection.id,
    });
    req.auditContext = {
      ...req.auditContext,
      outcome: "success",
      resultCode: "connected",
      connectionId: connection.id,
      connectedAccountEmail: account.email,
    };

    return res.redirect(databaseProjectId
      ? projectBack("database_connected", projectIdFromState.value, connection.id)
      : resultUrl("connected"));
  } catch (error) {
    req.auditContext = {
      ...req.auditContext,
      outcome: "failure",
      resultCode: error?.code || "google_oauth_callback_failed",
    };
    console.error("[GOOGLE OAUTH CALLBACK]", error);
    return res.redirect(resultUrl(databaseProjectId ? "database_failed" : "failed"));
  }
}