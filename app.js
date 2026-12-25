import { getOutputDimensions, getSupportedMimeTypes, isSafeDirectVideoUrl, makeZip, safeFileName } from "./src/core.mjs";

const MAX_FILE_BYTES = 250 * 1024 * 1024;
const MAX_ZIP_BYTES = 500 * 1024 * 1024;
const URL_FETCH_TIMEOUT_MS = 120_000;
const MAX_BATCH_SIZE = 8;
const MIME_BY_EXTENSION = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  m4v: "video/mp4",
  mkv: "video/x-matroska",
  ogv: "video/ogg",
};
const ICONS = {
  youtube: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="2.1" y="4.3" width="15.8" height="11.4" rx="3.3" fill="currentColor"/><path d="m8.3 7 5 3-5 3V7Z" fill="white"/></svg>',
  instagram: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="3" y="3" width="14" height="14" rx="4" stroke="currentColor" stroke-width="1.8"/><circle cx="10" cy="10" r="3.2" stroke="currentColor" stroke-width="1.8"/><circle cx="14.5" cy="5.8" r="1" fill="currentColor"/></svg>',
  tiktok: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M11.5 3v9.1a3.4 3.4 0 1 1-3-3.4v2.8a.8.8 0 1 0 .2 1.6.8.8 0 0 0 .8-.8V3h2Zm0 0c.3 2 1.5 3.4 3.5 3.7v2.5a6.1 6.1 0 0 1-3.5-1.6V3Z" fill="currentColor"/></svg>',
  snapchat: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 3.3c-2.7 0-3.6 2-3.6 4.1 0 .7.1 1.5.1 2.2-.5.3-1.1-.2-1.7-.2-.4 0-.8.2-.8.6 0 .7 1.3 1.1 2.1 1.3-.5 1-1.5 1.7-2.7 2-.4.1-.6.3-.5.6.1.5 1.5.6 2.1.8.3.1.3.8.6 1 .3.1 1-.2 1.6-.1 1 .1 1.7.9 2.8.9s1.8-.8 2.8-.9c.6-.1 1.3.2 1.6.1.3-.2.3-.9.6-1 .6-.2 2-.3 2.1-.8.1-.3-.1-.5-.5-.6-1.2-.3-2.2-1-2.7-2 .8-.2 2.1-.6 2.1-1.3 0-.4-.4-.6-.8-.6-.6 0-1.2.5-1.7.2 0-.7.1-1.5.1-2.2 0-2.1-.9-4.1-3.6-4.1Z" fill="currentColor"/></svg>',
  facebook: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M11.7 17v-6h2l.3-2.4h-2.3V7.1c0-.7.2-1.2 1.2-1.2h1.2V3.8c-.2 0-1-.1-1.9-.1-1.9 0-3.2 1.2-3.2 3.3v1.6H7V11h2v6h2.7Z" fill="currentColor"/></svg>',
};

const state = {
  database: null,
  activePlatform: "all",
  selected: new Set(["ig-reels"]),
  sourceFile: null,
  sourceReady: false,
  importing: false,
  sourceObjectUrl: null,
  outputResults: [],
  processing: false,
  cancelled: false,
  recorder: null,
  audioContext: null,
  audioSource: null,
  toastTimer: null,
};

const elements = Object.fromEntries([
  "dropzone", "video-file", "url-form", "video-url", "source-status", "video-info",
  "platform-filters", "preset-list", "selection-count", "output-format",
  "convert-button", "source-video", "render-canvas", "progress-section",
  "progress-title", "progress-detail", "progress-bar", "progress-queue",
  "cancel-button", "results-section", "results-list", "download-all", "toast",
].map((id) => [id, document.getElementById(id)]));

function platformById(id) {
  return state.database.platforms.find((platform) => platform.id === id);
}

function formatById(id) {
  return state.database.formats.find((format) => format.id === id);
}

function platformIcon(id) {
  return ICONS[id] || "";
}

function showToast(message, isError = false) {
  elements.toast.textContent = message;
  elements.toast.classList.toggle("error", isError);
  elements.toast.classList.add("visible");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => elements.toast.classList.remove("visible"), 4400);
}

function updateStatus(message = "", kind = "") {
  elements["source-status"].textContent = message;
  elements["source-status"].className = `source-status ${kind}`;
}

function renderPlatformFilters() {
  const filters = [{ id: "all", name: "All platforms" }, ...state.database.platforms];
  elements["platform-filters"].replaceChildren(...filters.map((platform) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "platform-tab";
    button.setAttribute("aria-pressed", String(platform.id === state.activePlatform));
    if (platform.id !== "all") {
      const icon = document.createElement("span");
      icon.className = "platform-icon";
      icon.style.color = platform.color;
      icon.innerHTML = platformIcon(platform.id);
      button.append(icon);
    }
    button.append(document.createTextNode(platform.name));
    button.addEventListener("click", () => {
      state.activePlatform = platform.id;
      renderPlatformFilters();
      renderPresets();
    });
    return button;
  }));
}

function aspectIcon(format) {
  const icon = document.createElement("span");
  const ratio = format.width / format.height;
  if (ratio >= 1) {
    icon.style.width = "27px";
    icon.style.height = `${Math.max(14, 25 / ratio)}px`;
  } else {
    icon.style.width = `${Math.max(12, 22 * ratio)}px`;
    icon.style.height = "29px";
  }
  return icon;
}

function renderPresets() {
  const formats = state.database.formats.filter((format) =>
    state.activePlatform === "all" || format.platform === state.activePlatform);

  elements["preset-list"].replaceChildren(...formats.map((format) => {
    const enabled = format.enabled !== false;
    const card = document.createElement("div");
    card.className = `preset-card${state.selected.has(format.id) ? " selected" : ""}${enabled ? "" : " disabled"}`;
    card.setAttribute("role", enabled ? "checkbox" : "group");
    card.setAttribute("aria-checked", String(state.selected.has(format.id)));
    if (enabled) {
      card.tabIndex = 0;
      card.addEventListener("click", () => togglePreset(format.id));
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          togglePreset(format.id);
        }
      });
    } else {
      card.setAttribute("aria-label", `${format.category} unavailable: ${format.safeZone}`);
    }

    const checkbox = document.createElement("span");
    checkbox.className = "preset-check";
    checkbox.textContent = state.selected.has(format.id) ? "✓" : "";
    const aspect = document.createElement("span");
    aspect.className = "aspect-icon";
    if (format.width) aspect.append(aspectIcon(format));
    else aspect.textContent = "—";
    const text = document.createElement("span");
    text.className = "preset-text";
    const name = document.createElement("span");
    name.className = "preset-name";
    name.append(document.createTextNode(format.category));
    if (format.kind === "ad") {
      const tag = document.createElement("span");
      tag.className = "ad-tag";
      tag.textContent = "Ad";
      name.append(tag);
    } else if (!enabled) {
      const tag = document.createElement("span");
      tag.className = "ad-tag unavailable-tag";
      tag.textContent = "Not confirmed";
      name.append(tag);
    }
    const detail = document.createElement("span");
    detail.className = "preset-detail";
    detail.textContent = enabled
      ? `${format.aspectRatio} · ${format.recommendedResolution} · ${format.placement}`
      : "No verified export preset — availability varies";
    text.append(name, detail);
    const reference = document.createElement("a");
    reference.className = "preset-info";
    reference.href = format.referenceUrl;
    reference.target = "_blank";
    reference.rel = "noreferrer";
    reference.title = "Open platform reference";
    reference.setAttribute("aria-label", `Platform reference for ${format.category}`);
    reference.textContent = "↗";
    reference.addEventListener("click", (event) => event.stopPropagation());
    card.append(checkbox, aspect, text, reference);
    return card;
  }));

  const count = state.selected.size;
  elements["selection-count"].textContent = `${count} selected`;
  elements["convert-button"].disabled = !state.sourceReady || count === 0 || state.processing || state.importing;
  updatePreview();
}

function togglePreset(id) {
  if (state.selected.has(id)) state.selected.delete(id);
  else if (state.selected.size >= MAX_BATCH_SIZE) {
    showToast(`Choose up to ${MAX_BATCH_SIZE} formats at a time to keep this browser responsive.`, true);
    return;
  } else state.selected.add(id);
  renderPresets();
}

function getSourceDisplaySize() {
  const video = elements["source-video"];
  return { width: video.videoWidth, height: video.videoHeight };
}

function setCanvasCrop(canvas, format) {
  const video = elements["source-video"];
  if (!video.videoWidth || !video.videoHeight || !format.width) return null;
  const { width, height, cropWidth, cropHeight } = getOutputDimensions(
    video.videoWidth, video.videoHeight, format.width, format.height,
  );
  canvas.width = width;
  canvas.height = height;
  const x = (video.videoWidth - cropWidth) / 2;
  const y = (video.videoHeight - cropHeight) / 2;
  const context = canvas.getContext("2d", { alpha: false });
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(video, x, y, cropWidth, cropHeight, 0, 0, width, height);
  return { width, height, x, y, cropWidth, cropHeight };
}

function updatePreview() {
  if (!state.sourceFile || !elements["source-video"].videoWidth) return;
  const format = formatById([...state.selected][0]);
  if (!format?.width) return;
  const preview = document.getElementById("preview-canvas");
  if (preview) {
    setCanvasCrop(preview, format);
    const previewScale = Math.min(76 / format.width, 76 / format.height);
    preview.style.width = `${format.width * previewScale}px`;
    preview.style.height = `${format.height * previewScale}px`;
  }
  const details = elements["video-info"].querySelector(".video-details");
  if (details) {
    details.textContent = `${format.aspectRatio} crop preview · ${format.category} · centered crop`;
  }
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return "Unknown duration";
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function showVideoInfo(file) {
  const video = elements["source-video"];
  const { width, height } = getSourceDisplaySize();
  const aspect = width / height;
  const targetFormat = formatById([...state.selected][0]);
  elements["video-info"].hidden = false;
  elements["video-info"].innerHTML = "";
  const preview = document.createElement("canvas");
  preview.id = "preview-canvas";
  preview.width = 320;
  preview.height = 180;
  const text = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = file.name;
  const specs = document.createElement("span");
  specs.textContent = `${width} × ${height} · ${aspect.toFixed(2)}:1 · ${formatDuration(video.duration)} · ${formatBytes(file.size)}`;
  const details = document.createElement("span");
  details.className = "video-details";
  details.textContent = targetFormat ? `${targetFormat.aspectRatio} crop preview · ${targetFormat.category} · centered crop` : "Centered crop preview";
  text.append(name, specs, details);
  elements["video-info"].append(preview, text);
  updatePreview();
}

function clearResults() {
  state.outputResults = [];
  elements["results-section"].hidden = true;
  elements["results-list"].replaceChildren();
}

function setSource(file, fromImport = false) {
  if (!file) return;
  if (state.processing || (state.importing && !fromImport)) {
    showToast("Finish or cancel the current task before changing the source video.", true);
    return;
  }
  if (file.size > MAX_FILE_BYTES) {
    updateStatus("This file is over the 250 MB browser limit. Try a smaller export.", "error");
    return;
  }
  const looksLikeVideo = file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v|mkv|avi|ogv)$/i.test(file.name);
  if (!looksLikeVideo) {
    updateStatus("That file doesn’t look like a supported video. Choose MP4, MOV, WebM, M4V, MKV, AVI, or OGV.", "error");
    return;
  }
  if (state.sourceObjectUrl) URL.revokeObjectURL(state.sourceObjectUrl);
  state.sourceFile = file;
  state.sourceReady = false;
  state.sourceObjectUrl = URL.createObjectURL(file);
  clearResults();
  elements["convert-button"].disabled = true;
  elements["video-info"].hidden = true;
  elements["source-video"].pause();
  elements["source-video"].src = state.sourceObjectUrl;
  elements["source-video"].load();
  elements["source-video"].muted = false;
  elements["source-video"].volume = 0;
  updateStatus("Checking video dimensions and playback support…");
}

function isPrivateRedirect(url) {
  return !isSafeDirectVideoUrl(url);
}

async function importDirectUrl(value) {
  const cleaned = value.trim();
  if (!isSafeDirectVideoUrl(cleaned)) throw new Error("Enter a public http(s) URL. Local addresses and social post links are not supported.");
  if (/\.(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|snapchat\.com|facebook\.com)$/i.test(new URL(cleaned).hostname)) {
    throw new Error("Social post links can’t be imported. Download your own video through the platform and upload the file instead.");
  }
  updateStatus("Fetching the direct video link from your browser…");
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(new Error("Direct video download timed out after two minutes.")),
    URL_FETCH_TIMEOUT_MS,
  );
  try {
    const response = await fetch(cleaned, {
      mode: "cors",
      credentials: "omit",
      redirect: "follow",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`The video host returned ${response.status}.`);
    if (isPrivateRedirect(response.url)) throw new Error("The link redirected to a local or private network address and was blocked.");
    const headerSize = Number(response.headers.get("content-length"));
    if (Number.isFinite(headerSize) && headerSize > MAX_FILE_BYTES) throw new Error("This video is over the 250 MB browser limit.");
    const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const extension = new URL(response.url).pathname.match(/\.(mp4|mov|webm|m4v|mkv|ogv)$/i)?.[1]?.toLowerCase();
    if (!contentType.startsWith("video/") && !extension) throw new Error("This link didn’t return a video file. Use a direct MP4, MOV, WebM, or similar video URL.");
    if (!response.body) throw new Error("The video host didn’t provide a readable response. Try a local upload.");
    const reader = response.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_FILE_BYTES) {
        await reader.cancel();
        throw new Error("This video is over the 250 MB browser limit.");
      }
      chunks.push(value);
    }
    const blob = new Blob(chunks, { type: contentType });
    if (blob.size === 0) throw new Error("The link returned an empty file.");
    const name = decodeURIComponent(new URL(response.url).pathname.split("/").pop() || "imported-video");
    const fileType = contentType.startsWith("video/") ? contentType : MIME_BY_EXTENSION[extension];
    const file = new File([blob], name.includes(".") ? name : `${name}.${extension || "mp4"}`, { type: fileType });
    setSource(file, true);
  } finally {
    clearTimeout(timeout);
  }
}

function supportedOutputOptions() {
  const types = getSupportedMimeTypes();
  const unique = [];
  const seen = new Set();
  for (const type of types) {
    const container = type.mimeType.split("/")[1].split(";")[0];
    if (seen.has(container)) continue;
    seen.add(container);
    unique.push({ mimeType: type.mimeType, label: type.label, extension: container === "mp4" ? "mp4" : "webm" });
  }
  return unique;
}

function populateOutputFormats() {
  const options = supportedOutputOptions();
  elements["output-format"].replaceChildren(...options.map((option) => {
    const element = document.createElement("option");
    element.value = option.mimeType;
    element.textContent = option.label;
    return element;
  }));
  if (!options.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "Video encoding unsupported in this browser";
    elements["output-format"].append(option);
  }
}

function cropFrame(canvas, format) {
  const source = elements["source-video"];
  if (!source.videoWidth || !source.videoHeight || !format.width) {
    throw new Error("Couldn’t read this video’s display dimensions.");
  }
  const { width, height, cropWidth, cropHeight } = getOutputDimensions(
    source.videoWidth, source.videoHeight, format.width, format.height,
  );
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return {
    width,
    height,
    x: (source.videoWidth - cropWidth) / 2,
    y: (source.videoHeight - cropHeight) / 2,
    cropWidth,
    cropHeight,
  };
}

function waitForSeek(video, time) {
  if (Math.abs(video.currentTime - time) < 0.02) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onSeeked = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error("Couldn’t seek in the source video.")); };
    const cleanup = () => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.currentTime = time;
  });
}

function recordOne(format, exportFormat, index, total) {
  return new Promise((resolve, reject) => {
    const video = elements["source-video"];
    const canvas = elements["render-canvas"];
    let raf = 0;
    let chunks = [];
    let mediaStream;
    let audioDestination;
    let recorder;
    let finished = false;
    const cleanup = () => {
      cancelAnimationFrame(raf);
      mediaStream?.getTracks().forEach((track) => track.stop());
      audioDestination?.disconnect();
      state.audioSource?.disconnect();
      video.pause();
    };
    const fail = (error) => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(error instanceof Error ? error : new Error("Video encoding failed."));
    };
    const paint = () => {
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && !video.ended) {
        try {
          const output = formatById(format.id);
          const { x, y, cropWidth, cropHeight } = cropFrame(canvas, output);
          const context = canvas.getContext("2d", { alpha: false });
          context.drawImage(video, x, y, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
          const knownDuration = Number.isFinite(video.duration) && video.duration > 0;
          const fraction = knownDuration ? Math.min(1, video.currentTime / video.duration) : 0;
          const track = elements["progress-bar"].parentElement;
          track.classList.toggle("indeterminate", !knownDuration);
          elements["progress-bar"].style.width = knownDuration
            ? `${Math.round(((index + fraction) / total) * 100)}%`
            : "35%";
          elements["progress-detail"].textContent = knownDuration
            ? `Encoding ${index + 1} of ${total} · ${format.category} · ${formatDuration(video.currentTime)} / ${formatDuration(video.duration)} (real-time)`
            : `Encoding ${index + 1} of ${total} · ${format.category} · ${formatDuration(video.currentTime)} elapsed (real-time; duration not indexed)`;
        } catch (error) {
          fail(error);
          return;
        }
      }
      raf = requestAnimationFrame(paint);
    };

    const onStop = () => {
      if (finished) return;
      finished = true;
      cleanup();
      if (state.cancelled) {
        resolve(null);
        return;
      }
      const blob = new Blob(chunks, { type: recorder.mimeType || exportFormat.mimeType });
      if (!blob.size) {
        reject(new Error(`No video data was produced for ${format.category}.`));
        return;
      }
      const { width, height } = getOutputDimensions(
        video.videoWidth, video.videoHeight, format.width, format.height,
      );
      resolve({ format, blob, width, height, duration: video.duration, filename: makeOutputName(format, exportFormat.extension, width, height) });
    };

    try {
      if (!canvas.captureStream) throw new Error("Canvas video encoding is not supported in this browser.");
      const options = exportFormat.mimeType ? { mimeType: exportFormat.mimeType } : undefined;
      mediaStream = canvas.captureStream(30);
      if (state.audioContext && state.audioSource) {
        audioDestination = state.audioContext.createMediaStreamDestination();
        state.audioSource.connect(audioDestination);
        for (const track of audioDestination.stream.getAudioTracks()) mediaStream.addTrack(track);
      } else {
        const audioStream = video.captureStream?.() || video.mozCaptureStream?.();
        if (audioStream) {
          for (const track of audioStream.getAudioTracks()) mediaStream.addTrack(track);
        }
      }
      recorder = new MediaRecorder(mediaStream, options);
      state.recorder = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = (event) => fail(event.error || new Error("The browser stopped recording the video."));
      recorder.onstop = onStop;
      video.onended = () => {
        if (recorder.state !== "inactive") recorder.stop();
      };
      void waitForSeek(video, 0).then(async () => {
        if (state.cancelled) {
          if (recorder.state !== "inactive") recorder.stop();
          return;
        }
        const output = formatById(format.id);
        const { x, y, cropWidth, cropHeight } = cropFrame(canvas, output);
        canvas.getContext("2d", { alpha: false }).drawImage(
          video, x, y, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height,
        );
        video.muted = false;
        video.volume = state.audioContext ? 1 : 0;
        await video.play();
        recorder.start(1000);
        paint();
      }).catch(fail);
    } catch (error) {
      fail(error);
    }
  });
}

function makeOutputName(format, extension, width, height) {
  const sourceBase = safeFileName(state.sourceFile?.name.replace(/\.[^.]+$/, "") || "video");
  const platform = safeFileName(platformById(format.platform).name).toLowerCase();
  const category = safeFileName(format.category).toLowerCase();
  return `${sourceBase}-${platform}-${category}-${width}x${height}.${extension}`;
}

function addResult(result) {
  state.outputResults.push(result);
  renderResults();
}

function renderResults() {
  elements["results-section"].hidden = state.outputResults.length === 0;
  elements["results-list"].replaceChildren(...state.outputResults.map((result, index) => {
    const card = document.createElement("div");
    card.className = "result-card";
    const icon = document.createElement("span");
    icon.className = "result-icon";
    icon.innerHTML = platformIcon(result.format.platform);
    const meta = document.createElement("span");
    meta.className = "result-meta";
    const title = document.createElement("strong");
    title.textContent = `${platformById(result.format.platform).name} · ${result.format.category}`;
    const detail = document.createElement("span");
    detail.textContent = `${result.width} × ${result.height} · ${result.format.aspectRatio} · ${formatBytes(result.blob.size)} · ${result.blob.type.split(";")[0]}`;
    meta.append(title, detail);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button-dark";
    button.textContent = "Download ↓";
    button.addEventListener("click", () => downloadBlob(result.blob, result.filename));
    card.append(icon, meta, button);
    card.dataset.resultIndex = String(index);
    return card;
  }));
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function downloadAll() {
  if (!state.outputResults.length) return;
  const totalSize = state.outputResults.reduce((total, result) => total + result.blob.size, 0);
  if (totalSize > MAX_ZIP_BYTES) {
    showToast("These exports exceed the 500 MB ZIP memory limit. Download each finished video separately.", true);
    return;
  }
  elements["download-all"].disabled = true;
  elements["download-all"].textContent = "Preparing ZIP…";
  try {
    const zip = await makeZip(state.outputResults.map((result) => ({ name: result.filename, blob: result.blob })));
    downloadBlob(zip, "frameflow-exports.zip");
  } catch (error) {
    showToast(`Couldn’t package the downloads: ${error.message}`, true);
  } finally {
    elements["download-all"].disabled = false;
    elements["download-all"].innerHTML = 'Download all <span aria-hidden="true">↓</span>';
  }
}

function renderQueue(formats, activeId, completedIds) {
  elements["progress-queue"].replaceChildren(...formats.map((format) => {
    const chip = document.createElement("span");
    chip.className = `queue-chip${format.id === activeId ? " active" : ""}${completedIds.has(format.id) ? " done" : ""}`;
    chip.textContent = `${completedIds.has(format.id) ? "✓ " : ""}${format.category}`;
    return chip;
  }));
}

async function convertSelected() {
  if (state.processing || !state.sourceFile) return;
  const formats = [...state.selected].map(formatById).filter((format) => format?.enabled !== false);
  if (!formats.length) return;
  if (formats.length > MAX_BATCH_SIZE) {
    showToast(`Choose no more than ${MAX_BATCH_SIZE} formats at a time.`, true);
    return;
  }
  const mimeType = elements["output-format"].value;
  const extension = mimeType.split("/")[1]?.split(";")[0] === "mp4" ? "mp4" : "webm";
  const exportFormat = { mimeType, extension };
  if (typeof MediaRecorder === "undefined" || !elements["render-canvas"].captureStream) {
    showToast("This browser doesn’t support in-browser video export. Try a current version of Chrome, Edge, or Firefox.", true);
    return;
  }
  if (state.importing || !state.sourceReady) return;
  state.processing = true;
  state.cancelled = false;
  elements["convert-button"].disabled = true;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (AudioContextClass) {
    try {
      state.audioContext ||= new AudioContextClass();
      state.audioSource ||= state.audioContext.createMediaElementSource(elements["source-video"]);
      await state.audioContext.resume();
    } catch (error) {
      state.processing = false;
      renderPresets();
      showToast(`Couldn’t prepare audio capture: ${error.message}`, true);
      return;
    }
  }
  clearResults();
  elements["progress-section"].hidden = false;
  elements["progress-title"].textContent = "Rendering in your browser";
  elements["progress-detail"].textContent = "Encoding happens in real time. Keep this tab open until it finishes.";
  elements["progress-bar"].style.width = "0%";
  elements["convert-button"].disabled = true;
  elements["cancel-button"].disabled = false;
  const completedIds = new Set();
  let failed = false;

  try {
    for (let index = 0; index < formats.length; index += 1) {
      if (state.cancelled) break;
      const format = formats[index];
      renderQueue(formats, format.id, completedIds);
      elements["progress-title"].textContent = `Making ${index + 1} of ${formats.length}`;
      const result = await recordOne(format, exportFormat, index, formats.length);
      if (state.cancelled) break;
      addResult(result);
      completedIds.add(format.id);
      renderQueue(formats, null, completedIds);
    }
  } catch (error) {
    failed = true;
    elements["progress-title"].textContent = "Couldn’t finish this export";
    elements["progress-detail"].textContent = error.message;
    showToast(error.message, true);
  } finally {
    state.processing = false;
    state.recorder = null;
    elements["convert-button"].disabled = !state.sourceFile || state.selected.size === 0;
    elements["cancel-button"].disabled = true;
    if (state.cancelled) {
      elements["progress-title"].textContent = state.outputResults.length ? "Stopped — completed files are ready" : "Export cancelled";
      elements["progress-detail"].textContent = state.outputResults.length ? "Any finished versions are available below." : "No export was kept.";
    } else if (!failed && state.outputResults.length === formats.length) {
      elements["progress-title"].textContent = "All versions are ready";
      elements["progress-detail"].textContent = `${state.outputResults.length} video${state.outputResults.length === 1 ? "" : "s"} encoded in this browser.`;
      elements["progress-bar"].style.width = "100%";
    }
    if (state.outputResults.length) elements["results-section"].scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

function cancelConversion() {
  if (!state.processing) return;
  state.cancelled = true;
  elements["progress-title"].textContent = "Stopping after the current recording…";
  if (state.recorder && state.recorder.state !== "inactive") state.recorder.stop();
  else elements["source-video"].pause();
}

function setupInput() {
  elements["video-file"].addEventListener("change", (event) => setSource(event.target.files?.[0]));
  elements["dropzone"].addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      elements["video-file"].click();
    }
  });
  for (const eventName of ["dragenter", "dragover"]) {
    elements["dropzone"].addEventListener(eventName, (event) => {
      event.preventDefault();
      elements["dropzone"].classList.add("is-dragging");
    });
  }
  for (const eventName of ["dragleave", "drop"]) {
    elements["dropzone"].addEventListener(eventName, (event) => {
      event.preventDefault();
      elements["dropzone"].classList.remove("is-dragging");
    });
  }
  elements["dropzone"].addEventListener("drop", (event) => setSource(event.dataTransfer?.files?.[0]));
  elements["url-form"].addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = elements["url-form"].querySelector("button");
    if (state.processing || state.importing) {
      updateStatus("Finish or cancel the current task before importing another video.", "error");
      return;
    }
    if (!elements["video-url"].value.trim()) {
      updateStatus("Paste a direct video link first.", "error");
      return;
    }
    state.importing = true;
    button.disabled = true;
    elements["convert-button"].disabled = true;
    try {
      await importDirectUrl(elements["video-url"].value);
      elements["video-url"].value = "";
      updateStatus("Video imported. It’s held only in this browser tab.", "success");
    } catch (error) {
      updateStatus(`${error.message}${error instanceof TypeError ? " The host may not permit browser access (CORS). Upload a local copy instead." : ""}`, "error");
    } finally {
      state.importing = false;
      button.disabled = false;
      renderPresets();
    }
  });
  elements["source-video"].addEventListener("loadedmetadata", () => {
    if (!state.sourceFile) return;
    if (!elements["source-video"].videoWidth || Number.isNaN(elements["source-video"].duration) || elements["source-video"].duration <= 0) {
      state.sourceReady = false;
      renderPresets();
      updateStatus("This video’s dimensions or duration couldn’t be read.", "error");
      return;
    }
    state.sourceReady = true;
    showVideoInfo(state.sourceFile);
    updateStatus("Video ready. Pick a destination and start your export.", "success");
    renderPresets();
  });
  elements["source-video"].addEventListener("loadeddata", updatePreview);
  elements["source-video"].addEventListener("error", () => {
    state.sourceReady = false;
    renderPresets();
    elements["video-info"].hidden = true;
    updateStatus("This browser couldn’t decode the video. Try exporting it as MP4 (H.264) or WebM, then upload again.", "error");
  });
  elements["convert-button"].addEventListener("click", convertSelected);
  elements["cancel-button"].addEventListener("click", cancelConversion);
  elements["download-all"].addEventListener("click", downloadAll);
}

async function init() {
  try {
    const response = await fetch(new URL("./formats.json", import.meta.url));
    if (!response.ok) throw new Error(`Couldn’t load the preset database (${response.status}).`);
    state.database = await response.json();
    renderPlatformFilters();
    renderPresets();
    populateOutputFormats();
    setupInput();
    if (!getSupportedMimeTypes().length) {
      updateStatus("This browser may not support video encoding. Try a recent Chrome, Edge, or Firefox browser.");
    }
  } catch (error) {
    updateStatus(error.message, "error");
    elements["convert-button"].disabled = true;
  }
}

window.addEventListener("beforeunload", () => {
  if (state.sourceObjectUrl) URL.revokeObjectURL(state.sourceObjectUrl);
});

void init();
