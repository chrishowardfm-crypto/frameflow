import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getOutputDimensions, getSupportedMimeTypes, isSafeDirectVideoUrl, makeZip, safeFileName } from "../src/core.mjs";

const database = JSON.parse(await readFile(new URL("../formats.json", import.meta.url), "utf8"));

test("the preset database has all five platforms and separates paid placements", () => {
  assert.deepEqual(database.platforms.map((platform) => platform.id), [
    "youtube", "instagram", "tiktok", "snapchat", "facebook",
  ]);
  for (const platform of database.platforms) {
    assert.ok(database.formats.some((format) => format.platform === platform.id && format.kind === "organic"));
    assert.ok(database.formats.some((format) => format.platform === platform.id && format.kind === "ad"));
  }
  assert.ok(database.formats.some((format) => format.id === "yt-community" && format.enabled === false));
});

test("all enabled presets have complete recommendations and valid aspect ratios", () => {
  for (const format of database.formats.filter((entry) => entry.enabled !== false)) {
    for (const property of [
      "category", "placement", "aspectRatio", "recommendedResolution", "resolutionOptions",
      "minResolution", "maxResolution", "codecs", "containers", "frameRate", "maxFileSize",
      "duration", "safeZone", "specType", "referenceUrl", "lastVerified",
    ]) assert.ok(Object.hasOwn(format, property), `${format.id} is missing ${property}`);
    assert.ok(format.width > 0 && format.height > 0, `${format.id} has no output dimensions`);
    assert.match(format.referenceUrl, /^https:\/\/\S+$/);
    const difference = Math.abs(format.width / format.height - Number(format.aspectRatio.split(":")[0]) / Number(format.aspectRatio.split(":")[1]));
    assert.ok(difference < 0.003, `${format.id} ratio does not match its dimensions`);
  }
});

test("source cropping yields the target aspect without stretching or upscaling", () => {
  const cases = [
    [1920, 1080, 1080, 1920],
    [1080, 1920, 1920, 1080],
    [1920, 1080, 1080, 1080],
    [1080, 1080, 1080, 1920],
    [1080, 1080, 1920, 1080],
    [1080, 1920, 1080, 1080],
    [1920, 1080, 1080, 566],
    [1080, 1350, 1080, 1920],
    [1080, 1920, 1080, 1350],
    [3840, 2160, 1080, 1920],
    [640, 480, 1080, 1920],
    [2160, 3840, 1920, 1080],
  ];
  for (const [sourceWidth, sourceHeight, targetWidth, targetHeight] of cases) {
    const result = getOutputDimensions(sourceWidth, sourceHeight, targetWidth, targetHeight);
    assert.ok(Math.abs((result.width / result.height) / (targetWidth / targetHeight) - 1) < 1e-10);
    assert.ok(result.width <= result.cropWidth && result.height <= result.cropHeight);
  }
  assert.throws(() => getOutputDimensions(0, 720, 1080, 1920), RangeError);
});

test("direct URL validation rejects local and credentialed URLs", () => {
  for (const url of [
    "file:///tmp/video.mp4", "http://localhost/video.mp4", "http://127.0.0.1/video.mp4",
    "http://10.1.2.3/video.mp4", "http://192.168.1.2/video.mp4",
    "http://172.31.0.1/video.mp4", "http://[::1]/video.mp4",
    "https://user:pass@example.com/video.mp4",
  ]) assert.equal(isSafeDirectVideoUrl(url), false, url);
  for (const url of [
    "https://example.com/video.mp4", "https://cdn.example.org/path?sig=abc",
    "https://fcbarcelona.com/video.mp4",
  ]) assert.equal(isSafeDirectVideoUrl(url), true, url);
});

test("browser export format detection includes only codecs the recorder reports", () => {
  const formats = getSupportedMimeTypes({ isTypeSupported: (mimeType) => mimeType.includes("vp8") });
  assert.deepEqual(formats.map((format) => format.mimeType), ["video/webm;codecs=vp8,opus"]);
  assert.deepEqual(getSupportedMimeTypes(), []);
});

test("output filenames are filesystem-safe", () => {
  assert.equal(safeFileName("my video / take 1"), "my-video-take-1");
  assert.equal(safeFileName(""), "video");
});

test("batch archive is a readable, valid ZIP with the requested entries", async () => {
  const zip = await makeZip([
    { name: "short.webm", blob: new Blob(["short video"]) },
    { name: "wide.webm", blob: new Blob(["wide video"]) },
  ]);
  const bytes = new Uint8Array(await zip.arrayBuffer());
  assert.equal(zip.type, "application/zip");
  assert.equal(new DataView(bytes.buffer).getUint32(0, true), 0x04034b50);
  assert.equal(new DataView(bytes.buffer).getUint32(bytes.length - 22, true), 0x06054b50);
  assert.equal(new DataView(bytes.buffer).getUint16(bytes.length - 14, true), 2);
  assert.ok(new TextDecoder().decode(bytes).includes("short.webm"));
  assert.ok(new TextDecoder().decode(bytes).includes("wide.webm"));
});
