import { authenticatedFetch } from "../auth/api.js";
import {
  EMAIL_HTML_DOCUMENT_ERROR,
  validateEmailHtml,
} from "../utils/emailHtmlDocument.js";

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

function getImageSources(html) {
  const document = new DOMParser().parseFromString(String(html || ""), "text/html");
  return {
    document,
    images: [...document.querySelectorAll("img[src]")],
  };
}

function classifyImageSource(source) {
  if (source.startsWith("#")) return "fragment";
  if (source.startsWith("//")) {
    throw new Error("Use an absolute HTTP/HTTPS URL or upload the image from the template editor.");
  }

  let url;
  try {
    url = new URL(source);
  } catch {
    return "relative";
  }

  if (url.protocol === "http:" || url.protocol === "https:") return "remote";
  if (url.protocol === "data:") {
    throw new Error("Embedded image data cannot be saved. Re-upload the image with Upload asset.");
  }
  if (url.protocol === "blob:") {
    throw new Error("Temporary image URLs cannot be saved. Re-upload the image with Upload asset.");
  }
  throw new Error("Use an uploaded image or an absolute HTTP/HTTPS URL for each image.");
}

function serializeDocument(document, originalHtml) {
  const hasHeadContent = [...document.head.childNodes].some((node) =>
    node.nodeType !== Node.TEXT_NODE || node.textContent.trim(),
  );
  if (document.doctype || hasHeadContent || document.documentElement.attributes.length) {
    return `${document.doctype ? `<!DOCTYPE ${document.doctype.name}>` : ""}${document.documentElement.outerHTML}`;
  }
  return document.body.innerHTML || originalHtml;
}

function validateUploadUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Cloudflare did not return a valid image upload URL.");
  }
  if (
    url.protocol !== "https:" ||
    !url.hostname.endsWith(".r2.cloudflarestorage.com") ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new Error("Cloudflare returned an unexpected image upload destination.");
  }
  return url.href;
}

function validateFileUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Cloudflare did not return a valid permanent image URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("Cloudflare returned an invalid permanent image URL.");
  }
  return value;
}

export async function uploadAndRewriteEmailImages(html, files = []) {
  const validation = validateEmailHtml(html);
  if (!validation.valid) {
    throw new Error(validation.message || EMAIL_HTML_DOCUMENT_ERROR);
  }
  const { document, images } = getImageSources(html);
  const filesByPath = new Map();
  for (const entry of files) {
    if (!entry || typeof entry.relativePath !== "string" || !(entry.file instanceof File)) {
      throw new Error("An email image is missing its selected file. Re-upload it before saving.");
    }
    if (filesByPath.has(entry.relativePath) && filesByPath.get(entry.relativePath).file !== entry.file) {
      throw new Error("Two selected images have the same upload path. Re-upload them before saving.");
    }
    if (entry.file.size > MAX_IMAGE_SIZE) {
      throw new Error(`${entry.file.name}: images must be 5 MB or smaller.`);
    }
    filesByPath.set(entry.relativePath, entry);
  }

  const requiredPaths = new Set();
  for (const image of images) {
    const source = image.getAttribute("src") || "";
    if (!source.trim()) {
      throw new Error("An image is missing its source. Upload an image or remove the empty image element.");
    }
    const sourceType = classifyImageSource(source);
    if (sourceType === "relative") {
      if (!filesByPath.has(source)) {
        throw new Error(`No selected file matches image source "${source.slice(0, 120)}". Re-upload the image before saving.`);
      }
      requiredPaths.add(source);
    }
  }

  if (!requiredPaths.size) return { html: String(html || ""), uploads: [] };

  const manifest = [...requiredPaths].map((relativePath) => {
    const { file } = filesByPath.get(relativePath);
    if (!file.type.startsWith("image/")) {
      throw new Error(`${file.name}: choose a supported image file.`);
    }
    return {
      relativePath,
      contentType: file.type,
      size: file.size,
    };
  });

  const response = await authenticatedFetch("/api/email-assets/presign", {
    method: "POST",
    body: JSON.stringify({ html: String(html || ""), files: manifest }),
  });
  const uploads = response.data?.uploads;
  if (!Array.isArray(uploads)) {
    throw new Error("Cloudflare did not return image upload details.");
  }

  const uploadsByPath = new Map();
  for (const upload of uploads) {
    if (!upload || typeof upload.relativePath !== "string" || uploadsByPath.has(upload.relativePath)) {
      throw new Error("Cloudflare returned ambiguous image upload details.");
    }
    uploadsByPath.set(upload.relativePath, upload);
  }

  const pendingUploads = [...requiredPaths].map((relativePath) => {
    const upload = uploadsByPath.get(relativePath);
    const entry = filesByPath.get(relativePath);
    if (!upload?.fileUrl || !upload?.uploadUrl) {
      throw new Error(`${entry.file.name}: Cloudflare did not return an upload URL.`);
    }
    validateFileUrl(upload.fileUrl);
    return { relativePath, upload, file: entry.file };
  });

  const results = await Promise.allSettled(pendingUploads.map(async ({ upload, file }) => {
    const uploadUrl = validateUploadUrl(upload.uploadUrl);
    let response;
    try {
      response = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
        credentials: "omit",
        redirect: "error",
      });
    } catch (error) {
      console.error("[EMAIL_IMAGE_UPLOAD] Cloudflare PUT failed", {
        fileName: file.name,
        pageOrigin: globalThis.location?.origin || null,
        uploadHost: new URL(uploadUrl).host,
        errorName: error instanceof Error ? error.name : "UnknownError",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      throw new Error(`${file.name}: Cloudflare's upload response was blocked. Check the bucket CORS policy and the PUT status in DevTools.`);
    }
    if (!response.ok) {
      throw new Error(`${file.name}: Cloudflare rejected the upload (HTTP ${response.status}).`);
    }
  }));
  const failures = results
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason.message || "An image upload failed.");
  if (failures.length) {
    throw new Error(`Images were not saved, so the template was not saved:\n${failures.join("\n")}`);
  }

  for (const image of images) {
    const relativePath = image.getAttribute("src");
    const upload = uploadsByPath.get(relativePath);
    if (upload) image.setAttribute("src", upload.fileUrl);
  }

  return {
    html: serializeDocument(document, String(html || "")),
    uploads,
  };
}
