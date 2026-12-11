import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createR2Client,
  createPresignedEmailAssetUploads,
  EMAIL_IMAGE_UPLOAD_EXPIRY_SECONDS,
} from "../services/emailAssetService.js";

const userId = "92d7b485-01b1-4eab-9f4b-866d9eb7a2c3";
const config = {
  bucketName: "bzade-assets",
  publicBaseUrl: new URL("https://assets.example.com/email"),
};
const file = (relativePath, overrides = {}) => ({
  relativePath,
  contentType: "image/png",
  size: 1024,
  ...overrides,
});

test("parses image sources and signs only referenced, relative image files", async () => {
  const signed = [];
  const uploads = await createPresignedEmailAssetUploads({
    userId,
    html: '<div><IMG src="images/slot/hero.png"><img src="images/slot/hero.png"><img src="https://images.example.com/logo.png"></div>',
    files: [file("images/slot/hero.png"), file("images/unused/extra.png")],
  }, {
    config,
    client: {},
    signUrl: async (_client, command, options) => {
      signed.push({ command: command.input, options });
      return "https://account-id.r2.cloudflarestorage.com/bzade-assets/upload?signature=test";
    },
  });

  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].relativePath, "images/slot/hero.png");
  assert.equal(uploads[0].fileUrl, `https://assets.example.com/email/${uploads[0].key.split("/").map(encodeURIComponent).join("/")}`);
  assert.match(uploads[0].key, new RegExp(`^emails/${userId}/[0-9a-f-]{36}-images/slot/hero\\.png$`));
  assert.equal(signed.length, 1);
  assert.equal(signed[0].command.ContentType, "image/png");
  assert.equal(signed[0].command.ContentLength, 1024);
  assert.equal(signed[0].options.expiresIn, EMAIL_IMAGE_UPLOAD_EXPIRY_SECONDS);
});

test("rejects unresolved relative image sources and embedded image data", async () => {
  await assert.rejects(
    createPresignedEmailAssetUploads({
      userId,
      html: '<img src="images/missing.png">',
      files: [],
    }, { config, client: {}, signUrl: async () => "unused" }),
    { code: "INVALID_EMAIL_IMAGE_UPLOAD" },
  );
  await assert.rejects(
    createPresignedEmailAssetUploads({
      userId,
      html: '<img src="data:image/png;base64,AAAA">',
      files: [],
    }, { config, client: {}, signUrl: async () => "unused" }),
    { code: "INVALID_EMAIL_IMAGE_UPLOAD" },
  );
  await assert.rejects(
    createPresignedEmailAssetUploads({
      userId,
      html: '<p>Picture:</p><img src="">',
      files: [],
    }, { config, client: {}, signUrl: async () => "unused" }),
    { code: "INVALID_EMAIL_IMAGE_UPLOAD" },
  );
});

test("rejects ambiguous duplicate paths and unsupported image types", async () => {
  await assert.rejects(
    createPresignedEmailAssetUploads({
      userId,
      html: '<img src="images/slot/hero.png">',
      files: [file("images/slot/hero.png"), file("images/slot/hero.png")],
    }, { config, client: {}, signUrl: async () => "unused" }),
    { code: "INVALID_EMAIL_IMAGE_UPLOAD" },
  );
  await assert.rejects(
    createPresignedEmailAssetUploads({
      userId,
      html: '<img src="images/slot/hero.svg">',
      files: [file("images/slot/hero.svg", { contentType: "image/svg+xml" })],
    }, { config, client: {}, signUrl: async () => "unused" }),
    { code: "INVALID_EMAIL_IMAGE_UPLOAD" },
  );
  await assert.rejects(
    createPresignedEmailAssetUploads({
      userId,
      html: '<img src="images/../private.png">',
      files: [file("images/../private.png")],
    }, { config, client: {}, signUrl: async () => "unused" }),
    { code: "INVALID_EMAIL_IMAGE_UPLOAD" },
  );
});

test("creates separate collision-resistant object keys for each selected image", async () => {
  const uploads = await createPresignedEmailAssetUploads({
    userId,
    html: '<img src="images/a/hero.png"><img src="images/b/hero.png">',
    files: [file("images/a/hero.png"), file("images/b/hero.png", { contentType: "image/jpeg" })],
  }, {
    config,
    client: {},
    signUrl: async () => "https://account-id.r2.cloudflarestorage.com/upload?signature=test",
  });

  assert.equal(uploads.length, 2);
  assert.notEqual(uploads[0].key, uploads[1].key);
  assert.ok(uploads.every((upload) => upload.key.startsWith(`emails/${userId}/`)));
});

test("presigned R2 uploads omit SDK-injected optional CRC32 checksums", async () => {
  const uploads = await createPresignedEmailAssetUploads({
    userId,
    html: '<img src="images/slot/hero.png">',
    files: [file("images/slot/hero.png")],
  }, {
    config: {
      ...config,
      accountId: "266e34bac079079068639cb41aeed4b3",
      accessKeyId: "test-access-key",
      secretAccessKey: "test-secret-key",
    },
    client: createR2Client({
      accountId: "266e34bac079079068639cb41aeed4b3",
      accessKeyId: "test-access-key",
      secretAccessKey: "test-secret-key",
    }),
  });

  const signedUrl = new URL(uploads[0].uploadUrl);
  assert.equal(signedUrl.searchParams.has("x-amz-checksum-crc32"), false);
  assert.equal(signedUrl.searchParams.has("x-amz-sdk-checksum-algorithm"), false);
  assert.match(signedUrl.searchParams.get("X-Amz-SignedHeaders"), /content-length/);
});

test("accepts images up to 5 MB and rejects larger files", async () => {
  const fiveMegabytes = 5 * 1024 * 1024;
  const uploads = await createPresignedEmailAssetUploads({
    userId,
    html: '<img src="images/slot/hero.png">',
    files: [file("images/slot/hero.png", { size: fiveMegabytes })],
  }, {
    config,
    client: {},
    signUrl: async () => "https://account-id.r2.cloudflarestorage.com/upload?signature=test",
  });
  assert.equal(uploads.length, 1);

  await assert.rejects(
    createPresignedEmailAssetUploads({
      userId,
      html: '<img src="images/slot/hero.png">',
      files: [file("images/slot/hero.png", { size: fiveMegabytes + 1 })],
    }, { config, client: {}, signUrl: async () => "unused" }),
    /5 MB or smaller/,
  );
});
