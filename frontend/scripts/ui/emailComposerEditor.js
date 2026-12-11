const SNIPPETS = {
  h1: "<h1>|</h1>",
  p: "<p>|</p>",
  operation: "{{{num1/num2}}}|",
  a: '<a href="https://|" target="_blank" rel="noopener noreferrer">Link text</a>',
  button: '<a href="https://|" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;background-color:#111111;color:#ffffff;text-decoration:none;">Button text</a>',
  img: '<img src="|" alt="" width="240" style="display:block;max-width:100%;height:auto;">',
  column: '<div style="display:flex;flex-direction:column;gap:12px;">\n  |\n</div>',
  row: '<div style="display:flex;flex-direction:row;align-items:center;gap:12px;">\n  |\n</div>',
};

const ALTERNATIVE_TEMPLATE_PROMPT = "Create a fresh, distinct variation of the existing email template. Preserve its purpose, audience, required spreadsheet variables, selected image assets, and approved links, but change the wording and presentation enough to make it a genuine alternative.";

export function getNextTemplateVariableName(template) {
  let index = 1;
  while (String(template || "").includes(`{name${index}}`)) index += 1;
  return `{{name${index}}}`;
}

export function getTemplateGenerationRequest({
  editorContent,
  previousTemplate = "",
  editorContainsTemplate = false,
}) {
  const content = String(editorContent || "").trim();
  const priorTemplate = String(previousTemplate || "").trim();
  const appendedPrompt = editorContainsTemplate && priorTemplate && content.startsWith(priorTemplate)
    ? content.slice(priorTemplate.length).trim()
    : "";
  const currentTemplate = editorContainsTemplate
    ? appendedPrompt ? priorTemplate : content
    : priorTemplate;

  if (!currentTemplate) {
    return { description: content, currentTemplate: "" };
  }

  return {
    description: appendedPrompt || (editorContainsTemplate || !content
      ? ALTERNATIVE_TEMPLATE_PROMPT
      : content),
    currentTemplate,
  };
}

export function initEmailComposerEditor({
  root,
  bodyInput,
  subjectInput,
  uploadButton,
  fileInput,
  assetsToggle,
  assetsBox,
  assetCount,
  previewButton,
  previewPanel,
  previewFrame,
  onChange = () => {},
  onError = () => {},
}) {
  if (!root || !bodyInput || !uploadButton || !fileInput || !assetsToggle || !assetsBox || !assetCount) {
    throw new Error("The email editor is missing a required control.");
  }

  const assets = [];
  const allowedImageTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

  function makeRelativePath(file) {
    const token = globalThis.crypto.randomUUID();
    const safeName = file.name
      .split(/[\\/]/)
      .pop()
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/^\.+/, "")
      .slice(0, 120) || "image";
    return `images/${token}/${safeName}`;
  }

  function insertAtCursor(text, caretOffset = text.length) {
    const start = bodyInput.selectionStart;
    const end = bodyInput.selectionEnd;
    bodyInput.value = `${bodyInput.value.slice(0, start)}${text}${bodyInput.value.slice(end)}`;
    const caret = start + caretOffset;
    bodyInput.focus();
    bodyInput.setSelectionRange(caret, caret);
    onChange();
  }

  function insertTemplate(template) {
    if (!template) return;
    const marker = template.indexOf("|");
    const insertion = template.replace("|", "");
    insertAtCursor(insertion, marker < 0 ? insertion.length : marker);
  }

  root.querySelectorAll("[data-insert]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.insert === "variable") {
        const value = bodyInput.value;
        const start = bodyInput.selectionStart;
        const end = bodyInput.selectionEnd;
        const remainingTemplate = `${value.slice(0, start)}${value.slice(end)}`;
        insertTemplate(`${getNextTemplateVariableName(remainingTemplate)}|`);
        return;
      }
      insertTemplate(SNIPPETS[button.dataset.insert]);
    });
  });

  subjectInput?.addEventListener("input", onChange);
  bodyInput.addEventListener("input", onChange);
  bodyInput.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    event.preventDefault();
    insertAtCursor("  ");
  });

  function renderAssets() {
    assetCount.textContent = String(assets.length);
    assetsBox.replaceChildren();

    if (assets.length === 0) {
      const empty = document.createElement("p");
      empty.className = "cmp-muted";
      empty.textContent = "No assets yet. Upload an image to see it here.";
      assetsBox.append(empty);
      return;
    }

    for (const asset of assets) {
      const item = document.createElement("div");
      item.className = "cmp-asset";

      const image = document.createElement("img");
      image.src = asset.previewUrl || asset.url;
      image.alt = "";

      const label = document.createElement("span");
      label.textContent = asset.name;

      const insert = document.createElement("button");
      insert.type = "button";
      insert.className = "cmp-asset-insert";
      insert.title = `Insert ${asset.name} into the email`;
      insert.append(image, label);
      insert.addEventListener("click", () => {
        insertTemplate(`<img src="${asset.url}" alt="" width="240" style="display:block;max-width:100%;height:auto;">`);
      });

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "cmp-asset-remove";
      remove.setAttribute("aria-label", `Remove ${asset.name}`);
      remove.title = `Remove ${asset.name}`;
      remove.textContent = "\u00D7";
      remove.addEventListener("click", () => {
        const document = new DOMParser().parseFromString(bodyInput.value, "text/html");
        const sourcesToRemove = new Set([asset.relativePath, asset.url]);
        const matchingImages = [...document.querySelectorAll("img[src]")]
          .filter((element) => sourcesToRemove.has(element.getAttribute("src")));
        if (matchingImages.length) {
          matchingImages.forEach((element) => element.remove());
          const doctype = document.doctype ? `<!DOCTYPE ${document.doctype.name}>` : "";
          bodyInput.value = `${doctype}${document.documentElement.outerHTML}`;
          onChange();
        }
        if (asset.previewUrl) URL.revokeObjectURL(asset.previewUrl);
        assets.splice(assets.indexOf(asset), 1);
        renderAssets();
      });

      item.append(insert, remove);
      assetsBox.append(item);
    }
  }

  function addFiles(files) {
    if (!files.length) return;
    const errors = [];
    for (const file of files) {
      if (!allowedImageTypes.has(file.type)) {
        errors.push(`${file.name}: choose a PNG, JPEG, GIF, or WebP image.`);
        continue;
      }
      if (file.size > 5 * 1024 * 1024) {
        errors.push(`${file.name}: images must be 5 MB or smaller.`);
        continue;
      }

      try {
        const relativePath = makeRelativePath(file);
        assets.push({
          name: file.name,
          url: relativePath,
          relativePath,
          file,
          previewUrl: URL.createObjectURL(file),
        });
      } catch (error) {
        errors.push(`${file.name}: ${error.message || "Could not add this image."}`);
      }
    }
    if (assets.length) {
      renderAssets();
      assetsBox.hidden = false;
      assetsToggle.setAttribute("aria-expanded", "true");
    }
    if (errors.length) onError(errors.join("\n"));
  }

  uploadButton.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    addFiles([...(fileInput.files || [])]);
    fileInput.value = "";
  });

  bodyInput.addEventListener("dragenter", (event) => {
    if (!Array.from(event.dataTransfer?.types || []).includes("Files")) return;
    event.preventDefault();
    bodyInput.classList.add("cmp-code-drop-active");
  });
  bodyInput.addEventListener("dragover", (event) => {
    if (!Array.from(event.dataTransfer?.types || []).includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    bodyInput.classList.add("cmp-code-drop-active");
  });
  bodyInput.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget || !bodyInput.contains(event.relatedTarget)) {
      bodyInput.classList.remove("cmp-code-drop-active");
    }
  });
  bodyInput.addEventListener("drop", (event) => {
    if (!event.dataTransfer?.files?.length) return;
    event.preventDefault();
    addFiles([...event.dataTransfer.files]);
    bodyInput.classList.remove("cmp-code-drop-active");
  });

  assetsToggle.addEventListener("click", () => {
    assetsBox.hidden = !assetsBox.hidden;
    assetsToggle.setAttribute("aria-expanded", String(!assetsBox.hidden));
  });

  if (previewButton && previewPanel && previewFrame) {
    previewButton.addEventListener("click", () => {
      const isVisible = !previewPanel.hidden;
      previewPanel.hidden = isVisible;
      previewButton.textContent = isVisible ? "Preview" : "Hide preview";
      previewButton.setAttribute("aria-expanded", String(!isVisible));
      if (isVisible) return;

      const previewDocument = previewFrame.contentDocument || previewFrame.contentWindow.document;
      const previewHtml = new DOMParser().parseFromString(bodyInput.value, "text/html");
      for (const image of previewHtml.querySelectorAll("img[src]")) {
        const asset = assets.find(({ relativePath }) => relativePath === image.getAttribute("src"));
        if (asset) image.setAttribute("src", asset.previewUrl);
      }
      previewDocument.open();
      previewDocument.write(previewHtml.documentElement.outerHTML || "<p style='color:#999;font-size:13px;padding:16px;'>Nothing to preview yet.</p>");
      previewDocument.close();
    });
  }

  return {
    getUploadFiles: () => assets.map(({ relativePath, name, file }) => ({
      relativePath,
      name,
      file,
    })),
    clearAssets() {
      for (const asset of assets) {
        if (asset.previewUrl) URL.revokeObjectURL(asset.previewUrl);
      }
      assets.length = 0;
      renderAssets();
      assetsBox.hidden = true;
      assetsToggle.setAttribute("aria-expanded", "false");
    },
    applyUploadedMappings(mappings) {
      const urls = new Map(mappings.map(({ relativePath, fileUrl }) => [relativePath, fileUrl]));
      let updated = false;
      for (const asset of assets) {
        if (!urls.has(asset.relativePath)) continue;
        asset.url = urls.get(asset.relativePath);
        updated = true;
      }
      if (updated) renderAssets();
    },
  };
}
