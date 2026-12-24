const SAFE_METHODS = new Set(["GET", "HEAD"]);
const HEALTH_CHECK_TIMEOUT_MS = 4_000;

function requestUrl(baseUrl, path) {
  const normalizedPath = String(path);
  if (!normalizedPath.startsWith("/") || normalizedPath.startsWith("//")) {
    throw new TypeError("Backend requests must use a root-relative path.");
  }
  return `${String(baseUrl).replace(/\/+$/, "")}${normalizedPath}`;
}

async function isPrimaryHealthy(primaryUrl, fetchImpl) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);

  try {
    const response = await fetchImpl(requestUrl(primaryUrl, "/"), {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    return {
      healthy: response.ok,
      reason: `health_http_${response.status}`,
    };
  } catch (error) {
    console.warn("[API_FAILOVER] Primary health check failed.", error);
    return { healthy: false, reason: "health_network_error" };
  } finally {
    clearTimeout(timeout);
  }
}

function getFailoverOptions(options, reason) {
  const headers = new Headers(options.headers || {});
  headers.set("X-Bzade-Failover-Reason", reason);
  return { ...options, headers };
}

async function requestBackup({
  path,
  options,
  primaryUrl,
  backupUrl,
  reason,
  fetchImpl,
  onFailover,
}) {
  onFailover?.(reason);
  try {
    const response = await fetchImpl(
      requestUrl(backupUrl, path),
      getFailoverOptions(options, reason),
    );
    if (response.status >= 500 && response.status <= 599) {
      console.error("[API_FAILOVER] Backup service returned a server error.", {
        primary_host: new URL(primaryUrl).host,
        backup_host: new URL(backupUrl).host,
        request_path: path,
        page_location: globalThis.location?.pathname || null,
        reason,
        backup_status_code: response.status,
      });
    }
    return response;
  } catch (error) {
    console.error("[API_FAILOVER] Backup request failed.", {
      primary_host: new URL(primaryUrl).host,
      backup_host: new URL(backupUrl).host,
      request_path: path,
      page_location: globalThis.location?.pathname || null,
      reason,
      error_name: error instanceof Error ? error.name : "UnknownError",
    });
    throw error;
  }
}

export async function fetchWithBackendFailover(
  path,
  options = {},
  {
    primaryUrl,
    backupUrl,
    fetchImpl = globalThis.fetch,
    onFailover,
  } = {},
) {
  if (typeof fetchImpl !== "function") {
    throw new TypeError("A fetch implementation is required.");
  }

  const primaryRequestUrl = requestUrl(primaryUrl, path);
  if (!backupUrl || backupUrl.replace(/\/+$/, "") === primaryUrl.replace(/\/+$/, "")) {
    return fetchImpl(primaryRequestUrl, options);
  }

  const method = String(options.method || "GET").toUpperCase();

  if (!SAFE_METHODS.has(method)) {
    const health = await isPrimaryHealthy(primaryUrl, fetchImpl);
    if (!health.healthy) {
      console.warn("[API_FAILOVER] Primary is unavailable; sending write request to backup.");
      return requestBackup({
        path,
        options,
        primaryUrl,
        backupUrl,
        reason: health.reason,
        fetchImpl,
        onFailover,
      });
    }

    return fetchImpl(primaryRequestUrl, options);
  }

  let response;
  try {
    response = await fetchImpl(primaryRequestUrl, options);
  } catch (error) {
    console.warn("[API_FAILOVER] Primary read request failed; retrying on backup.", error);
    return requestBackup({
      path,
      options,
      primaryUrl,
      backupUrl,
      reason: "network_error",
      fetchImpl,
      onFailover,
    });
  }

  if (response.status >= 500 && response.status <= 599) {
    console.warn(
      `[API_FAILOVER] Primary read request returned HTTP ${response.status}; retrying on backup.`,
    );
    return requestBackup({
      path,
      options,
      primaryUrl,
      backupUrl,
      reason: `http_${response.status}`,
      fetchImpl,
      onFailover,
    });
  }

  return response;
}
