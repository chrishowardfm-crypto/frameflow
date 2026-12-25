# Frameflow

**One video. Every format.** Frameflow is a free, static social-video resizer. The site has no server: local files are decoded and encoded in the visitor's browser, and are not uploaded to Frameflow.

## Run locally

Serve this directory over HTTP (ES modules and the preset JSON are fetched by the browser):

```sh
python3 -m http.server 8000
```

Open <http://localhost:8000>. No package install, build step, API key, or environment variable is required. Run the tests with Node.js 22 or newer:

```sh
node --test
```

## Deploy to GitHub Pages

The `Deploy Frameflow to GitHub Pages` workflow publishes the static site after a push to `main`, and runs the tests before deploying. In the repository settings, set **Pages → Build and deployment → Source** to **GitHub Actions**. The first successful workflow run publishes the site at `https://<owner>.github.io/<repository>/`.

The site uses relative asset paths and works from a project subpath. No secrets or environment variables are needed. HTTPS is provided by GitHub Pages.

## What works

- Drag/drop and file-picker import, with a 250 MB maximum.
- Browser-side direct-file URL import when the source host allows CORS. URL fetches are bounded to 250 MB and reject non-HTTP(S), credentialed, and obvious local/private-network addresses. Social post URLs, DRM, authenticated links, and CORS-blocked files are not extracted.
- A centralized, editable `formats.json` preset catalog for YouTube, Instagram, TikTok, Snapchat, and Facebook. Organic and paid placements are separate, and uncertain YouTube Community video availability is shown as unavailable rather than guessed.
- Multi-preset exports (up to 8 per batch), individual downloads, and a ZIP download.
- Aspect-ratio-preserving centered crops; output is constrained to the source crop's pixel dimensions to avoid upscaling. The selected crop is previewed before encoding.
- The browser's supported `MediaRecorder` formats only (commonly WebM/VP8 or VP9; MP4/H.264 appears only when the browser reports support). Encoded video is real; there are no placeholder downloads.
- Audio capture through Web Audio where available. Output is encoded at real-time playback speed; keep the tab open during conversion.

## Important limitations

This GitHub Pages build is intentionally serverless and does **not** bundle FFmpeg, FFprobe, a server-side job queue, a malware scanner, hardware encoding, or AI/computer-vision subject tracking. It cannot inspect source codec, exact FPS, metadata, or audio layout through a uniform cross-browser probing API. Rotation handling follows the browser's video decoder. Framing is an automatic centered crop, not face-aware tracking: review the preview for edge subjects, captions, and graphics before exporting. A different crop cannot preserve all source content in every aspect ratio.

Browser support determines input decoders, audio capture, output container/codec, memory use, and speed. Exports are rendered in real time, so a one-minute source takes at least about a minute per selected format. The app does not promise native-quality detail from low-resolution sources. Close/reload the tab to release its in-memory source and exports.

Direct URL import is a browser fetch, not a server-side downloader. Cross-origin hosts must permit CORS. It is not a way to import YouTube, Instagram, TikTok, Snapchat, or Facebook post pages.

## Preset data and references

Preset dimensions are **recommendations**, not platform acceptance guarantees. Platform specifications vary by paid/organic placement, account, app version, and region. Maximum file sizes and durations are left unset when they are not safely universal. Every preset links to the platform's help or business documentation; `lastVerified` is `null` until a person checks the current linked source. Live external documentation and competitor pages could not be fetched in the build environment, so this release does not claim that those sources were freshly verified or that a competitive review was completed. Verify the linked requirements before publishing or changing recommendations.

Update the `formats` list in `formats.json` to add or revise a preset. Keep advertising placements marked `kind: "ad"`, and use `enabled: false` when a platform feature or export requirement is not confirmed. The test suite checks required fields, ratios, platform coverage, crop geometry, URL guards, and ZIP output.

## Privacy

There is no sign-in, analytics, upload API, database, or server-side retention. The selected file and generated outputs remain in browser-managed memory/object URLs until released or the tab closes. A URL import makes a direct request from the browser to the supplied host. GitHub Pages serves the static application and cannot process uploaded video itself.

## Terms

Frameflow is provided as-is, without a guarantee that an export meets a platform's current acceptance rules or is suitable for a particular use. You are responsible for rights to the media you process and for checking the output before publishing. Use direct URL import only for video you are authorized to access; the app does not bypass platform restrictions, authentication, or DRM. The static site does not provide customer support or retain copies of your files. For questions or bug reports, open a GitHub issue.
