export function getOutputDimensions(sourceWidth, sourceHeight, targetWidth, targetHeight) {
  for (const value of [sourceWidth, sourceHeight, targetWidth, targetHeight]) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError("Video dimensions must be positive finite numbers.");
    }
  }

  const ratio = targetWidth / targetHeight;
  const cropWidth = Math.min(sourceWidth, sourceHeight * ratio);
  const cropHeight = Math.min(sourceHeight, sourceWidth / ratio);
  const scale = Math.min(1, targetWidth / cropWidth, targetHeight / cropHeight);
  const gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
  const divisor = gcd(targetWidth, targetHeight);
  const ratioWidth = targetWidth / divisor;
  const ratioHeight = targetHeight / divisor;
  const multiple = Math.max(1, Math.floor(Math.min(
    (cropWidth * scale) / ratioWidth,
    (cropHeight * scale) / ratioHeight,
  )));
  const width = Math.max(1, ratioWidth * multiple);
  const height = Math.max(1, ratioHeight * multiple);

  return { width, height, cropWidth, cropHeight };
}

export function getSupportedMimeTypes(MediaRecorderClass = globalThis.MediaRecorder) {
  if (!MediaRecorderClass?.isTypeSupported) return [];
  return [
    { mimeType: "video/webm;codecs=vp9,opus", label: "WebM · VP9" },
    { mimeType: "video/webm;codecs=vp8,opus", label: "WebM · VP8" },
    { mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", label: "MP4 · H.264" },
    { mimeType: "video/mp4", label: "MP4 · browser default" },
    { mimeType: "video/webm", label: "WebM · browser default" },
  ].filter((format) => MediaRecorderClass.isTypeSupported(format.mimeType));
}

export function isSafeDirectVideoUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return false;
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) return false;
  if (hostname.includes(":")) return false;

  const ipv4 = hostname.split(".").map(Number);
  if (
    ipv4.length === 4 &&
    ipv4.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)
  ) {
    const [a, b] = ipv4;
    if (a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224) return false;
  }
  return true;
}

export function safeFileName(value) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100) || "video";
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export async function makeZip(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const body = new Uint8Array(await file.blob.arrayBuffer());
    const checksum = crc32(body);
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, body.length, true);
    localView.setUint32(22, body.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);
    localParts.push(local, body);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, body.length, true);
    centralView.setUint32(24, body.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    centralParts.push(central);
    offset += local.length + body.length;
  }

  const centralSize = centralParts.reduce((size, part) => size + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
}
