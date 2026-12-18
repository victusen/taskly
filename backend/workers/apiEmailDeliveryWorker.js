import { processDueApiEmailDeliveries } from "../services/apiEmailService.js";

const POLL_INTERVAL_MS = 1_000;
let pollTimer = null;
let isProcessing = false;

async function pollDueEmails() {
  if (isProcessing) return;
  isProcessing = true;
  try {
    await processDueApiEmailDeliveries();
  } catch (error) {
    console.error("[API EMAIL WORKER] Could not process due emails:", error?.message || error);
  } finally {
    isProcessing = false;
  }
}

export function startApiEmailDeliveryWorker() {
  if (pollTimer) return;
  void pollDueEmails();
  pollTimer = setInterval(() => void pollDueEmails(), POLL_INTERVAL_MS);
}

export function stopApiEmailDeliveryWorker() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}
