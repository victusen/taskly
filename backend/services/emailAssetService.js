import { randomUUID } from "node:crypto";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { parse } from "parse5";

import { ENV } from "../config/env.js";

export const MAX_EMAIL_IMAGE_SIZE = 5 * 1024 * 1024;
export const EMAIL_IMAGE_UPLOAD_EXPIRY_SECONDS = 150;

const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);
const USER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IMAGE_PATH_PATTERN = /^images\/[A-Za-z0-9._/-]+$/;

let r2Client;

export class EmailAssetError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function invalidRequest(message) {
  return new EmailAssetError(400, "INVALID_EMAIL_IMAGE_UPLOAD", message);
}

function getImageSources(html) {
  const document = parse(html);
  const sources = new Set();
  const visit = (node) => {
    if (node.tagName === "img") {
      const source = node.attrs?.find((attribute) => attribute.name === "src")?.value;
      sources.add(source || "");
    }
    for (const child of node.childNodes || []) visit(child);
    if (node.content) visit(node.content);
  };
  visit(document);
  return [...sources];
}

function isExternalSource(source) {
  if (source.startsWith("//")) {
    throw invalidRequest("Use an absolute HTTP/HTTPS URL for external images.");
  }
  try {
    const url = new URL(source);
    if (url.protocol === "http:" || url.protocol === "https:") return true;
    if (url.protocol === "data:") {
      throw invalidRequest("Embedded image data is not supported. Re-upload images from the template editor.");
    }
    if (url.protocol === "blob:") {
      throw invalidRequest("Temporary image URLs cannot be saved. Re-upload images from the template editor.");
    }
    if (url.protocol !== "file:") {
      throw invalidRequest("Image sources must be uploaded files or absolute HTTP/HTTPS URLs.");
    }
    throw invalidRequest("Local file image sources cannot be saved. Upload the image from the template editor.");
  } catch (error) {
    if (error instanceof EmailAssetError) throw error;
    return false;
  }
}

function validateRelativePath(value) {
  if (
    typeof value !== "string" ||
    value.length > 512 ||
    !IMAGE_PATH_PATTERN.test(value) ||
    value.split("/").some((segment) => !segment || segment === "." || segment === "..") ||
    /[\u0000-\u001f\u007f\\?#%]/.test(value)
  ) {
    throw invalidRequest("An image has an invalid relative upload path.");
  }
  return value;
}

function sanitizeKeyPath(relativePath) {
  return relativePath.split("/").map((segment) =>
    segment
      .normalize("NFKC")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/^\.+/, "")
      .slice(0, 100) || "image",
  ).join("/");
}

function getR2Config() {
  const {
    R2_ACCOUNT_ID: accountId,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
    R2_BUCKET_NAME: bucketName,
    R2_PUBLIC_BASE_URL: publicBaseUrl,
  } = ENV;
  if (![accountId, accessKeyId, secretAccessKey, bucketName, publicBaseUrl].every(Boolean)) {
    throw new EmailAssetError(
      503,
      "R2_NOT_CONFIGURED",
      "Cloudflare image storage is not configured. Contact support or try again later.",
    );
  }

  let publicUrl;
  try {
    publicUrl = new URL(publicBaseUrl);
  } catch {
    throw new EmailAssetError(503, "R2_NOT_CONFIGURED", "Cloudflare image storage has an invalid public URL.");
  }
  if (
    !/^[a-f0-9]{32}$/i.test(accountId) ||
    !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/i.test(bucketName) ||
    publicUrl.protocol !== "https:" ||
    publicUrl.username ||
    publicUrl.password ||
    publicUrl.search ||
    publicUrl.hash
  ) {
    throw new EmailAssetError(503, "R2_NOT_CONFIGURED", "Cloudflare image storage settings are invalid.");
  }

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicBaseUrl: publicUrl,
  };
}

export function createR2Client(config) {
  return new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    // R2 rejects optional CRC32 full-object checksums on presigned PUT requests.
    requestChecksumCalculation: "WHEN_REQUIRED",
  });
}

function getR2Client(config) {
  if (!r2Client) r2Client = createR2Client(config);
  return r2Client;
}

function createFileUrl(publicBaseUrl, key) {
  const basePath = publicBaseUrl.pathname.replace(/\/+$/, "");
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  return `${publicBaseUrl.origin}${basePath}/${encodedKey}`;
}

export async function createPresignedEmailAssetUploads(
  { userId, html, files },
  { config, client, signUrl = getSignedUrl } = {},
) {
  if (!USER_ID_PATTERN.test(String(userId || ""))) {
    throw new EmailAssetError(401, "UNAUTHORIZED", "Please sign in again.");
  }
  if (typeof html !== "string" || Buffer.byteLength(html, "utf8") > 102_000) {
    throw invalidRequest("The email template is missing or is too large to upload images.");
  }
  if (!Array.isArray(files)) {
    throw invalidRequest("Image upload details must be provided as a list.");
  }

  const filesByPath = new Map();
  for (const file of files) {
    const relativePath = validateRelativePath(file?.relativePath);
    if (filesByPath.has(relativePath)) {
      throw invalidRequest("Two image uploads use the same path. Refresh the editor and select the images again.");
    }
    if (!ALLOWED_IMAGE_TYPES.has(file?.contentType)) {
      throw invalidRequest(`"${relativePath}" must be a PNG, JPEG, GIF, or WebP image.`);
    }
    if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_EMAIL_IMAGE_SIZE) {
      throw invalidRequest(`"${relativePath}" must be 5 MB or smaller.`);
    }
    filesByPath.set(relativePath, file);
  }

  const referencedPaths = [];
  for (const source of getImageSources(html)) {
    if (!source.trim()) {
      throw invalidRequest("An image is missing its source. Upload the image or remove the empty image element.");
    }
    if (source.startsWith("#") || isExternalSource(source)) continue;
    const relativePath = validateRelativePath(source);
    if (!filesByPath.has(relativePath)) {
      throw invalidRequest(`No selected file matches image source "${relativePath.slice(0, 120)}".`);
    }
    if (!referencedPaths.includes(relativePath)) referencedPaths.push(relativePath);
  }

  if (referencedPaths.length === 0) return [];

  const storage = config || getR2Config();
  const signerClient = client || getR2Client(storage);
  return Promise.all(referencedPaths.map(async (relativePath) => {
    const file = filesByPath.get(relativePath);
    const key = `emails/${userId}/${randomUUID()}-${sanitizeKeyPath(relativePath)}`;
    const command = new PutObjectCommand({
      Bucket: storage.bucketName,
      Key: key,
      ContentType: file.contentType,
      ContentLength: file.size,
    });
    const uploadUrl = await signUrl(signerClient, command, {
      expiresIn: EMAIL_IMAGE_UPLOAD_EXPIRY_SECONDS,
    });
    return {
      relativePath,
      key,
      uploadUrl,
      fileUrl: createFileUrl(storage.publicBaseUrl, key),
    };
  }));
}
