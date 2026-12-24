import { requireAuth, resolveUserInitial, applyUserAvatar } from "../scripts/auth/session.js";
import { signOut } from "../scripts/auth/auth.js";
import { showToast, showToastAction } from "../scripts/ui/toast.js";
import { initPaymentModal } from "../scripts/payments/paymentModal.js";
import { loadConnections, addProject, loadProjects, loadSchedules, removeProject, setProjectStatus } from "../scripts/data/source.js";
import { initInviteModal } from "../scripts/ui/inviteModal.js";
import { initAccountMenu } from "../scripts/ui/accountMenu.js";
import { openConnectModal } from "../scripts/ui/connectModal.js";
import { showGoogleResult } from "../scripts/ui/shell.js";
import { authenticatedFetch } from "../scripts/auth/api.js";
import { getDashboardScheduleMetrics } from "../scripts/api/dashboardMetrics.js";
import { getProjectMembers, removeProjectMember } from "../scripts/api/invitations.js";
import {
  createApiKey,
  listApiKeyEmailConnections,
  listApiKeys,
  setApiKeyEmailConnection,
} from "../scripts/api/apiKeys.js";

// Stub navigation for Audiences; collaborators are managed in project settings.
window.bzShowAudiences = () => showToast("info", "Audiences are coming soon. Track subscriber segments here.");
window.bzShowTeam = () => showToast("info", "Open a project's settings to manage its collaborators.");

const NAV_TOAST_MESSAGES = {
  notifications: "Coming soon.",
};

document.addEventListener("click", (event) => {
  const apiKeyLink = event.target.closest("[data-open-api-keys]");
  if (apiKeyLink) {
    event.preventDefault();
    openApiKeyModal(apiKeyLink);
    return;
  }
  const link = event.target.closest("[data-nav-toast]");
  const message = link && NAV_TOAST_MESSAGES[link.dataset.navToast];
  if (!message) return;
  event.preventDefault();
  showToast("info", message);
});

// Clean any leftover tokens / hash from browser address bar
if (window.location.hash || window.location.search.includes("code=") || window.location.search.includes("access_token")) {
  window.history.replaceState({}, document.title, window.location.pathname);
}

const modal = document.getElementById("business-modal");
const form = document.getElementById("business-form");
const businessLoading = document.getElementById("business-loading");
const projectTypeStep = document.getElementById("project-type-step");
const projectCreateStep = document.getElementById("project-create-step");
const projectModalTitle = document.getElementById("business-modal-title");
const projectTypeBack = document.getElementById("project-type-back");
const selectedProjectTypeLabel = document.getElementById("selected-project-type-label");
const projectTypeButtons = document.querySelectorAll("[data-project-type]");
const projectListEl = document.getElementById("project-list");
const deleteModal = document.getElementById("delete-project-modal");
const deleteModalName = document.getElementById("delete-modal-project-name");
const deleteModalCancel = document.getElementById("delete-modal-cancel");
const deleteModalConfirm = document.getElementById("delete-modal-confirm");
const settingsModal = document.getElementById("project-settings-modal");
const settingsActiveName = document.getElementById("settings-active-name");
const settingsModalClose = document.getElementById("settings-modal-close");
const settingsDeleteBtn = document.getElementById("settings-delete-btn");
const settingsPauseBtn = document.getElementById("settings-pause-btn");
const settingsStatusLabel = document.getElementById("settings-project-status");
const settingsMembersSection = document.getElementById("settings-members-section");
const settingsMembersList = document.getElementById("settings-members-list");
const settingsInviteBtn = document.getElementById("settings-invite-btn");
const apiKeyModal = document.getElementById("api-key-modal");
const apiKeyDialog = apiKeyModal?.querySelector(".api-key-dialog");
const apiKeyListView = document.getElementById("api-key-list-view");
const apiKeyCreateView = document.getElementById("api-key-create-view");
const apiKeyCreatedView = document.getElementById("api-key-created-view");
const apiKeyHeaderTitle = document.getElementById("api-key-title");
const apiKeyHeaderDescription = document.getElementById("api-key-description");
const apiKeyOpenCreateButton = document.getElementById("api-key-open-create");
const apiKeyCancelButton = document.getElementById("api-key-cancel");
const apiKeyCreateCancelButton = document.getElementById("api-key-create-cancel");
const apiKeyCreatedDoneButton = document.getElementById("api-key-created-done");
const apiKeyBackButton = document.getElementById("api-key-back");
const apiKeyNameInput = document.getElementById("api-key-name");
const apiKeyNameCount = document.getElementById("api-key-name-count");
const apiKeyForm = document.getElementById("api-key-form");
const apiKeyCreateButton = document.getElementById("api-key-create");
const apiKeySendMode = document.getElementById("api-key-send-mode");
const apiKeyDelayFields = document.getElementById("api-key-delay-fields");
const apiKeyDelayValue = document.getElementById("api-key-delay-value");
const apiKeyDelayUnit = document.getElementById("api-key-delay-unit");
const apiKeyFormError = document.getElementById("api-key-form-error");
const apiKeyList = document.getElementById("api-key-list");
const apiKeySecretValue = document.getElementById("api-key-secret-value");
let apiKeyModalOpener = null;
let apiKeyModalPreviousOverflow = null;
let apiKeyModalPreviousMainOverflowY = null;
let apiKeyListRequestVersion = 0;
let apiKeyListLoadPromise = null;
let apiKeyListLoaded = false;
let isCreatingApiKey = false;

let pendingDeleteProject = null;
let activeProjects = [];
let projectMailConnections = new Map();
let projectScheduleCounts = new Map();
let projectScheduleTimes = new Map();
let projectMailConnectionsRequest = null;
let projectMailConnectionsLoaded = false;
let isCreatingBusiness = false;
let dashboardProjectRenderVersion = 0;
let dashboardMetricsPeriod = "7d";
let dashboardMetricsRequestVersion = 0;
let selectedProjectType = null;
const DASHBOARD_PERIOD_LABELS = Object.freeze({
  "3h": "SUCCESSFUL RUNS IN 3H",
  "1d": "SUCCESSFUL RUNS IN 1D",
  "7d": "SUCCESSFUL RUNS IN 7D",
  "30d": "SUCCESSFUL RUNS IN 30D",
});

const session = await requireAuth();
if (!session) throw new Error("Authentication required.");

showGoogleResult();

// Populate user details in header avatar / sidebar
const initial = resolveUserInitial(session);
applyUserAvatar(initial, session.user?.user_metadata?.avatar_url, { userId: session.user?.id });

async function updateUpgradeLink() {
  const freePlanBanner = document.getElementById("free-plan-banner");
  try {
    const response = await authenticatedFetch("/api/account");
    const shouldShowBanner = response.data?.show_free_plan_banner === true;
    if (freePlanBanner) freePlanBanner.hidden = !shouldShowBanner;
  } catch (error) {
    console.error("Could not load the account plan for the dashboard:", error);
    if (freePlanBanner) freePlanBanner.hidden = true;
  }
}

void updateUpgradeLink();
document.getElementById("free-plan-banner-dismiss")?.addEventListener("click", () => {
  const banner = document.getElementById("free-plan-banner");
  if (banner) banner.hidden = true;
});

// Initialize right-side team member invite drawer modal
const inviteModal = initInviteModal();
initAccountMenu({
  triggerId: "header-avatar",
  session,
  onInvite: () => inviteModal.open(),
});

/* Every Sign out button (laptop sidebar and phone drawer) signs out. */
document.querySelectorAll("[data-logout]").forEach((button) => {
  button.addEventListener("click", async () => {
    try {
      await signOut();
    } catch (err) {
      console.error(err);
    }
    window.location.href = "/";
  });
});

const paymentModal = initPaymentModal();

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderApiKeys(apiKeys, connections = [], projects = []) {
  if (!apiKeyList) return;
  if (!apiKeys.length) {
    setApiKeyListState("empty");
    apiKeyList.innerHTML = `
      <div class="api-key-empty-state">
        <span class="api-key-empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="8" cy="16" r="4"></circle>
            <path d="m11 13 8-8 2 2-2 2 1.5 1.5-2 2L17 11l-3 3"></path>
          </svg>
        </span>
        <h3>No API keys yet</h3>
        <p>Your keys will appear here with their send delay, recipient totals, and connected mail account.</p>
      </div>`;
    return;
  }
  setApiKeyListState();
  const activeProjectsForConnections = projects.filter((project) =>
    project.status === "active" &&
    !(connections || []).some((connection) =>
      connection.project_id === project.id && ["active", "unverified"].includes(connection.status)));
  const hasActiveProject = projects.some((project) => project.status === "active");
  const totalRecipientsSent = apiKeys.reduce((total, key) =>
    total + (Number.isSafeInteger(key.successful_recipient_count) ? key.successful_recipient_count : 0), 0);
  const rows = apiKeys.map((key) => {
    const createdAt = key.created_at ? new Date(key.created_at) : null;
    const createdLabel = createdAt && Number.isFinite(createdAt.getTime())
      ? createdAt.toLocaleDateString()
      : "Date unavailable";
    const activeConnections = (connections || []).filter((connection) =>
      connection.status === "active" && ["oauth2", "smtp"].includes(connection.connection_type));
    const selectedConnection = (connections || []).find((connection) =>
      connection.id === key.email_connection_id);
    const senderControl = !Array.isArray(connections)
      ? '<span class="api-key-connect-link is-disabled">Mail accounts unavailable</span><button type="button" class="api-key-utility-button" data-reload-api-keys>Refresh</button>'
      : `
        <select class="api-key-sender-select" data-api-key-sender="${escapeHtml(key.id)}" aria-label="Mail account for ${escapeHtml(key.api_name)}">
          <option value="" ${key.email_connection_id && selectedConnection ? "" : "selected"}>
            ${key.email_connection_id && !selectedConnection ? "Bzade account email · linked sender unavailable" : "Send to Bzade account email"}
          </option>
          ${activeConnections.map((connection) => `
            <option value="${escapeHtml(connection.id)}" ${connection.id === key.email_connection_id ? "selected" : ""}>
              ${escapeHtml(connection.email_address)} · ${escapeHtml(connection.project_name)}
            </option>`).join("")}
          ${selectedConnection && selectedConnection.status !== "active"
            ? `<option value="${escapeHtml(selectedConnection.id)}" selected disabled>${escapeHtml(selectedConnection.email_address)} · reconnect required</option>`
            : ""}
        </select>
          ${activeProjectsForConnections.length
            ? `${activeProjectsForConnections.length > 1
              ? `<select class="api-key-project-select" data-api-key-project="${escapeHtml(key.id)}" aria-label="Project for a new mail account">${activeProjectsForConnections.map((project) => `<option value="${escapeHtml(project.id)}">${escapeHtml(project.project_name || "Untitled project")}</option>`).join("")}</select>`
              : ""}
              <a class="api-key-connect-link" data-api-key-add-account data-api-key="${escapeHtml(key.id)}" href="/schedules?project=${encodeURIComponent(activeProjectsForConnections[0].id)}&connectApiKey=1&api_key_id=${encodeURIComponent(key.id)}">Connect a mail account</a>
              <button type="button" class="api-key-utility-button" data-reload-api-keys>Refresh</button>`
          : `<span class="api-key-connect-link is-disabled">${hasActiveProject
            ? "All active projects already have a mail account; choose one above to switch this key"
            : "Create an active project to connect a mail account"}</span>`}`;
    return `
      <tr>
        <td>
          <div class="api-key-table-key">
            <span class="api-key-item-name">${escapeHtml(key.api_name)}</span>
          </div>
        </td>
        <td><span class="api-key-status ${key.status === "revoked" ? "is-revoked" : ""}">${escapeHtml(key.status)}</span></td>
        <td>
          <div class="api-key-public-row">
            <code class="api-key-public" title="${escapeHtml(key.public_key)}">${escapeHtml(key.public_key)}</code>
            <button type="button" class="api-key-copy" data-copy-public-key="${escapeHtml(key.public_key)}" aria-label="Copy API key ID">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="8" y="8" width="13" height="13" rx="2"></rect><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"></path>
              </svg>
            </button>
          </div>
        </td>
        <td>${escapeHtml(createdLabel)}</td>
        <td><span class="api-key-send-delay">${escapeHtml(formatApiKeySendDelay(key.send_delay_seconds))}</span></td>
        <td>${new Intl.NumberFormat().format(Number.isSafeInteger(key.successful_recipient_count) ? key.successful_recipient_count : 0)}</td>
        <td>${senderControl}</td>
      </tr>`;
  }).join("");
  apiKeyList.innerHTML = `
    <p class="api-key-quota" role="status">
      ${new Intl.NumberFormat().format(totalRecipientsSent)} of 3,001 lifetime recipients sent across this account
    </p>
    <table class="api-key-table">
      <thead>
        <tr>
          <th scope="col">Key name</th>
          <th scope="col">Status</th>
          <th scope="col">API key ID</th>
          <th scope="col">Date created</th>
          <th scope="col">Send delay</th>
          <th scope="col">Recipients sent</th>
          <th scope="col">Mail account</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function setApiKeyListState(state) {
  if (!apiKeyList) return;
  apiKeyList.classList.remove("is-empty", "is-loading", "is-error");
  if (state) apiKeyList.classList.add(`is-${state}`);
}

function formatApiKeySendDelay(seconds) {
  if (!Number.isSafeInteger(seconds) || seconds <= 0) return "Immediately";
  const units = [
    { seconds: 86400, label: "day" },
    { seconds: 3600, label: "hour" },
    { seconds: 60, label: "minute" },
  ];
  const unit = units.find((candidate) => seconds % candidate.seconds === 0);
  if (!unit) return `${seconds} seconds after payload arrives`;
  const amount = seconds / unit.seconds;
  return `${amount} ${unit.label}${amount === 1 ? "" : "s"} after payload arrives`;
}

async function loadApiKeys({ force = false } = {}) {
  if (!force && apiKeyListLoaded) return;
  if (!force && apiKeyListLoadPromise) return apiKeyListLoadPromise;

  const requestVersion = ++apiKeyListRequestVersion;
  if (apiKeyList) {
    setApiKeyListState("loading");
    apiKeyList.innerHTML = '<p class="api-key-loading">Loading your keys…</p>';
  }
  const request = (async () => {
    try {
      const [keyResult, connectionResult] = await Promise.allSettled([
        listApiKeys(),
        listApiKeyEmailConnections(),
      ]);
      if (keyResult.status === "rejected") throw keyResult.reason;
      if (requestVersion !== apiKeyListRequestVersion) return;
      if (connectionResult.status === "rejected") {
        console.error("Could not load API-key mail accounts:", connectionResult.reason);
        renderApiKeys(keyResult.value, null, []);
        showToast("error", connectionResult.reason.message || "Could not load connected mail accounts.");
        apiKeyListLoaded = false;
        return;
      }
      renderApiKeys(
        keyResult.value,
        connectionResult.value.connections,
        connectionResult.value.projects,
      );
      apiKeyListLoaded = true;
    } catch (error) {
      if (requestVersion !== apiKeyListRequestVersion) return;
      console.error("Could not load API keys:", error);
      if (apiKeyList) {
        setApiKeyListState("error");
        apiKeyList.innerHTML = '<p>Could not load your API keys. <button type="button" class="api-key-utility-button" data-reload-api-keys>Try again</button></p>';
      }
      apiKeyListLoaded = false;
      showToast("error", error.message || "Could not load your API keys.");
    }
  })();
  apiKeyListLoadPromise = request;
  try {
    await request;
  } finally {
    if (apiKeyListLoadPromise === request) apiKeyListLoadPromise = null;
  }
}

function showApiKeyListView() {
  apiKeyDialog?.classList.add("is-list-view");
  apiKeyDialog?.classList.remove("is-created");
  apiKeyDialog?.setAttribute("aria-labelledby", "api-key-title");
  apiKeyDialog?.removeAttribute("aria-label");
  if (apiKeyListView) apiKeyListView.hidden = false;
  if (apiKeyCreateView) apiKeyCreateView.hidden = true;
  if (apiKeyCreatedView) apiKeyCreatedView.hidden = true;
  if (apiKeyHeaderTitle) apiKeyHeaderTitle.textContent = "API keys";
  if (apiKeyHeaderDescription) apiKeyHeaderDescription.textContent = "Manage your keys and delivery settings.";
  if (apiKeyBackButton) apiKeyBackButton.hidden = true;
}

function updateApiKeyNameCount() {
  if (apiKeyNameCount && apiKeyNameInput) {
    apiKeyNameCount.textContent = `${apiKeyNameInput.value.length}/100`;
  }
}

function showApiKeyCreateView({ showBack = true } = {}) {
  apiKeyDialog?.classList.remove("is-list-view", "is-created");
  apiKeyDialog?.setAttribute("aria-labelledby", "api-key-title");
  apiKeyDialog?.removeAttribute("aria-label");
  if (apiKeyListView) apiKeyListView.hidden = true;
  if (apiKeyCreateView) apiKeyCreateView.hidden = false;
  if (apiKeyCreatedView) apiKeyCreatedView.hidden = true;
  if (apiKeyHeaderTitle) apiKeyHeaderTitle.textContent = "Create an API key";
  if (apiKeyHeaderDescription) {
    apiKeyHeaderDescription.textContent = "Name your key and choose when its emails should be sent.";
  }
  if (apiKeyBackButton) apiKeyBackButton.hidden = !showBack;
  apiKeyForm?.reset();
  clearApiKeyFormError();
  if (apiKeyDelayFields) apiKeyDelayFields.hidden = true;
  updateApiKeyNameCount();
  apiKeyNameInput?.focus();
}

function showApiKeyCreatedView(secret) {
  apiKeyDialog?.classList.remove("is-list-view");
  apiKeyDialog?.classList.add("is-created");
  apiKeyDialog?.setAttribute("aria-label", "API key created");
  apiKeyDialog?.removeAttribute("aria-labelledby");
  if (apiKeyListView) apiKeyListView.hidden = true;
  if (apiKeyCreateView) apiKeyCreateView.hidden = true;
  if (apiKeyCreatedView) apiKeyCreatedView.hidden = false;
  if (apiKeyHeaderTitle) apiKeyHeaderTitle.textContent = "API key created";
  if (apiKeyHeaderDescription) {
    apiKeyHeaderDescription.textContent = "Copy your secret now; it will only be shown once.";
  }
  if (apiKeyBackButton) apiKeyBackButton.hidden = true;
  if (apiKeySecretValue) apiKeySecretValue.textContent = secret;
  resetApiKeyCopyButton();
  apiKeyCreatedDoneButton?.focus();
}

function clearApiKeyFormError() {
  if (apiKeyFormError) {
    apiKeyFormError.textContent = "";
    apiKeyFormError.hidden = true;
  }
  apiKeyNameInput?.removeAttribute("aria-invalid");
  apiKeyDelayValue?.removeAttribute("aria-invalid");
  apiKeyDelayUnit?.removeAttribute("aria-invalid");
}

function showApiKeyFormError(message, field = "delay") {
  if (apiKeyFormError) {
    apiKeyFormError.textContent = message;
    apiKeyFormError.hidden = false;
  }
  if (field === "name") {
    apiKeyNameInput?.setAttribute("aria-invalid", "true");
    apiKeyNameInput?.focus();
    return;
  }
  apiKeyDelayValue?.setAttribute("aria-invalid", "true");
  apiKeyDelayUnit?.setAttribute("aria-invalid", "true");
  apiKeyDelayValue?.focus();
}

function openApiKeyModal(opener, { initialView = "list" } = {}) {
  if (!apiKeyModal) {
    showToast("error", "Could not open API keys. Please refresh the page.");
    return;
  }
  if (!apiKeyModal.classList.contains("open")) {
    apiKeyModalPreviousOverflow = document.body.style.overflow;
    apiKeyModalPreviousMainOverflowY = document.querySelector("main")?.style.overflowY ?? null;
  }
  apiKeyModalOpener = opener;
  apiKeyModal.classList.add("open");
  apiKeyModal.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  const mainContent = document.querySelector("main");
  if (mainContent) mainContent.style.overflowY = "hidden";
  if (initialView === "create") {
    showApiKeyCreateView({ showBack: false });
  } else {
    showApiKeyListView();
    apiKeyOpenCreateButton?.focus();
    void loadApiKeys();
  }
  if (apiKeySecretValue) apiKeySecretValue.textContent = "";
}

function closeApiKeyModal() {
  if (isCreatingApiKey || !apiKeyModal?.classList.contains("open")) return;
  apiKeyModal.classList.remove("open");
  apiKeyModal.setAttribute("aria-hidden", "true");
  apiKeyDialog?.classList.remove("is-created", "is-list-view");
  apiKeyDialog?.removeAttribute("aria-label");
  apiKeyDialog?.setAttribute("aria-labelledby", "api-key-title");
  document.body.style.overflow = apiKeyModalPreviousOverflow ?? "";
  const mainContent = document.querySelector("main");
  if (mainContent && apiKeyModalPreviousMainOverflowY !== null) {
    mainContent.style.overflowY = apiKeyModalPreviousMainOverflowY;
  }
  apiKeyModalPreviousOverflow = null;
  apiKeyModalPreviousMainOverflowY = null;
  if (apiKeySecretValue) apiKeySecretValue.textContent = "";
  apiKeyModalOpener?.focus();
  apiKeyModalOpener = null;
}

apiKeyCancelButton?.addEventListener("click", closeApiKeyModal);
apiKeyOpenCreateButton?.addEventListener("click", showApiKeyCreateView);
apiKeyCreateCancelButton?.addEventListener("click", closeApiKeyModal);
apiKeyCreatedDoneButton?.addEventListener("click", closeApiKeyModal);
apiKeyBackButton?.addEventListener("click", () => {
  showApiKeyListView();
  void loadApiKeys();
});
apiKeyNameInput?.addEventListener("input", () => {
  updateApiKeyNameCount();
  clearApiKeyFormError();
});
apiKeySendMode?.addEventListener("change", () => {
  const isDelayed = apiKeySendMode.value === "delayed";
  if (apiKeyDelayFields) apiKeyDelayFields.hidden = !isDelayed;
  clearApiKeyFormError();
  if (isDelayed) apiKeyDelayValue?.focus();
});
apiKeyDelayValue?.addEventListener("input", clearApiKeyFormError);
apiKeyDelayUnit?.addEventListener("change", clearApiKeyFormError);
apiKeyModal?.addEventListener("click", (event) => {
  if (event.target === apiKeyModal) closeApiKeyModal();
});
apiKeyList?.addEventListener("click", (event) => {
  if (event.target.closest("[data-reload-api-keys]")) void loadApiKeys({ force: true });
  const copyButton = event.target.closest("[data-copy-public-key]");
  if (copyButton) void copyApiKeyText(copyButton.dataset.copyPublicKey, copyButton);
});
apiKeyList?.addEventListener("change", async (event) => {
  const senderSelect = event.target.closest("[data-api-key-sender]");
  if (!senderSelect) {
    const projectSelect = event.target.closest("[data-api-key-project]");
    if (!projectSelect) return;
    const accountLink = projectSelect.closest("td")?.querySelector("[data-api-key-add-account]");
    if (accountLink) {
      accountLink.href = `/schedules?project=${encodeURIComponent(projectSelect.value)}&connectApiKey=1&api_key_id=${encodeURIComponent(projectSelect.dataset.apiKeyProject)}`;
    }
    return;
  }
  senderSelect.disabled = true;
  try {
    await setApiKeyEmailConnection(senderSelect.dataset.apiKeySender, senderSelect.value || null);
    showToast("success", senderSelect.value
      ? "Mail account connected to this API key."
      : "This key will send to your Bzade account email when no sender is connected.");
    await loadApiKeys({ force: true });
  } catch (error) {
    showToast("error", error.message || "Could not update the API key mail account.");
  } finally {
    senderSelect.disabled = false;
  }
});
apiKeyForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!apiKeyNameInput || !apiKeyCreateButton) return;
  clearApiKeyFormError();
  const isDelayed = apiKeySendMode?.value === "delayed";
  const sendDelayValue = isDelayed ? Number(apiKeyDelayValue?.value) : 0;
  const sendDelayUnit = isDelayed ? apiKeyDelayUnit?.value : "second";
  if (isDelayed) {
    if (!Number.isSafeInteger(sendDelayValue) || sendDelayValue < 1) {
      showApiKeyFormError("Enter a whole number greater than zero.");
      return;
    }
    const delayMaximums = { second: 3600, minute: 60, hour: 744, day: 185 };
    if (!Object.hasOwn(delayMaximums, sendDelayUnit)) {
      showApiKeyFormError("Choose a valid delay unit.");
      return;
    }
    if (sendDelayValue > delayMaximums[sendDelayUnit]) {
      showApiKeyFormError(
        "That wait is longer than we can schedule right now. Please choose a shorter delay.",
      );
      return;
    }
  }
  apiKeyCreateButton.disabled = true;
  const createLabel = apiKeyCreateButton.querySelector(".api-key-create-label");
  if (createLabel) createLabel.textContent = "Creating…";
  isCreatingApiKey = true;
  if (apiKeyCreateCancelButton) apiKeyCreateCancelButton.disabled = true;
  try {
    const apiKey = await createApiKey(apiKeyNameInput.value, {
      sendDelayValue,
      sendDelayUnit,
    });
    showApiKeyCreatedView(apiKey.secret);
    apiKeyForm.reset();
    if (apiKeyDelayFields) apiKeyDelayFields.hidden = true;
    updateApiKeyNameCount();
    void loadApiKeys({ force: true });
  } catch (error) {
    if (error.code === "INVALID_SEND_DELAY") {
      showApiKeyFormError(error.message);
    } else if (error.code === "INVALID_API_KEY_NAME") {
      showApiKeyFormError(error.message, "name");
    } else {
      showToast("error", error.message || "Could not create your API key.");
    }
  } finally {
    isCreatingApiKey = false;
    if (apiKeyCreateCancelButton) apiKeyCreateCancelButton.disabled = false;
    apiKeyCreateButton.disabled = false;
    if (createLabel) createLabel.textContent = "Create API key";
  }
});
document.getElementById("api-key-copy")?.addEventListener("click", async (event) => {
  const secret = apiKeySecretValue?.textContent;
  if (secret) await copyApiKeyText(secret, event.currentTarget);
});

const apiKeysRequested = new URLSearchParams(window.location.search).get("openApiKeys") === "1";
if (apiKeysRequested) {
  const url = new URL(window.location.href);
  url.searchParams.delete("openApiKeys");
  window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
  openApiKeyModal(null);
}

function setApiKeyCopyButtonState(button, copied) {
  if (!button) return;
  button.classList.toggle("is-copied", copied);
  button.setAttribute("aria-label", copied ? "Copied" : button.dataset.copyLabel || "Copy API key");
  button.innerHTML = copied
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"></path></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"></rect><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"></path></svg>';
}

function resetApiKeyCopyButton() {
  const button = document.getElementById("api-key-copy");
  if (!button) return;
  button.dataset.copyLabel = "Copy API key secret";
  setApiKeyCopyButtonState(button, false);
}

async function copyApiKeyText(value, button) {
  try {
    await navigator.clipboard.writeText(value);
    if (button) {
      if (!button.dataset.copyLabel) button.dataset.copyLabel = button.getAttribute("aria-label") || "Copy API key";
      setApiKeyCopyButtonState(button, true);
    }
  } catch (error) {
    console.error("Could not copy API key text:", error);
    showToast("error", "Could not copy the value. Please select and copy it manually.");
  }
}

function formatMetric(value) {
  return new Intl.NumberFormat().format(value);
}

async function refreshDashboardMetrics({ notifyError = true } = {}) {
  const requestVersion = ++dashboardMetricsRequestVersion;
  const periodLabel = document.getElementById("metric-sent-period-label");
  if (periodLabel) {
    periodLabel.textContent = DASHBOARD_PERIOD_LABELS[dashboardMetricsPeriod];
  }
  const setMetric = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };

  try {
    const metrics = await getDashboardScheduleMetrics(dashboardMetricsPeriod);
    if (requestVersion !== dashboardMetricsRequestVersion) return;

    setMetric("metric-schedules", formatMetric(metrics.schedules.total));
    setMetric("metric-period-schedules", formatMetric(metrics.schedules.period_schedules));
    setMetric("metric-lifetime-runs", formatMetric(metrics.schedules.lifetime_runs));
    setMetric("metric-sent-period", formatMetric(metrics.runs.succeeded));
    for (const [status, count] of Object.entries(metrics.schedules.by_status)) {
      setMetric(`metric-status-${status}`, formatMetric(count));
    }
  } catch (error) {
    if (requestVersion !== dashboardMetricsRequestVersion) return;
    console.error("Could not load dashboard schedule metrics:", error);
    ["metric-schedules", "metric-period-schedules", "metric-lifetime-runs", "metric-sent-period",
      "metric-status-active", "metric-status-paused", "metric-status-failed",
      "metric-status-completed", "metric-status-cancelled"]
      .forEach((id) => setMetric(id, "—"));
    if (notifyError) showToast("error", error.message || "Could not load schedule metrics. Please try again.");
  }
}

document.querySelectorAll(".dp-pill[data-period]").forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.period === dashboardMetricsPeriod) return;
    dashboardMetricsPeriod = button.dataset.period;
    document.querySelectorAll(".dp-pill[data-period]").forEach((pill) => {
      const active = pill === button;
      pill.classList.toggle("active", active);
      pill.setAttribute("aria-pressed", String(active));
    });
    void refreshDashboardMetrics();
  });
});

async function refreshProjectMailConnections({ notify = false } = {}) {
  if (projectMailConnectionsRequest) return projectMailConnectionsRequest;
  projectMailConnectionsRequest = (async () => {
    try {
      const connections = await loadConnections();
      const ownedProjectIds = new Set(activeProjects.map((project) => project.id));
      projectMailConnections = new Map(
        connections
          .filter((connection) => ownedProjectIds.has(connection.project_id))
          .map((connection) => [connection.project_id, connection])
      );
      projectMailConnectionsLoaded = true;

      document.querySelectorAll(".proj-card-wrapper[data-project-id]").forEach((card) => {
        const connection = projectMailConnections.get(card.dataset.projectId);
        const connectAction = card.querySelector('[data-action="connect"]');
        if (connectAction) {
          connectAction.setAttribute("aria-label", connection ? "Check connected mail account" : "Connect mail account");
          const label = connectAction.querySelector("[data-mail-action-label]");
          if (label) {
            label.textContent = connection?.status === "active"
              ? "View mail account"
              : connection ? "Reconnect mail account" : "Connect mail account";
          }
        }
        renderProjectInsight(card);
      });
      return projectMailConnections;
    } catch (error) {
      projectMailConnectionsLoaded = false;
      console.error("Could not refresh project mail accounts:", error);
      if (notify) showToast("error", error.message || "Could not check this project's mail account.");
      return null;
    } finally {
      projectMailConnectionsRequest = null;
    }
  })();
  return projectMailConnectionsRequest;
}

function renderProjectInsight(card) {
  const projectId = card.dataset.projectId;
  const label = card.querySelector("[data-project-info]");
  if (!label) return;
  const project = activeProjects.find((item) => item.id === projectId);
  if (project?.status === "paused") {
    const message = { text: "Project paused", bgColor: "#6b7280" };
    label.dataset.messages = JSON.stringify([message]);
    showProjectInsight(card, message);
    return;
  }
  const connection = projectMailConnections.get(projectId);
  const todayCount = projectScheduleCounts.get(projectId);
  const todayTimes = projectScheduleTimes.get(projectId) || [];
  
  // Priority notifications array - ordered by priority
  const priorityNotifications = [];
  
  // 1. Highest priority: schedules ready to run today
  if (Number.isInteger(todayCount) && todayCount > 0) {
    const formattedTimes = todayTimes
      .map((time) => new Date(time).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }))
      .join(", ");
    priorityNotifications.push({
      text: `${todayCount === 1 ? "1 schedule" : `${todayCount} schedules`} set to run today${formattedTimes ? ` (${formattedTimes})` : ""}`,
      priority: 1,
      bgColor: "rgb(0, 128, 0)",
      isCritical: true
    });
  }
  
  // 2. Medium priority: mail connection status
  if (connection?.status === "active") {
    priorityNotifications.push({
      text: `Mail connected: ${connection.email_address}`,
      priority: 3,
      bgColor: "rgb(0, 128, 0)",
      isCritical: false
    });
  } else if (connection) {
    priorityNotifications.push({
      text: "No email account connected",
      priority: 3,
      bgColor: "#6b7280",
      isCritical: false
    });
  } else {
    // 3. Low priority: new project, ready to launch
    priorityNotifications.push({
      text: "Ready to launch a schedule",
      priority: 4,
      bgColor: "#6b7280",
      isCritical: false
    });
  }
  
  // Display the highest priority message
  const currentPriority = priorityNotifications[0];
  if (currentPriority) {
    label.dataset.messages = JSON.stringify(priorityNotifications);
    const activeIndex = Number(card.dataset.projectInfoIndex || 0) % priorityNotifications.length;
    showProjectInsight(card, priorityNotifications[activeIndex]);
    startProjectInsightCarousel(card);
  }
}

function showProjectInsight(card, message) {
  const label = card.querySelector("[data-project-info]");
  if (!label || !message) return;
  label.textContent = message.text;
  label.style.backgroundColor = message.bgColor || "rgb(0, 128, 0)";
  label.style.color = "white";
  label.style.padding = "4px 8px";
  label.style.borderRadius = "0";
  label.style.fontSize = "12px";
  label.style.fontWeight = "600";
}

function rotateProjectInsights(card) {
  const label = card.querySelector("[data-project-info]");
  if (!label) return;
  let messages = [];
  try {
    messages = JSON.parse(label.dataset.messages || "[]");
  } catch (error) {
    console.error("Could not read project insight messages:", error);
    return;
  }
  if (messages.length < 2) return;
  const index = (Number(card.dataset.projectInfoIndex || 0) + 1) % messages.length;
  card.dataset.projectInfoIndex = String(index);
  showProjectInsight(card, messages[index]);
}

function startProjectInsightCarousel(card) {
  if (card.dataset.projectCarouselStarted) return;
  card.dataset.projectCarouselStarted = "true";
  const cards = [...document.querySelectorAll(".proj-card-wrapper[data-project-id]")];
  const position = Math.max(0, cards.indexOf(card));
  const initialDelay = 900 + (position % 6) * 850;

  window.setTimeout(() => {
    if (!card.isConnected) return;
    rotateProjectInsights(card);
    const interval = window.setInterval(() => {
      if (!card.isConnected) {
        window.clearInterval(interval);
        return;
      }
      rotateProjectInsights(card);
    }, 5200);
  }, initialDelay);
}

async function refreshProjectScheduleInsights() {
  const projects = [...activeProjects];
  await Promise.all(projects.map(async (project) => {
    try {
      const schedules = [];
      let page = 1;
      let hasMore = true;
      while (hasMore) {
        const result = await loadSchedules(project.id, { page, pageSize: 50, filter: "all", jobType: "email" });
        const items = Array.isArray(result) ? result : result?.items || [];
        schedules.push(...items);
        hasMore = Boolean(result?.hasMore);
        page += 1;
      }
      const now = new Date();
      const todaySchedules = schedules.filter((schedule) => {
        if (schedule.status !== "active") return false;
        const nextRun = schedule.next_run_at || schedule.scheduled_for;
        if (!nextRun) return false;
        const date = new Date(nextRun);
        return !Number.isNaN(date.getTime()) &&
          date.getFullYear() === now.getFullYear() &&
          date.getMonth() === now.getMonth() &&
          date.getDate() === now.getDate();
      });
      projectScheduleCounts.set(project.id, todaySchedules.length);
      projectScheduleTimes.set(project.id, todaySchedules.map((schedule) => schedule.next_run_at || schedule.scheduled_for));
      const card = document.querySelector(`.proj-card-wrapper[data-project-id="${CSS.escape(project.id)}"]`);
      if (card) renderProjectInsight(card);
    } catch (error) {
      projectScheduleCounts.delete(project.id);
      projectScheduleTimes.delete(project.id);
      console.error(`Could not load schedule insights for project ${project.id}:`, error);
    }
  }));
}

/**
 * Renders user's projects dynamically.
 * If 0 projects: shows pre-no-result state, followed by add project button on next line.
 * Hides dropdown arrow if no projects exist.
 * Populates left sidebar with user's projects.
 */
async function renderDashboardProjects({ fallbackProject = null, useFallback = false } = {}) {
  // Race loadProjects against an 8-second timeout so skeleton never spins forever
  const SKELETON_TIMEOUT_MS = 8000;
  const renderVersion = ++dashboardProjectRenderVersion;
  const previousProjects = activeProjects;
  let projects = null;
  let loadError = null;

  if (useFallback && fallbackProject) {
    activeProjects = [fallbackProject, ...previousProjects.filter((project) => project.id !== fallbackProject.id)];
  } else {
    try {
      projects = await Promise.race([
        loadProjects(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Request timed out. Check your connection and refresh.")), SKELETON_TIMEOUT_MS)
        ),
      ]);
    } catch (err) {
      loadError = err;
    }
    if (renderVersion !== dashboardProjectRenderVersion) return;
    if (loadError && fallbackProject) {
      activeProjects = [fallbackProject, ...previousProjects.filter((project) => project.id !== fallbackProject.id)];
      loadError = null;
    } else if (loadError) {
      activeProjects = [];
    } else {
      activeProjects = Array.isArray(projects) ? projects : [];
      if (projects && projects.__fromCache) {
        // Offline mode silent or gentle indicator
      }
    }
  }

  // Always fade out skeleton loaders, whether loading succeeds or fails.
  document.querySelectorAll("#subnav-skeleton").forEach((el) => {
    el.style.transition = "opacity 0.25s ease";
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 250);
  });

  // If we got a network/timeout error, check cache flag first
  if (loadError) {
    console.error("[LOAD PROJECTS ERROR]", loadError);
    // If __fromCache is set, projects already loaded from cache; don't show an error state.
    // (This path only runs if cache also failed)
    showToast("error", "Could not reach the server. Check your connection.");

    // Hide toggle arrows since we don't know if there are projects
    document.querySelectorAll(".projects-toggle-icon").forEach((a) => (a.style.display = "none"));
    document.querySelectorAll("[data-sub-nav]").forEach((nav) => {
      nav.innerHTML = "";
      nav.style.display = "none";
    });

    if (projectListEl) {
      projectListEl.innerHTML = `
        <div class="no-projects-box">
          <div class="no-projects-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" stroke-width="1.8">
              <path d="M12 2L16.5 4.6V9.8L12 12.4L7.5 9.8V4.6L12 2Z"/>
              <path d="M12 12.4V7.2M12 7.2L16.5 4.6M12 7.2L7.5 4.6"/>
              <path d="M7.5 10.2L12 12.8V18L7.5 20.6L3 18V12.8L7.5 10.2Z"/>
              <path d="M7.5 20.6V15.4M7.5 15.4L12 12.8M7.5 15.4L3 12.8"/>
              <path d="M16.5 10.2L21 12.8V18L16.5 20.6L12 18V12.8L16.5 10.2Z"/>
              <path d="M16.5 20.6V15.4M16.5 15.4L21 12.8M16.5 15.4L12 12.8"/>
            </svg>
          </div>
          <h4 class="no-projects-title">Could not load projects</h4>
          <p class="no-projects-sub">Check your connection and refresh the page.</p>
        </div>
      `;
    }
    return;
  }

  // Populate Sidebar Subnav
  const subNavs = document.querySelectorAll("[data-sub-nav]");
  const toggleArrows = document.querySelectorAll(".projects-toggle-icon");

  if (activeProjects.length === 0) {
    // Hide dropdown arrow when there's no project created yet
    toggleArrows.forEach((arrow) => {
      arrow.style.display = "none";
    });
    subNavs.forEach((nav) => {
      nav.style.display = "none";
      nav.innerHTML = "";
    });

    // Render pre no-result state in project list
    if (projectListEl) {
      projectListEl.innerHTML = `
        <div class="no-projects-box">
          <div class="no-projects-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" stroke-width="1.8">
              <path d="M12 2L16.5 4.6V9.8L12 12.4L7.5 9.8V4.6L12 2Z"/>
              <path d="M12 12.4V7.2M12 7.2L16.5 4.6M12 7.2L7.5 4.6"/>
              <path d="M7.5 10.2L12 12.8V18L7.5 20.6L3 18V12.8L7.5 10.2Z"/>
              <path d="M7.5 20.6V15.4M7.5 15.4L12 12.8M7.5 15.4L3 12.8"/>
              <path d="M16.5 10.2L21 12.8V18L16.5 20.6L12 18V12.8L16.5 10.2Z"/>
              <path d="M16.5 20.6V15.4M16.5 15.4L21 12.8M16.5 15.4L12 12.8"/>
            </svg>
          </div>
          <h4 class="no-projects-title">Create your first project</h4>
          <p class="no-projects-sub">Bring your email automations and scheduled messages together in one place. Add a project to get started.</p>
        </div>
      `;
    }
    return;
  }

  // Projects exist: show dropdown arrow
  toggleArrows.forEach((arrow) => {
    arrow.style.display = "";
  });

  // Populate sidebar project list
  const sidebarItemsHtml = activeProjects
    .map(
      (p) =>
        `<a href="/schedules?project=${encodeURIComponent(p.id)}" class="nav-item sub-item">${escapeHtml(
          p.project_name || "Untitled Project"
        )}</a>`
    )
    .join("");

  subNavs.forEach((nav) => {
    nav.innerHTML = sidebarItemsHtml;
    nav.style.display = "";
    nav.style.opacity = "0";
    nav.style.transition = "opacity 0.25s ease";
    requestAnimationFrame(() => {
      nav.style.opacity = "1";
    });
  });

  // Render Dynamic Project Cards with 3-dots top right
  if (projectListEl) {
    projectListEl.style.setProperty("--project-columns", String(Math.min(activeProjects.length, 3)));
    projectListEl.innerHTML = activeProjects
      .map((p) => {
        const pName = p.project_name || "Untitled Project";
        const businessName = String(p.business_name || "").trim();
        const sharedProject = Boolean(p.access_role && p.access_role !== "owner");
        const count = 0;
        return `
          <div class="proj-card-wrapper" data-project-id="${escapeHtml(p.id)}">
            <a href="/schedules?project=${encodeURIComponent(p.id)}" style="text-decoration: none; color: inherit; display: block; height: 100%;">
              <div class="projs">
                <div style="padding-right: 28px;">
                  <h4 class="title">${escapeHtml(pName)}</h4>
                  ${businessName ? `<p style="font-size: 13px; color: #6b7280; margin-top: 4px;">${escapeHtml(businessName)}</p>` : ""}
                  ${sharedProject ? `<span class="project-origin-badge" title="You did not create this project">Shared with you</span>` : ""}
                </div>
                <p class="project-tag" data-project-info aria-live="polite">Open this project to view schedules.</p>
              </div>
            </a>

            <!-- 3 Dots Action with fully rounded lightgrey hover -->
            <button type="button" class="proj-dots-btn" aria-label="Project options" data-dots-trigger data-id="${escapeHtml(p.id)}" data-name="${escapeHtml(pName)}">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="5" r="2"></circle>
                <circle cx="12" cy="12" r="2"></circle>
                <circle cx="12" cy="19" r="2"></circle>
              </svg>
            </button>

            <!-- Popover toggle menu -->
            <div class="proj-menu-dropdown" style="display: none;" data-menu-dropdown>
              <a href="/schedules?project=${encodeURIComponent(p.id)}" class="proj-menu-item">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                Open project
              </a>
              <button type="button" class="proj-menu-item" data-action="connect" data-id="${escapeHtml(p.id)}" data-name="${escapeHtml(pName)}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                <span data-mail-action-label>${projectMailConnections.get(p.id)?.status === "active"
                  ? "View mail account"
                  : projectMailConnections.has(p.id) ? "Reconnect mail account" : "Connect mail account"}</span>
              </button>
              <button type="button" class="proj-menu-item" data-action="settings" data-id="${escapeHtml(p.id)}" data-name="${escapeHtml(pName)}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06-.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
                Project settings
              </button>
              <div class="proj-menu-divider"></div>
              <button type="button" class="proj-menu-item delete-item" data-action="delete" data-id="${escapeHtml(p.id)}" data-name="${escapeHtml(pName)}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                Delete project
              </button>
            </div>
          </div>
        `;
      })
      .join("");

    for (const project of activeProjects) {
      const card = [...projectListEl.querySelectorAll(".proj-card-wrapper")]
        .find((item) => item.dataset.projectId === project.id);
      if (!card) continue;
      const role = project.access_role || "owner";
      if (!["owner", "admin"].includes(role)) {
        card.querySelector('[data-action="connect"]')?.remove();
      }
      if (role !== "owner") {
        card.querySelector('[data-action="settings"]')?.remove();
        card.querySelector('[data-action="delete"]')?.remove();
        card.querySelector(".proj-menu-divider")?.remove();
      }
    }
  }

  void refreshProjectMailConnections({ notify: true }).then(() => refreshProjectScheduleInsights());
}

// 3-dots popover toggles
document.addEventListener("click", async (e) => {
  const dotsBtn = e.target.closest("[data-dots-trigger]");
  const allDropdowns = document.querySelectorAll("[data-menu-dropdown]");

  if (dotsBtn) {
    e.stopPropagation();
    const wrapper = dotsBtn.closest(".proj-card-wrapper");
    const dropdown = wrapper?.querySelector("[data-menu-dropdown]");
    const isOpen = dropdown?.style.display === "flex";

    // Close others
    allDropdowns.forEach((d) => (d.style.display = "none"));
    document.querySelectorAll("[data-dots-trigger]").forEach((b) => b.classList.remove("active"));

    if (dropdown && !isOpen) {
      dropdown.style.display = "flex";
      dotsBtn.classList.add("active");
    }
    return;
  }

  // Handle Action clicks inside the dropdown
  const actionBtn = e.target.closest(".proj-menu-item");
  if (actionBtn) {
    const action = actionBtn.getAttribute("data-action");
    const projectId = actionBtn.getAttribute("data-id");
    const projectName = actionBtn.getAttribute("data-name");

    allDropdowns.forEach((d) => (d.style.display = "none"));
    document.querySelectorAll("[data-dots-trigger]").forEach((b) => b.classList.remove("active"));

    if (action === "connect") {
      if (!projectMailConnectionsLoaded) {
        showToast("error", "Could not verify this project's mail account. Check your connection and try again.");
        return;
      }
      const connection = projectMailConnections.get(projectId);
      if (connection?.status === "active") {
        showToast("info", "This project already has a mail account. Go in and see your projects.");
        return;
      }
      openConnectModal({ projectId, projectName });
      return;
    }
    
    if (action === "delete") {
      openDeleteModal(projectId, projectName);
      return;
    }
    if (action === "settings") {
      openSettingsModal(projectId, projectName);
      return;
    }
  }

  // Clicked elsewhere: close all dropdowns
  if (!e.target.closest("[data-menu-dropdown]")) {
    allDropdowns.forEach((d) => (d.style.display = "none"));
    document.querySelectorAll("[data-dots-trigger]").forEach((b) => b.classList.remove("active"));
  }
});

/**
 * Delete Modal Functions
 */
function openDeleteModal(projectId, projectName) {
  pendingDeleteProject = { id: projectId, name: projectName };
  if (deleteModalName) deleteModalName.textContent = projectName || "this project";
  if (deleteModal) deleteModal.classList.add("open");
}

function closeDeleteModal() {
  pendingDeleteProject = null;
  if (deleteModal) deleteModal.classList.remove("open");
}

deleteModalCancel?.addEventListener("click", closeDeleteModal);
deleteModal?.addEventListener("click", (e) => {
  if (e.target === deleteModal) closeDeleteModal();
});

deleteModalConfirm?.addEventListener("click", async () => {
  if (!pendingDeleteProject) return;
  deleteModalConfirm.disabled = true;
  deleteModalConfirm.textContent = "Deleting...";

  try {
    await removeProject(pendingDeleteProject.id);
    closeDeleteModal();
    closeSettingsModal();
    showToast("success", "Project deleted successfully.");
    await renderDashboardProjects();
    void refreshDashboardMetrics();
  } catch (err) {
    showToast("error", err.message || "Failed to delete project.");
  } finally {
    deleteModalConfirm.disabled = false;
    deleteModalConfirm.textContent = "Delete Project";
  }
});

/**
 * Settings Modal Functions
 */
function openSettingsModal(projectId, projectName) {
  const project = activeProjects.find((item) => item.id === projectId);
  pendingDeleteProject = { id: projectId, name: projectName, status: project?.status || "active" };
  if (settingsActiveName) settingsActiveName.textContent = projectName || "-";
  updateSettingsProjectStatus(pendingDeleteProject.status);
  if (settingsMembersSection) settingsMembersSection.hidden = !project || project.access_role && project.access_role !== "owner";
  if (settingsModal) settingsModal.classList.add("open");
  if (settingsMembersSection && !settingsMembersSection.hidden) void refreshProjectMembers(projectId);
}

async function refreshProjectMembers(projectId) {
  if (!settingsMembersList) return;
  settingsMembersList.textContent = "Loading members...";
  try {
    const response = await getProjectMembers(projectId);
    if (pendingDeleteProject?.id !== projectId) return;
    if (!Array.isArray(response.data)) throw new Error("The member list response was invalid.");
    settingsMembersList.replaceChildren();
    if (!response.data.length) {
      settingsMembersList.textContent = "No collaborators have accepted an invitation yet.";
      return;
    }

    for (const member of response.data) {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid #f1f5f2";
      const details = document.createElement("div");
      const email = document.createElement("div");
      email.style.cssText = "font-size:13px;font-weight:600;color:#1f2937;overflow-wrap:anywhere";
      email.textContent = member.email || "Member email unavailable";
      const role = document.createElement("div");
      role.style.cssText = "font-size:11px;color:#6b7280;margin-top:3px";
      role.textContent = `${member.role} | ${member.scope === "account" ? "Workspace access" : "Project access"}`;
      details.append(email, role);

      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.textContent = "Remove";
      removeButton.style.cssText = "flex:0 0 auto;padding:6px 9px;border:1px solid #fecaca;border-radius:6px;background:#fff;color:#b91c1c;font-size:12px;font-weight:600;cursor:pointer";
      removeButton.addEventListener("click", async () => {
        const scopeMessage = member.scope === "account"
          ? "This person will lose access to all of your projects."
          : "This person will lose access to this project.";
        if (!window.confirm(`Remove ${member.email || "this member"}? ${scopeMessage}`)) return;
        removeButton.disabled = true;
        try {
          await removeProjectMember(projectId, member.id);
          showToast("success", "Member access removed.");
          await refreshProjectMembers(projectId);
          await renderDashboardProjects();
        } catch (error) {
          showToast("error", error.message || "Could not remove this member.");
          removeButton.disabled = false;
        }
      });
      row.append(details, removeButton);
      settingsMembersList.appendChild(row);
    }
  } catch (error) {
    if (pendingDeleteProject?.id !== projectId) return;
    settingsMembersList.textContent = error.message || "Could not load this project's members.";
    console.error("Could not load project members:", error);
  }
}

function updateSettingsProjectStatus(status) {
  const paused = status === "paused";
  if (settingsStatusLabel) {
    settingsStatusLabel.textContent = paused ? "Paused" : "Active";
    settingsStatusLabel.style.backgroundColor = paused ? "#f3f4f6" : "#dcfce7";
    settingsStatusLabel.style.color = paused ? "#4b5563" : "#166534";
  }
  if (settingsPauseBtn) settingsPauseBtn.textContent = paused ? "Resume Project" : "Pause Project";
}

function closeSettingsModal() {
  if (settingsModal) settingsModal.classList.remove("open");
}

settingsModalClose?.addEventListener("click", closeSettingsModal);
settingsInviteBtn?.addEventListener("click", () => {
  if (pendingDeleteProject) inviteModal.open({ projectId: pendingDeleteProject.id });
});
settingsModal?.addEventListener("click", (e) => {
  if (e.target === settingsModal) closeSettingsModal();
});

settingsDeleteBtn?.addEventListener("click", () => {
  if (pendingDeleteProject) {
    closeSettingsModal();
    openDeleteModal(pendingDeleteProject.id, pendingDeleteProject.name);
  }
});

settingsPauseBtn?.addEventListener("click", async () => {
  if (!pendingDeleteProject || settingsPauseBtn.disabled) return;
  const nextStatus = pendingDeleteProject.status === "paused" ? "active" : "paused";
  const actionText = nextStatus === "paused" ? "Pausing..." : "Resuming...";
  settingsPauseBtn.disabled = true;
  settingsPauseBtn.textContent = actionText;
  try {
    const { project, warnings } = await setProjectStatus(pendingDeleteProject.id, nextStatus);
    pendingDeleteProject.status = project.status;
    activeProjects = activeProjects.map((item) => item.id === project.id ? project : item);
    updateSettingsProjectStatus(project.status);
    if (warnings.length) {
      showToast("info", `Project resumed; ${warnings.length} schedule(s) need attention before they can run.`);
    } else {
      showToast("success", project.status === "paused"
        ? "Project paused. Its schedules will not run until it is resumed."
        : "Project resumed.");
    }
    await renderDashboardProjects();
  } catch (error) {
    showToast("error", error.message || "Could not update project status.");
    updateSettingsProjectStatus(pendingDeleteProject.status);
  } finally {
    settingsPauseBtn.disabled = false;
  }
});

// Global Escape listener for modals
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeDeleteModal();
    closeSettingsModal();
    closeModal();
    closeApiKeyModal();
  }
});

/**
 * Add Business Modal Functions
 */
function openModal() {
  if (isCreatingBusiness) return;
  if (!modal || !form || !projectTypeStep || !projectCreateStep) {
    console.error("Project creation modal is missing required elements.");
    showToast("error", "Could not open project creation. Please refresh and try again.");
    return;
  }
  form.reset();
  form.hidden = false;
  if (businessLoading) businessLoading.hidden = true;
  selectedProjectType = null;
  projectTypeButtons.forEach((button) => {
    button.classList.remove("selected");
    button.setAttribute("aria-pressed", "false");
  });
  projectTypeStep.hidden = false;
  projectCreateStep.hidden = true;
  if (projectModalTitle) projectModalTitle.textContent = "Choose project type";
  if (selectedProjectTypeLabel) selectedProjectTypeLabel.hidden = true;
  if (projectTypeBack) projectTypeBack.hidden = true;
  modal.classList.remove("is-loading");
  modal.classList.add("open");
}

function closeModal() {
  if (!modal) return;
  modal.classList.remove("open");
  modal.classList.remove("is-loading");
  if (businessLoading) businessLoading.hidden = true;
  if (form) form.hidden = false;
}

function showProjectCreationStep(type, button) {
  if (isCreatingBusiness || !projectTypeStep || !projectCreateStep) return;
  if (type === "api") {
    closeModal();
    openApiKeyModal(document.getElementById("add-business-card"), { initialView: "create" });
    return;
  }
  selectedProjectType = type;
  projectTypeButtons.forEach((option) => {
    const selected = option === button;
    option.classList.toggle("selected", selected);
    option.setAttribute("aria-pressed", String(selected));
  });
  projectTypeStep.hidden = true;
  projectCreateStep.hidden = false;
  if (projectModalTitle) projectModalTitle.textContent = "Create a new project";
  if (selectedProjectTypeLabel) {
    selectedProjectTypeLabel.textContent = `${type === "email" ? "Email" : "API"} project`;
    selectedProjectTypeLabel.hidden = false;
  }
  if (projectTypeBack) projectTypeBack.hidden = false;
  form?.elements.project_name.focus();
}

function showProjectTypeStep() {
  if (isCreatingBusiness || !projectTypeStep || !projectCreateStep) return;
  selectedProjectType = null;
  projectTypeStep.hidden = false;
  projectCreateStep.hidden = true;
  if (projectModalTitle) projectModalTitle.textContent = "Choose project type";
  if (selectedProjectTypeLabel) selectedProjectTypeLabel.hidden = true;
  if (projectTypeBack) projectTypeBack.hidden = true;
  projectTypeButtons.forEach((button) => {
    button.classList.remove("selected");
    button.setAttribute("aria-pressed", "false");
  });
}

document.getElementById("modal-close")?.addEventListener("click", closeModal);
document.getElementById("business-loading-close")?.addEventListener("click", closeModal);
document.getElementById("add-business-card")?.addEventListener("click", openModal);
projectTypeButtons.forEach((button) => {
  button.addEventListener("click", () => showProjectCreationStep(button.dataset.projectType, button));
});
projectTypeBack?.addEventListener("click", showProjectTypeStep);
modal?.addEventListener("click", (event) => {
  if (event.target === modal) closeModal();
});

const onboardingParams = new URLSearchParams(window.location.search);
if (onboardingParams.get("createProject") === "true") {
  const requestedType = onboardingParams.get("projectType");
  window.history.replaceState({}, document.title, window.location.pathname);
  window.setTimeout(() => {
    openModal();
    if (requestedType === "email" || requestedType === "api") {
      const button = [...projectTypeButtons].find(
        (option) => option.dataset.projectType === requestedType,
      );
      if (button) showProjectCreationStep(requestedType, button);
    }
  }, 0);
}

form?.elements.project_name.addEventListener("input", (event) => {
  if (event.currentTarget.value.trim()) event.currentTarget.setCustomValidity("");
});

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!selectedProjectType) {
    showToast("warning", "Choose a project type first.");
    showProjectTypeStep();
    return;
  }
  const enteredProjectName = form.elements.project_name.value.trim();
  const enteredBusinessName = form.elements.business_name.value.trim();
  const projectNameField = form.elements.project_name;

  if (!enteredProjectName) {
    projectNameField.setCustomValidity("Enter a project name.");
    projectNameField.reportValidity();
    return;
  }

  projectNameField.setCustomValidity("");
  const projectInput = {
    project_name: enteredProjectName,
    business_name: enteredBusinessName,
    project_type: selectedProjectType,
  };
  await createBusiness(projectInput);
});

async function createBusiness(input) {
  if (!input || isCreatingBusiness) return;
  const enteredProjectName = String(input.project_name || "").trim();
  const enteredBusinessName = String(input.business_name || "").trim();
  if (!enteredProjectName) {
    form.hidden = false;
    form.elements.project_name.setCustomValidity("Enter a project name.");
    form.elements.project_name.reportValidity();
    return;
  }
  input = {
    project_name: enteredProjectName,
    business_name: enteredBusinessName,
    project_type: input.project_type || "email",
  };
  isCreatingBusiness = true;
  if (form) form.hidden = true;
  if (businessLoading) businessLoading.hidden = false;
  modal?.classList.add("is-loading");

  try {
    const createdProject = await addProject(input);
    if (createdProject?.id && input.project_type === "email") {
      try {
        window.sessionStorage.setItem(`bzade:prompt-connect-mail:${createdProject.id}`, "true");
      } catch (error) {
        console.warn("Could not save the new-project mail prompt:", error);
      }
    }
    closeModal();
    showToast("success", "Project created successfully.");
    await renderDashboardProjects({ fallbackProject: createdProject, useFallback: true });
    void refreshDashboardMetrics();
  } catch (err) {
    const first = err.fieldErrors ? Object.values(err.fieldErrors)[0] : null;
    modal?.classList.remove("is-loading");
    if (businessLoading) businessLoading.hidden = true;
    if (form) form.hidden = false;

    if (err.code === "PLAN_LIMIT_REACHED" || err.code === "PROJECT_LIMIT_REACHED") {
      closeModal();
      showToastAction(
        "warning",
        err.message || "Your plan allows only 1 project. Pls Upgrade to add more.",
        "Upgrade",
        () => paymentModal.open(),
        { title: "Project limit reached" }
      );
    } else {
      showToast("error", first || err.message || "Could not create the project. Check your connection and try again.");
    }
  } finally {
    isCreatingBusiness = false;
  }
}

// Initial load
void refreshDashboardMetrics();
void loadApiKeys();
renderDashboardProjects();
window.setInterval(() => {
  if (document.visibilityState === "visible") {
    void refreshDashboardMetrics({ notifyError: false });
    void refreshProjectMailConnections().then(() => refreshProjectScheduleInsights());
  }
}, 60_000);
