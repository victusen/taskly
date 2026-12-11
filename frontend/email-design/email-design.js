import { saveDraft } from "../scripts/data/drafts.js";
import { uploadAndRewriteEmailImages } from "../scripts/api/emailAssets.js";
import { EMAIL_HTML_DOCUMENT_ERROR, validateEmailHtml } from "../scripts/utils/emailHtmlDocument.js";
import { initEmailComposerEditor } from "../scripts/ui/emailComposerEditor.js";
import { showToast } from "../scripts/ui/toast.js";

const form = document.getElementById("template-form");
const bodyEditor = document.getElementById("template-body");
const subjectInput = form?.elements.namedItem("subject");
const senderNameInput = form?.elements.namedItem("sender_name");
const message = document.getElementById("form-message");
const saveStatus = document.getElementById("save-status");
let isSavingTemplate = false;
if (form) form.noValidate = true;

function showMessage(text, isError = false) {
  if (message) {
    message.textContent = text;
    message.style.color = isError ? "#dc2626" : "#15803d";
  }
}

const emailEditor = initEmailComposerEditor({
  root: form,
  bodyInput: bodyEditor,
  subjectInput,
  uploadButton: document.getElementById("cmp-upload-btn"),
  fileInput: document.getElementById("cmp-file"),
  assetsToggle: document.getElementById("cmp-assets-toggle"),
  assetsBox: document.getElementById("cmp-assets"),
  assetCount: document.getElementById("cmp-asset-count"),
  previewButton: document.getElementById("preview-button"),
  previewPanel: document.getElementById("preview-panel"),
  previewFrame: document.getElementById("preview-frame"),
  onError: (text) => showMessage(text, true),
  onChange: () => showMessage(""),
});

async function saveCurrentTemplate(messageText) {
  if (isSavingTemplate) return;
  const validation = validateEmailHtml(bodyEditor?.value);
  if (!validation.valid) {
    showToast("error", validation.message || EMAIL_HTML_DOCUMENT_ERROR);
    bodyEditor?.focus();
    return;
  }
  if (!form?.reportValidity()) return;

  const data = new FormData(form);
  const controls = [...form.querySelectorAll("button, input, select, textarea")];
  const disabledStates = controls.map((control) => control.disabled);
  isSavingTemplate = true;
  controls.forEach((control) => { control.disabled = true; });
  if (saveStatus) saveStatus.textContent = "Saving...";
  try {
    const prepared = await uploadAndRewriteEmailImages(
      String(data.get("body") || ""),
      emailEditor.getUploadFiles(),
    );
    bodyEditor.value = prepared.html;
    emailEditor.applyUploadedMappings(prepared.uploads);
    saveDraft({
      name: data.get("name"),
      subject: data.get("subject"),
      sender_name: data.get("sender_name"),
      body: prepared.html,
    });
    showMessage(messageText);
    if (saveStatus) saveStatus.textContent = "Saved just now";
  } catch (error) {
    showMessage(error.message || "Could not save this email.", true);
    if (saveStatus) saveStatus.textContent = "Not saved";
  } finally {
    controls.forEach((control, index) => { control.disabled = disabledStates[index]; });
    isSavingTemplate = false;
  }
}

document.getElementById("save-button")?.addEventListener("click", async () => {
  await saveCurrentTemplate("Draft saved to this device.");
});

document.getElementById("use-project-name")?.addEventListener("click", () => {
  const projectName = new URLSearchParams(window.location.search).get("project_name")?.trim()
    || window.bzComposer?.getProjectName?.()
    || "";
  if (!projectName) {
    showMessage("A project name is not available here. Enter a sender name instead.", true);
    return;
  }
  senderNameInput.value = projectName;
  showMessage("");
});

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  await saveCurrentTemplate("Template saved as a reusable email draft on this device.");
});
