import { supabase } from "../config/supabase.js";
import { assertProjectAccess } from "./projectAccessService.js";
import { sendInvitationEmail } from "./invitationEmailService.js";
import { normalizeInvitationInput } from "../utils/invitationValidation.js";
import { createInvitationToken, hashInvitationToken } from "../utils/invitationToken.js";

const INVITATION_COLUMNS =
  "id, invited_email, role, scope, project_id, personal_note, token_hash, status, expires_at, created_at";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class InvitationServiceError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function createInvitations(inviterId, inviterEmail, input) {
  const invitation = normalizeInvitationInput(input, inviterEmail);
  let project = null;

  if (invitation.scope === "project") {
    project = await assertProjectAccess(inviterId, invitation.project_id, {
      allowedStatuses: ["active"],
      allowedRoles: ["owner", "admin"],
    });
    const { data, error } = await supabase
      .from("projects")
      .select("id, project_name")
      .eq("id", project.id)
      .single();
    if (error) throw error;
    project = data;
  }

  const tokenByHash = new Map();
  const rows = invitation.emails.map((invitedEmail) => {
    const { token, tokenHash } = createInvitationToken();
    tokenByHash.set(tokenHash, token);
    return {
      inviter_id: inviterId,
      invited_email: invitedEmail,
      role: invitation.role,
      scope: invitation.scope,
      project_id: invitation.project_id,
      personal_note: invitation.personal_note,
      token_hash: tokenHash,
    };
  });

  const { data: savedInvitations, error: insertError } = await supabase
    .from("invitations")
    .insert(rows)
    .select(INVITATION_COLUMNS);
  if (insertError) throw insertError;

  const results = { created: 0, failed_emails: [], invitation_ids: [] };
  for (const savedInvitation of savedInvitations || []) {
    results.invitation_ids.push(savedInvitation.id);
    const token = tokenByHash.get(savedInvitation.token_hash);
    try {
      await sendInvitationEmail({
        invitation: savedInvitation,
        inviterEmail,
        projectName: project?.project_name,
        token,
      });
      results.created += 1;
    } catch (emailError) {
      console.error("[INVITATION EMAIL] Could not send invitation:", {
        invitationId: savedInvitation.id,
        code: emailError.code || "EMAIL_SEND_FAILED",
        message: emailError.message || "Unknown email delivery error.",
      });
      const { error: revokeError } = await supabase
        .from("invitations")
        .update({ status: "revoked", responded_at: new Date().toISOString() })
        .eq("id", savedInvitation.id)
        .eq("status", "pending");
      if (revokeError) {
        console.error("[INVITATION EMAIL] Failed invitation could not be revoked:", {
          invitationId: savedInvitation.id,
          code: revokeError.code || "UNKNOWN",
          message: revokeError.message || "Unknown database error.",
        });
      }
      results.failed_emails.push(savedInvitation.invited_email);
    }
  }

  if (results.created + results.failed_emails.length !== invitation.emails.length) {
    throw new Error("The invitation database returned an incomplete batch.");
  }
  return results;
}

export async function acceptInvitation(userId, email, token) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) {
    throw new InvitationServiceError(400, "INVALID_INVITATION", "This invitation link is invalid or incomplete.");
  }
  if (typeof email !== "string" || !email.trim()) {
    throw new InvitationServiceError(400, "ACCOUNT_EMAIL_REQUIRED", "Your signed-in account does not have an email address.");
  }

  const { data, error } = await supabase.rpc("accept_bzade_invitation", {
    p_token_hash: hashInvitationToken(token),
    p_user_id: userId,
    p_email: email.trim().toLowerCase(),
  });

  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") {
      throw new InvitationServiceError(
        503,
        "INVITATION_SETUP_REQUIRED",
        "Invitation access is not configured yet. Ask the workspace owner to apply the invitation database setup.",
      );
    }
    throw error;
  }

  const failures = {
    INVALID_INVITATION: [404, "This invitation link is invalid."],
    INVITATION_NOT_PENDING: [409, "This invitation has already been used or revoked."],
    INVITATION_EXPIRED: [410, "This invitation has expired. Ask the sender for a new one."],
    INVITATION_EMAIL_MISMATCH: [403, "Sign in with the email address this invitation was sent to."],
    INVITATION_ROLE_UNSUPPORTED: [409, "This invitation role is no longer supported."],
    INVITATION_PROJECT_UNAVAILABLE: [410, "The invited project is no longer available."],
    INVITATION_SCOPE_UNSUPPORTED: [409, "This invitation scope is no longer supported."],
    ALREADY_A_MEMBER: [409, "You already have access to this workspace or project."],
  };
  const failure = failures[data?.code];
  if (failure) throw new InvitationServiceError(failure[0], data.code, failure[1]);
  if (data?.code !== "ACCEPTED") {
    throw new InvitationServiceError(500, "INVITATION_ACCEPT_FAILED", "Could not accept this invitation.");
  }
  return data;
}

async function assertProjectOwner(ownerUserId, projectId) {
  if (!UUID_PATTERN.test(String(projectId || ""))) {
    throw new InvitationServiceError(400, "INVALID_PROJECT", "A valid project is required.");
  }
  const { data, error } = await supabase
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("user_id", ownerUserId)
    .in("status", ["active", "paused"])
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw new InvitationServiceError(404, "NOT_FOUND", "Project not found or you do not have permission to manage its members.");
  }
}

export async function listProjectMembers(ownerUserId, projectId) {
  await assertProjectOwner(ownerUserId, projectId);
  const { data: memberships, error } = await supabase
    .from("workspace_memberships")
    .select("id, user_id, project_id, role, created_at")
    .eq("owner_user_id", ownerUserId)
    .is("removed_at", null)
    .or(`project_id.eq.${projectId},project_id.is.null`)
    .order("created_at", { ascending: true });
  if (error) throw error;

  const userIds = [...new Set((memberships || []).map((membership) => membership.user_id))];
  if (userIds.length === 0) return [];
  const { data: users, error: usersError } = await supabase
    .from("users")
    .select("id, email")
    .in("id", userIds);
  if (usersError) throw usersError;

  const emails = new Map((users || []).map((user) => [user.id, user.email]));
  return (memberships || []).map((membership) => ({
    ...membership,
    email: emails.get(membership.user_id) || null,
    scope: membership.project_id ? "project" : "account",
  }));
}

export async function removeProjectMember(ownerUserId, projectId, membershipId) {
  await assertProjectOwner(ownerUserId, projectId);
  if (!UUID_PATTERN.test(String(membershipId || ""))) {
    throw new InvitationServiceError(400, "INVALID_MEMBERSHIP", "A valid member is required.");
  }

  const { data, error } = await supabase.rpc("remove_bzade_membership", {
    p_owner_user_id: ownerUserId,
    p_project_id: projectId,
    p_membership_id: membershipId,
    p_removed_by: ownerUserId,
  });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") {
      throw new InvitationServiceError(
        503,
        "INVITATION_SETUP_REQUIRED",
        "Invitation access is not configured yet. Ask the workspace owner to apply the invitation database setup.",
      );
    }
    throw error;
  }
  if (data?.code === "MEMBER_NOT_FOUND") {
    throw new InvitationServiceError(404, "MEMBER_NOT_FOUND", "This active member was not found for the project.");
  }
  if (data?.code !== "REMOVED") {
    throw new InvitationServiceError(400, "MEMBER_REMOVE_FAILED", "Could not remove this project member.");
  }
  return data;
}
