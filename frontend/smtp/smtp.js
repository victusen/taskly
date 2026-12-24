import { getCurrentSession } from "../scripts/auth/session.js";
import { setAuthReturnTo } from "../scripts/auth/auth.js";
import { showToast } from "../scripts/ui/toast.js";
import {
  addEmailConnection,
  confirmSmtpDomainVerification,
  getSmtpDomainVerification,
  requestSmtpDomainVerification,
} from "../scripts/api/emailConnections.js";
import { setApiKeyEmailConnection } from "../scripts/api/apiKeys.js";

const PROJECT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const API_KEY_ID_PATTERN = PROJECT_ID_PATTERN;
const ALLOWED_SMTP_PORTS = new Set([25, 465, 587, 2525]);
const SENDER_EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const SENDER_DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])$/i;
const query = new URLSearchParams(window.location.search);
const projectId = query.get("project");
const rawApiKeyId = query.get("api_key_id");
const hasValidApiKeyId = !rawApiKeyId || API_KEY_ID_PATTERN.test(rawApiKeyId);
const apiKeyId = hasValidApiKeyId ? rawApiKeyId : null;
const provider = query.get("provider") === "yahoo" ? "yahoo" : null;
const hasValidProject = PROJECT_ID_PATTERN.test(projectId || "");
const emailDraftKey = `bzade:smtp-sender:${projectId || "unknown"}`;
let connectionId = query.get("connection");
let session = null;
let verifiedMailbox = null;
let isSendingDomainCode = false;

const domainStep = document.getElementById("domain-step");
const pendingStep = document.getElementById("pending-step");
const smtpStep = document.getElementById("smtp-step");
const domainForm = document.getElementById("domain-form");
const codeForm = document.getElementById("code-form");
const smtpForm = document.getElementById("smtp-form");
const domainMessage = document.getElementById("domain-message");
const codeMessage = document.getElementById("code-message");
const smtpMessage = document.getElementById("smtp-message");
const senderEmailInput = document.getElementById("sender-email");
const acceptTermsInput = document.getElementById("accept-terms");
const codeInput = document.getElementById("verification-code");
const sendConfirmationButton = document.getElementById("send-confirmation");
const verifyCodeButton = document.getElementById("verify-code");
const resendConfirmationButton = document.getElementById("resend-confirmation");
const signupLinks = [document.getElementById("signup-link"), document.getElementById("signup-prompt")];
const pendingEmail = document.getElementById("pending-email");
const verifiedAddress = document.getElementById("verified-address");
const passwordInput = document.getElementById("password");
const passwordToggle = document.getElementById("toggle-password");
const eyeShow = document.getElementById("eye-icon-show");
const eyeHide = document.getElementById("eye-icon-hide");

function isValidSenderEmail(value) {
  const emailAddress = value.trim();
  if (value.length > 254 || !SENDER_EMAIL_PATTERN.test(emailAddress)) return false;
  const domain = emailAddress.slice(emailAddress.lastIndexOf("@") + 1);
  const topLevelDomain = domain.slice(domain.lastIndexOf(".") + 1);
  return SENDER_DOMAIN_PATTERN.test(domain) && topLevelDomain.length >= 2;
}

function updateDomainSubmitState() {
  const validEmail = isValidSenderEmail(senderEmailInput.value);
  senderEmailInput.setCustomValidity(
    senderEmailInput.value && !validEmail ? "Enter a valid sending mailbox address." : "",
  );
  sendConfirmationButton.disabled = !validEmail || !acceptTermsInput.checked || isSendingDomainCode;
}

function currentPath() {
  return `${window.location.pathname}${window.location.search}`;
}

function safeStorageGet(key) {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key, value) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch (error) {
    console.warn("[SMTP] Could not store the connection draft:", error);
  }
}

function safeStorageRemove(key) {
  try {
    window.sessionStorage.removeItem(key);
  } catch (error) {
    console.warn("[SMTP] Could not clear the connection draft:", error);
  }
}

function setSignupTargets(returnTo = currentPath()) {
  const signupUrl = new URL("/signup", window.location.origin);
  signupUrl.searchParams.set("returnTo", returnTo);
  signupLinks.forEach((link) => {
    if (link) link.href = signupUrl.href;
  });
}

function showStep(step) {
  domainStep.hidden = step !== "domain";
  pendingStep.hidden = step !== "code";
  smtpStep.hidden = step !== "smtp";
}

function setMessage(element, message) {
  element.textContent = message || "";
  element.hidden = !message;
}

function showError(message, target = domainMessage) {
  setMessage(target, message);
  showToast("error", message);
}

function setPageQuery({ connection = null, step = null } = {}) {
  const next = new URL("/smtp", window.location.origin);
  if (projectId) next.searchParams.set("project", projectId);
  if (apiKeyId) next.searchParams.set("api_key_id", apiKeyId);
  if (provider) next.searchParams.set("provider", provider);
  if (connection) next.searchParams.set("connection", connection);
  if (step) next.searchParams.set("step", step);
  window.history.replaceState({}, document.title, next.href);
}

function redirectToLogin() {
  const returnTo = currentPath();
  setAuthReturnTo(returnTo);
  const loginUrl = new URL("/login", window.location.origin);
  loginUrl.searchParams.set("returnTo", returnTo);
  window.location.replace(loginUrl.href);
}

function cleanAuthCallbackParams() {
  const url = new URL(window.location.href);
  ["code", "access_token", "refresh_token", "expires_in", "expires_at", "token_type", "type"]
    .forEach((key) => url.searchParams.delete(key));
  if (url.href !== window.location.href) {
    window.history.replaceState({}, document.title, url.href);
  }
}

function restoreEmailDraft() {
  const saved = safeStorageGet(emailDraftKey);
  if (saved && !senderEmailInput.value) senderEmailInput.value = saved;
  if (saved) pendingEmail.textContent = saved;
}

function showCodeEntry(emailAddress, id) {
  connectionId = id;
  pendingEmail.textContent = emailAddress;
  codeInput.value = "";
  setMessage(codeMessage, "");
  showStep("code");
  setPageQuery({ connection: id, step: "code" });
  codeInput.focus();
}

function showSmtpSetup(verification) {
  connectionId = verification.connectionId;
  verifiedMailbox = verification;
  verifiedAddress.textContent = verification.emailAddress;
  showStep("smtp");
  if (provider === "yahoo") {
    document.getElementById("host").value = "smtp.mail.yahoo.com";
    document.getElementById("port").value = "465";
    document.getElementById("secure").value = "true";
    setMessage(smtpMessage, "Yahoo requires an app password, not your usual account password.");
  }
}

async function submitDomainVerification(emailAddress, button = sendConfirmationButton) {
  if (!hasValidProject) {
    showError("Open this page from the project you want to connect.");
    document.getElementById("project-link").hidden = false;
    return;
  }
  if (!session) {
    safeStorageSet(emailDraftKey, emailAddress);
    redirectToLogin();
    return;
  }

  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = "Sending code...";
  if (button === sendConfirmationButton) isSendingDomainCode = true;
  try {
    const result = await requestSmtpDomainVerification({
      projectId,
      senderEmail: emailAddress,
      acceptedTerms: true,
      provider,
    });
    connectionId = result.connectionId;
    safeStorageSet(emailDraftKey, result.emailAddress);
    if (result.state === "verified") {
      setPageQuery({ connection: result.connectionId, step: "smtp" });
      showSmtpSetup(result);
    } else {
      showCodeEntry(result.emailAddress, result.connectionId);
    }
  } catch (error) {
    if (error.status === 401) {
      safeStorageSet(emailDraftKey, emailAddress);
      redirectToLogin();
      return;
    }
    showError(error.message || "Could not send the verification code.");
  } finally {
    if (button === sendConfirmationButton) {
      isSendingDomainCode = false;
      updateDomainSubmitState();
    } else button.disabled = false;
    button.textContent = originalText;
  }
}

domainForm.addEventListener("submit", (event) => {
  event.preventDefault();
  updateDomainSubmitState();
  if (isSendingDomainCode || !domainForm.reportValidity()) return;
  if (!acceptTermsInput.checked) return;
  const emailAddress = senderEmailInput.value.trim().toLowerCase();
  safeStorageSet(emailDraftKey, emailAddress);
  void submitDomainVerification(emailAddress);
});

senderEmailInput.addEventListener("input", () => {
  safeStorageSet(emailDraftKey, senderEmailInput.value.trim());
  updateDomainSubmitState();
});
acceptTermsInput.addEventListener("change", updateDomainSubmitState);

document.getElementById("change-mailbox").addEventListener("click", (event) => {
  event.preventDefault();
  connectionId = null;
  codeInput.value = "";
  setMessage(codeMessage, "");
  showStep("domain");
  setPageQuery();
  senderEmailInput.focus();
});

codeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!codeForm.reportValidity()) return;
  if (!connectionId) {
    showError("Request a new verification code and try again.", codeMessage);
    return;
  }

  verifyCodeButton.disabled = true;
  verifyCodeButton.textContent = "Verifying...";
  try {
    const result = await confirmSmtpDomainVerification({
      projectId,
      connectionId,
      code: codeInput.value.trim(),
    });
    safeStorageSet(emailDraftKey, result.emailAddress);
    setPageQuery({ connection: result.connectionId, step: "smtp" });
    showSmtpSetup(result);
  } catch (error) {
    if (error.status === 401) {
      redirectToLogin();
      return;
    }
    showError(error.message || "Could not verify this code.", codeMessage);
  } finally {
    verifyCodeButton.disabled = false;
    verifyCodeButton.textContent = "Verify code";
  }
});

resendConfirmationButton.addEventListener("click", () => {
  const emailAddress = safeStorageGet(emailDraftKey);
  if (!emailAddress) {
    showStep("domain");
    showError("Enter your sending mailbox to request a new code.");
    return;
  }
  void submitDomainVerification(emailAddress, resendConfirmationButton);
});

passwordToggle.addEventListener("click", () => {
  const reveal = passwordInput.type === "password";
  passwordInput.type = reveal ? "text" : "password";
  passwordToggle.setAttribute("aria-pressed", String(reveal));
  passwordToggle.setAttribute("aria-label", reveal ? "Hide SMTP password" : "Show SMTP password");
  eyeShow.hidden = reveal;
  eyeHide.hidden = !reveal;
});

smtpForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!smtpForm.reportValidity()) return;
  if (!verifiedMailbox || !connectionId || !hasValidProject) {
    showError("Verify your sending mailbox before connecting SMTP.", smtpMessage);
    return;
  }

  const host = document.getElementById("host").value.trim().toLowerCase();
  const port = Number(document.getElementById("port").value);
  const username = document.getElementById("username").value.trim();
  const password = passwordInput.value;
  const secure = document.getElementById("secure").value === "true";

  if (!host || host.length > 255) return showError("Enter a valid SMTP host.", smtpMessage);
  if (!ALLOWED_SMTP_PORTS.has(port)) return showError("Use SMTP port 25, 465, 587, or 2525.", smtpMessage);
  if (!username || username.length > 320) return showError("Enter your SMTP username.", smtpMessage);
  if (!password || password.length > 1000) return showError("Enter a valid SMTP password.", smtpMessage);

  const submitButton = document.getElementById("save-smtp");
  submitButton.disabled = true;
  submitButton.textContent = "Connecting...";
  try {
    const result = await addEmailConnection({
      projectId,
      connectionId,
      host,
      port,
      secure,
      username,
      password,
    });
    if (apiKeyId) {
      if (!PROJECT_ID_PATTERN.test(String(result?.connection?.id || ""))) {
        throw new Error("The mailbox connected, but the API key link could not be confirmed. Refresh the dashboard and select the account manually.");
      }
      try {
        await setApiKeyEmailConnection(apiKeyId, result.connection.id);
      } catch (error) {
        showError(
          `The mailbox connected to this project, but could not be linked to the API key: ${error.message || "try again from the dashboard API-key list."}`,
          smtpMessage,
        );
        return;
      }
    }
    safeStorageRemove(emailDraftKey);
    showToast("success", apiKeyId
      ? "Sending mailbox connected to this project and API key."
      : "Sending mailbox connected to this project.");
    window.setTimeout(() => {
      window.location.assign(`/schedules?project=${encodeURIComponent(projectId)}`);
    }, 700);
  } catch (error) {
    if (error.status === 401) {
      redirectToLogin();
      return;
    }
    showError(error.message || "Could not connect this mailbox.", smtpMessage);
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Connect SMTP";
  }
});

async function restoreConnectionStep() {
  if (!connectionId) return false;
  if (!session) {
    redirectToLogin();
    return true;
  }
  try {
    const state = await getSmtpDomainVerification({ projectId, connectionId });
    if (state.state === "verified") {
      setPageQuery({ connection: connectionId, step: "smtp" });
      showSmtpSetup(state);
    } else {
      showCodeEntry(state.emailAddress, connectionId);
    }
  } catch (error) {
    setPageQuery();
    showStep("domain");
    showError(error.message || "This verification request is no longer available.");
  }
  return true;
}

async function initialize() {
  restoreEmailDraft();
  updateDomainSubmitState();

  if (!hasValidApiKeyId) {
    showError("The API key selected for this connection is invalid.");
    document.querySelectorAll(".primary-button").forEach((button) => {
      button.disabled = true;
    });
    return;
  }

  if (!hasValidProject) {
    showError("Open this page from the project you want to connect.");
    document.querySelectorAll(".primary-button").forEach((button) => {
      if (button.id !== "resend-confirmation") button.disabled = true;
    });
    return;
  }

  try {
    session = await getCurrentSession();
  } catch (error) {
    console.error("[SMTP] Could not check the current Bzade session:", error);
    showError("Could not check your sign-in. Refresh the page and try again.");
    return;
  }

  cleanAuthCallbackParams();
  setSignupTargets(currentPath());

  if (await restoreConnectionStep()) return;
  showStep("domain");
}

void initialize();
