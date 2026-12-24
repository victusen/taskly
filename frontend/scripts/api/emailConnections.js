import { authenticatedFetch } from "../auth/api.js";

const PROJECT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const API_KEY_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function requestSmtpDomainVerification({ projectId, senderEmail, acceptedTerms, provider }) {
  if (!PROJECT_ID_PATTERN.test(String(projectId ?? ""))) {
    throw new Error("Open this connection from a project.");
  }
  const body = await authenticatedFetch("/api/email-connections/domain-verifications", {
    method: "POST",
    body: JSON.stringify({ projectId, senderEmail, acceptedTerms, provider }),
  });
  return body.data;
}

export async function confirmSmtpDomainVerification({ projectId, connectionId, code }) {
  if (!PROJECT_ID_PATTERN.test(String(projectId ?? "")) ||
      !PROJECT_ID_PATTERN.test(String(connectionId ?? ""))) {
    throw new Error("The verification request does not include a valid project.");
  }
  const body = await authenticatedFetch("/api/email-connections/domain-verifications/confirm", {
    method: "POST",
    body: JSON.stringify({ projectId, connectionId, code }),
  });
  return body.data;
}

export async function getSmtpDomainVerification({ projectId, connectionId }) {
  if (!PROJECT_ID_PATTERN.test(String(projectId ?? "")) ||
      !PROJECT_ID_PATTERN.test(String(connectionId ?? ""))) {
    throw new Error("The mailbox verification details are invalid.");
  }
  const query = new URLSearchParams({ project_id: projectId });
  const body = await authenticatedFetch(
    `/api/email-connections/domain-verifications/${encodeURIComponent(connectionId)}?${query}`,
    { method: "GET" }
  );
  return body.data;
}

export async function addEmailConnection({ projectId, connectionId, host, port, secure, username, password }) {
  if (!PROJECT_ID_PATTERN.test(String(projectId ?? "")) ||
      !PROJECT_ID_PATTERN.test(String(connectionId ?? ""))) {
    throw new Error("This mail account must be connected from a project.");
  }

  return authenticatedFetch("/api/email-connections", {
    method: "POST",
    body: JSON.stringify({ projectId, connectionId, host, port, secure, username, password }),
  });
}

export async function startGoogleConnection(projectId, apiKeyId = null) {
  if (!PROJECT_ID_PATTERN.test(String(projectId ?? ""))) {
    throw new Error("This mail account must be connected from a project.");
  }
  if (apiKeyId !== null && !API_KEY_ID_PATTERN.test(String(apiKeyId))) {
    throw new Error("Choose a valid API key before connecting Gmail.");
  }

  const query = new URLSearchParams({ project_id: projectId });
  if (apiKeyId) query.set("api_key_id", apiKeyId);

  const body = await authenticatedFetch(
    `/api/email-connections/google/start?${query}`,
    { method: "GET" }
  );

  if (!body.authorizationUrl) {
    throw new Error("Google authorization URL was not returned.");
  }
  window.location.href = body.authorizationUrl;
}

export async function listEmailConnections() {
  const body = await authenticatedFetch("/api/email-connections", {
    method: "GET",
  });

  return Array.isArray(body.data) ? body.data : [];
}

export async function getProjectEmailConnection(projectId) {
  if (!PROJECT_ID_PATTERN.test(String(projectId ?? ""))) {
    throw new Error("A valid project is required to load its mail account.");
  }
  const body = await authenticatedFetch(
    `/api/email-connections/project/${encodeURIComponent(projectId)}`,
    { method: "GET" }
  );
  return body.data || null;
}