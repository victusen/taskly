import { processDueApiEmailDeliveries } from "../services/apiEmailService.js";

const POLL_INTERVAL_MS = 1_000;
const HEARTBEAT_INTERVAL_MS = 60_000;
let pollTimer = null;
let heartbeatTimer = null;
let isProcessing = false;
const workerStatus = {
  startedAt: null,
  lastPollStartedAt: null,
  lastPollCompletedAt: null,
  lastClaimedCount: null,
  pollCount: 0,
  totalClaimedCount: 0,
  consecutiveErrors: 0,
  lastError: null,
};

async function pollDueEmails() {
  if (isProcessing) return;
  isProcessing = true;
  workerStatus.lastPollStartedAt = new Date().toISOString();
  try {
    const claimedCount = await processDueApiEmailDeliveries();
    workerStatus.lastClaimedCount = claimedCount;
    workerStatus.totalClaimedCount += claimedCount;
    workerStatus.consecutiveErrors = 0;
    workerStatus.lastError = null;
    if (claimedCount > 0) {
      console.info(`[API EMAIL WORKER] claimed ${claimedCount} due delivery(s).`);
    }
  } catch (error) {
    workerStatus.lastClaimedCount = null;
    workerStatus.consecutiveErrors += 1;
    workerStatus.lastError = error?.message || String(error);
    console.error("[API EMAIL WORKER] Could not process due emails:", error?.message || error);
  } finally {
    workerStatus.pollCount += 1;
    workerStatus.lastPollCompletedAt = new Date().toISOString();
    isProcessing = false;
  }
}

export function startApiEmailDeliveryWorker() {
  if (pollTimer) return;
  workerStatus.startedAt = new Date().toISOString();
  console.info(
    `[API EMAIL WORKER] started; polling every ${POLL_INTERVAL_MS}ms, heartbeat every ${HEARTBEAT_INTERVAL_MS}ms.`,
  );
  void pollDueEmails();
  pollTimer = setInterval(() => void pollDueEmails(), POLL_INTERVAL_MS);
  heartbeatTimer = setInterval(() => {
    console.info(`[API EMAIL WORKER] heartbeat ${JSON.stringify(getApiEmailDeliveryWorkerStatus())}`);
  }, HEARTBEAT_INTERVAL_MS);
}

export function stopApiEmailDeliveryWorker() {
  if (pollTimer) clearInterval(pollTimer);
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  pollTimer = null;
  heartbeatTimer = null;
  console.info("[API EMAIL WORKER] stopped.");
}

export function getApiEmailDeliveryWorkerStatus() {
  return {
    enabled: Boolean(pollTimer),
    processing: isProcessing,
    poll_interval_ms: POLL_INTERVAL_MS,
    heartbeat_interval_ms: HEARTBEAT_INTERVAL_MS,
    started_at: workerStatus.startedAt,
    last_poll_started_at: workerStatus.lastPollStartedAt,
    last_poll_completed_at: workerStatus.lastPollCompletedAt,
    last_claimed_count: workerStatus.lastClaimedCount,
    poll_count: workerStatus.pollCount,
    total_claimed_count: workerStatus.totalClaimedCount,
    consecutive_errors: workerStatus.consecutiveErrors,
    last_error: workerStatus.lastError,
  };
}
