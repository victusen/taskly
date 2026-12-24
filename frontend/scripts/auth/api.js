import { getCurrentSession } from "./session.js";
import {
  BACKEND_URL,
  BACKUP_BACKEND_URL,
} from "../config.js";
import { fetchWithBackendFailover } from "../api/failoverFetch.js";

async function ensureValidSession() {
  const session = await getCurrentSession();

  if (!session) {
    const error = new Error("Please sign in again.");
    error.status = 401;
    throw error;
  }

  return session;
}

async function getAuthHeaders() {
  const session = await ensureValidSession();

  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${session.access_token}`,
    "X-Bzade-Page-Location": window.location.pathname,
  };
}

export async function authenticatedFetch(url, options = {}) {
  const headers = await getAuthHeaders();
  let response;

  try {
    response = await fetchWithBackendFailover(
      url,
      {
        ...options,
        headers: { ...headers, ...options.headers },
      },
      {
        primaryUrl: BACKEND_URL,
        backupUrl: BACKUP_BACKEND_URL,
      },
    );
  } catch {
    const error = new Error("Cannot reach Bzade. Check your connection and try again.");
    error.status = 0;
    throw error;
  }

  let body = {};
  try {
    body = await response.json();
  } catch {
    body = {};
  }

  if (body.notice) {
    showToast(body.notice.type, body.notice.message, {
      title: body.notice.title,
      duration: body.notice.duration,
    });
  }

  if (!response.ok) {
    const error = new Error(body.message || body.error || "Request failed.");
    error.status = response.status;
    error.code = body.code;
    error.fieldErrors = body.fieldErrors;
    throw error;
  }

  return body;
}
