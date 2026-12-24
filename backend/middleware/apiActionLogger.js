import { randomUUID } from "node:crypto";

const ACTIONS = [
  ["POST", /^\/api\/schedules\/generate-email\/?$/, "email_template.generate"],
  ["POST", /^\/api\/schedules\/send-now\/?$/, "schedule.send_now"],
  ["POST", /^\/api\/schedules\/?$/, "schedule.create"],
  ["GET", /^\/api\/schedules\/?$/, "schedule.list"],
  ["PATCH", /^\/api\/schedules\/[^/]+\/?$/, "schedule.update"],
  ["POST", /^\/api\/schedules\/[^/]+\/pause\/?$/, "schedule.pause"],
  ["POST", /^\/api\/schedules\/[^/]+\/resume\/?$/, "schedule.resume"],
  ["DELETE", /^\/api\/schedules\/[^/]+\/?$/, "schedule.cancel"],
  ["POST", /^\/api\/email-assets\/presign\/?$/, "email_images.prepare_upload"],
  ["POST", /^\/api\/api-keys\/?$/, "api_key.create"],
  ["GET", /^\/api\/api-keys\/?$/, "api_key.list"],
  ["GET", /^\/api\/google-sheets\/oauth\/start\/?$/, "google_sheets.connect.start"],
  ["GET", /^\/api\/email-connections\/google\/start\/?$/, "email_connection.google.start"],
  ["GET", /^\/api\/email-connections\/google\/callback\/?$/, "google_oauth.callback"],
  ["POST", /^\/api\/invitations\/accept\/?$/, "invitation.accept"],
  ["POST", /^\/api\/invitations\/?$/, "invitation.send"],
  ["GET", /^\/api\/invitations\/projects\/[^/]+\/members\/?$/, "project.members.list"],
  ["DELETE", /^\/api\/invitations\/projects\/[^/]+\/members\/[^/]+\/?$/, "project.member.remove"],
];

function safeId(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const result = String(value).trim();
  return result && result.length <= 200 && !/[\u0000-\u001f\u007f]/.test(result)
    ? result
    : null;
}

function firstValue(...values) {
  for (const value of values) {
    const result = safeId(value);
    if (result) return result;
  }
  return null;
}

function getCountry(req) {
  const countryHeaders = [
    ["cf-ipcountry", "cf-ipcountry"],
    ["x-vercel-ip-country", "x-vercel-ip-country"],
    ["cloudfront-viewer-country", "cloudfront-viewer-country"],
  ];
  for (const [header, source] of countryHeaders) {
    const rawCode = req.headers?.[header] || req.get?.(header) || "";
    const countryCode = String(rawCode).trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(countryCode) || countryCode === "XX") continue;

    const countryName = new Intl.DisplayNames(["en"], { type: "region" }).of(countryCode);
    return {
      code: countryCode,
      name: countryName || countryCode,
      source,
    };
  }
  return null;
}

function getRequestOrigin(req) {
  const rawOrigin = req.headers?.origin;
  if (typeof rawOrigin !== "string" || rawOrigin.length > 512) return null;
  try {
    const origin = new URL(rawOrigin);
    return origin.protocol === "http:" || origin.protocol === "https:"
      ? origin.origin
      : null;
  } catch {
    return null;
  }
}

function getFailoverInfo(req) {
  const reason = req.headers?.["x-bzade-failover-reason"];
  if (
    typeof reason !== "string" ||
    !/^(?:network_error|health_network_error|http_5\d\d|health_http_\d{3})$/.test(reason)
  ) {
    return null;
  }

  const destinationHost = firstValue(req.hostname, req.headers?.host);
  return {
    from: "api.bzade.app",
    to: destinationHost,
    reason,
  };
}

function getPath(req) {
  return String(req.path || req.originalUrl || req.url || "/")
    .split("?", 1)[0]
    .slice(0, 512);
}

function getAction(method, path) {
  return ACTIONS.find(([actionMethod, pattern]) => actionMethod === method && pattern.test(path))?.[2]
    || `${method.toLowerCase()} ${path}`;
}

function getPathId(path, pattern) {
  return path.match(pattern)?.[1] || null;
}

function getPageLocation(req) {
  const candidates = [
    req.headers?.["x-bzade-page-location"],
    req.headers?.["referer"] || req.headers?.["referrer"],
  ];

  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const raw = candidate.trim();
    if (!raw || raw.length > 512) continue;

    try {
      if (raw.startsWith("/")) {
        const url = new URL(raw, "http://local");
        return url.pathname.slice(0, 512) || "/";
      }

      const url = new URL(raw);
      if (url.protocol === "http:" || url.protocol === "https:") {
        return url.pathname.slice(0, 512) || "/";
      }
    } catch {
      continue;
    }
  }
  return null;
}

export function buildApiActionLog(req, statusCode, durationMs, timestamp = new Date()) {
  const method = String(req.method || "UNKNOWN").toUpperCase();
  const path = getPath(req);
  const userId = firstValue(req.auditContext?.userId, req.user?.id);
  const params = req.params || {};
  const body = req.body || {};
  const query = req.query || {};
  const rawSchedulePathId = getPathId(path, /^\/api\/schedules\/([^/]+)(?:\/|$)/);
  const schedulePathId = ["generate-email", "send-now"].includes(rawSchedulePathId)
    ? null
    : rawSchedulePathId;
  const projectPathId = getPathId(path, /^\/api\/projects\/([^/]+)(?:\/|$)/);
  const spreadsheetPathId = getPathId(path, /^\/api\/google-sheets\/([^/]+)\/(?:sheets|columns)\/?$/);
  const failover = getFailoverInfo(req);
  const requestOrigin = getRequestOrigin(req);

  return {
    timestamp: timestamp.toISOString(),
    event: "api_action",
    request_id: req.requestId || null,
    action: req.auditContext?.action || getAction(method, path),
    method,
    path,
    page_location: getPageLocation(req),
    outcome: req.auditContext?.outcome || (statusCode >= 400 ? "failure" : "success"),
    status_code: statusCode,
    result_code: safeId(req.auditContext?.resultCode),
    duration_ms: Math.max(0, Math.round(durationMs)),
    user_id: userId || "unauthenticated",
    user_email: firstValue(req.auditContext?.userEmail, req.user?.email),
    project_id: firstValue(
      req.auditContext?.projectId,
      params.projectId,
      params.project_id,
      body.project_id,
      query.project_id,
      projectPathId,
    ),
    schedule_id: firstValue(
      req.auditContext?.scheduleId,
      params.scheduleId,
      body.schedule_id,
      query.schedule_id,
      schedulePathId,
    ),
    connection_id: firstValue(
      req.auditContext?.connectionId,
      params.connectionId,
      body.connection_id,
      body.email_connection_id,
      query.connection_id,
    ),
    spreadsheet_id: firstValue(req.auditContext?.spreadsheetId, params.spreadsheetId, spreadsheetPathId),
    connected_account_email: firstValue(req.auditContext?.connectedAccountEmail),
    invitation_id: firstValue(req.auditContext?.invitationId),
    invitation_ids: Array.isArray(req.auditContext?.invitationIds)
      ? req.auditContext.invitationIds.map(safeId).filter(Boolean).slice(0, 10)
      : null,
    membership_id: firstValue(req.auditContext?.membershipId, params.membershipId),
    client_ip: safeId(req.ip),
    country: getCountry(req),
    ...(requestOrigin ? { request_origin: requestOrigin } : {}),
    ...(failover ? { failover } : {}),
  };
}

export function apiActionLogger(req, res, next) {
  const startedAt = process.hrtime.bigint();
  req.requestId = randomUUID();
  res.setHeader("x-request-id", req.requestId);
  const failover = getFailoverInfo(req);
  if (failover) {
    console.info(`[API_FAILOVER] ${JSON.stringify({
      timestamp: new Date().toISOString(),
      event: "api_failover_received",
      request_id: req.requestId,
      method: String(req.method || "UNKNOWN").toUpperCase(),
      path: getPath(req),
      page_location: getPageLocation(req),
      client_ip: safeId(req.ip),
      country: getCountry(req),
      ...failover,
    })}`);
  }
  const json = res.json;
  res.json = function logJsonResult(body) {
    const path = getPath(req);
    const createdProjectId = req.method === "POST" && /^\/api\/projects\/?$/.test(path)
      ? safeId(body?.data?.id || body?.data?.project_id)
      : null;
    const createdScheduleId = req.method === "POST" && /^\/api\/schedules(?:\/send-now)?\/?$/.test(path)
      ? safeId(body?.data?.id || body?.data?.schedule?.id)
      : null;
    const invitationIds = req.method === "POST" && /^\/api\/invitations\/?$/.test(path)
      ? (Array.isArray(body?.data?.invitation_ids) ? body.data.invitation_ids.map(safeId).filter(Boolean).slice(0, 10) : [])
      : null;
    if (typeof body?.code === "string" || createdProjectId || createdScheduleId || invitationIds?.length || body?.success === false) {
      req.auditContext = {
        ...req.auditContext,
        ...(typeof body?.code === "string" ? { resultCode: body.code } : {}),
        ...(createdProjectId ? { projectId: createdProjectId } : {}),
        ...(createdScheduleId ? { scheduleId: createdScheduleId } : {}),
        ...(invitationIds?.length ? { invitationIds } : {}),
        ...(body?.success === false ? { outcome: "failure" } : {}),
      };
    }
    return json.call(this, body);
  };
  let logged = false;
  const writeLog = (statusCode) => {
    if (logged) return;
    logged = true;
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const log = buildApiActionLog(req, statusCode, durationMs);
    console.info(`[API_ACTION] ${JSON.stringify(log)}`);
  };
  res.on("finish", () => writeLog(res.statusCode));
  res.on("close", () => {
    if (logged || res.writableFinished) return;
    req.auditContext = {
      ...req.auditContext,
      outcome: "failure",
      resultCode: "CLIENT_DISCONNECTED",
    };
    writeLog(499);
  });
  return next();
}
