# FIXLY AI

**Show it. Understand it. Fix it.**

FIXLY AI is a visual troubleshooting assistant. Upload a screenshot, photo, error message, document, product image, machine warning, or device screen; ask an optional question; and get a structured explanation of what is visible, what the likely problem is, why it may be happening, and what to do next.

This is a real full-stack application: the browser sends the image to the FIXLY AI server, the server validates and resizes it, sends it to a vision-capable AI provider configured through environment variables, validates the AI response, and returns a normalized result to the frontend. No mock results, no hardcoded analysis.

---

## 1. What is included

- Premium dark, responsive single-page frontend with no framework or build step.
- Real upload flow: click, drag and drop, or paste from the clipboard.
- Client and server image validation (JPG, PNG, WebP, GIF) plus real content inspection.
- Server-side image resizing and JPEG re-encoding with `sharp` to control cost and bandwidth.
- Provider-flexible backend with OpenAI-compatible and Anthropic adapters.
- Strong visual-troubleshooting system prompt and strict structured-result validation.
- Safe, dependency-free Markdown rendering — AI output is never injected as raw HTML.
- Loading, success, error, empty-result, and reset states.
- Rate limiting, Helmet security headers, CORS allow-listing, upload limits, safe error messages.
- Privacy-minded: images are processed in memory and are not stored by the app.
- Accessible markup, keyboard support, visible focus states, and reduced-motion support.
- Complete setup and deployment documentation.

---

## 2. Project structure

```text
FIXLY-AI/
├── frontend/
│   ├── index.html          # Page structure, all app states, marketing sections
│   ├── style.css           # Full dark visual system and responsive layout
│   ├── script.js           # State machine, upload flow, API calls, safe rendering
│   ├── favicon.svg         # Brand favicon
│   └── robots.txt          # Crawler rules (keeps the API out of search results)
│
├── api/
│   └── [...path].js        # Vercel serverless entry (re-exports the Express app)
│
├── backend/
│   ├── server.js           # Express app, security middleware, local server entry
│   ├── config.js           # Environment parsing and defaults
│   ├── prompts.js          # System prompt and user prompt builder
│   ├── .env                # Your local secrets/configuration (never commit)
│   ├── .env.example        # Documented configuration template
│   ├── routes/
│   │   └── analyze.js      # POST /api/analyze, GET /api/config, GET /api/health
│   ├── services/
│   │   ├── ai.js           # Provider adapters, timeouts, provider error mapping
│   │   └── image.js        # Real image validation, resize, re-encode
│   └── utils/
│       ├── errors.js       # Operational error type + async wrapper
│       └── analysisResponse.js  # JSON parsing, normalisation, fallbacks
│
├── package.json
├── vercel.json             # Vercel static output + function configuration
├── .vercelignore           # Keeps local secrets out of Vercel uploads
├── README.md
└── .gitignore
```

---

## 3. Requirements

- **Node.js 20.9 or newer** (Node 22/24 recommended; required by `sharp` 0.35 for its security fixes)
- npm 9+
- A **vision-capable AI model** and API key from a supported provider
- Internet access from the server to the AI provider

Check your versions:

```bash
node --version
npm --version
```

---

## 4. Installation

From the project root (`FIXLY-AI/`):

```bash
npm install
```

This installs the backend dependencies. There is no frontend build step.

If `sharp` fails to install on an unusual platform, make sure you are on Node 20.9+ (64-bit) and retry `npm install`.

---

## 5. Configure `backend/.env`

Open `backend/.env`. It already contains the correct variable names. **Only you can provide the API key — no key is included in this repository.**

Minimum configuration:

```env
AI_API_KEY=your_private_key_here
AI_API_URL=https://api.openai.com/v1/chat/completions
AI_MODEL=gpt-4o-mini
AI_API_STYLE=openai
```

`backend/.env` is ignored by Git. `backend/.env.example` documents every option.

### Supported provider styles

`AI_API_STYLE=openai` works with any OpenAI-compatible chat-completions endpoint that supports image input. Examples:

| Provider | `AI_API_URL` | Example vision model |
| --- | --- | --- |
| OpenAI | `https://api.openai.com/v1/chat/completions` | `gpt-4o-mini` |
| OpenRouter | `https://openrouter.ai/api/v1/chat/completions` | a vision model available on OpenRouter |
| xAI | `https://api.x.ai/v1/chat/completions` | a vision-capable Grok model |
| Google Gemini (OpenAI compatibility) | `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` | a Gemini vision model |

`AI_API_STYLE=anthropic` uses the Anthropic Messages API:

```env
AI_API_STYLE=anthropic
AI_API_URL=https://api.anthropic.com/v1/messages
AI_MODEL=claude-3-5-sonnet-latest
```

Use a model that actually accepts images. If the model does not support vision, the provider will reject the request and FIXLY AI will show a friendly error.

### Other useful variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Server port |
| `NODE_ENV` | `development` | Enables production-safe behavior when set to `production` |
| `AI_TIMEOUT_MS` | `60000` | Server-side AI request timeout |
| `AI_MAX_TOKENS` | `1800` | Maximum AI output tokens |
| `AI_JSON_MODE` | `true` | Requests JSON mode from OpenAI-compatible providers. Set `false` if your provider rejects `response_format` |
| `MAX_UPLOAD_MB` | `10` | Maximum upload size (capped at 20) |
| `IMAGE_MAX_DIMENSION` | `1600` | Longest image edge sent to the AI |
| `IMAGE_JPEG_QUALITY` | `86` | Re-encode quality |
| `RATE_LIMIT_WINDOW_MS` | `600000` | Rate-limit window per IP (10 minutes) |
| `RATE_LIMIT_MAX` | `12` | Analyses allowed per IP per window |
| `ALLOWED_ORIGINS` | empty | Comma-separated extra browser origins, e.g. `https://fixly.example.com` |
| `TRUST_PROXY` | `false` | Set `true` only behind a trusted reverse proxy |

Restart the server after changing `.env`.

---

## 6. Start the application

Development (auto-restart on file changes):

```bash
npm run dev
```

Production-style:

```bash
npm start
```

Open:

```text
http://localhost:3000
```

The backend serves the frontend, so you do not need a separate frontend server. Do **not** open `frontend/index.html` directly with `file://` — the API calls require the server.

Startup console output tells you whether the AI provider is configured. If the key is missing, the UI still loads but shows a clear "AI provider not connected" state instead of pretending to analyze.

---

## 7. How to use

1. Open `http://localhost:3000`.
2. Upload an image by clicking the upload area, dragging a file onto it, or pasting an image with `Ctrl+V` (`⌘V` on macOS).
3. Check the preview. Use **Change image** or **Remove** if needed.
4. Optionally type a question such as “Why is this happening?” or click a suggestion chip.
5. Click **Analyze with FIXLY AI**.
6. Review the structured report: what was found, the problem, why it may happen, ordered steps, a quick fix, and any warnings.
7. Use **Analyze another image** to reset, or **Copy analysis** to copy the report as plain text.

If the image is unclear, FIXLY AI is instructed to say what information is missing instead of inventing a diagnosis.

---

## 8. API

### `POST /api/analyze`

Content type: `multipart/form-data`

| Field | Required | Description |
| --- | --- | --- |
| `image` | Yes | JPG, PNG, WebP, or GIF file |
| `question` | No | User question, maximum 700 characters |

Example:

```bash
curl -X POST http://localhost:3000/api/analyze \
  -F "image=@screenshot.png" \
  -F "question=Why is this error appearing?"
```

Success response:

```json
{
  "success": true,
  "analysis": {
    "title": "Short report title",
    "category": "technical",
    "summary": "What is visible and the key takeaway.",
    "problem": "The specific problem.",
    "why": "The most likely cause.",
    "steps": ["First action", "Second action", "Third action"],
    "quickFix": "The fastest safe thing to try.",
    "warning": "Important caution.",
    "confidence": { "level": "medium", "reason": "The screenshot shows the error but not the preceding context." },
    "needsMoreInfo": false,
    "followUp": ["Additional context that would help"],
    "format": "structured"
  },
  "meta": {
    "processingMs": 8421
  }
}
```

Error response:

```json
{
  "success": false,
  "error": {
    "code": "IMAGE_REQUIRED",
    "message": "Please choose an image to analyze."
  }
}
```

Status codes used:

| Code | Meaning |
| --- | --- |
| `400` | Missing/invalid fields, bad question, unreadable upload |
| `413` | Image or request too large |
| `415` | Unsupported image type |
| `422` | Image could not be processed |
| `429` | Per-IP rate limit reached |
| `502` | AI provider returned an unusable response |
| `503` | AI not configured, busy, or unavailable |
| `504` | AI request timed out |
| `500` | Unexpected server error |

### `GET /api/config`

Returns non-sensitive UI configuration:

```json
{
  "success": true,
  "config": {
    "configured": true,
    "maxUploadMB": 10,
    "maxQuestionLength": 700,
    "acceptedTypes": ["image/jpeg", "image/png", "image/webp", "image/gif"]
  }
}
```

### `GET /api/health`

Returns `{ "success": true, "status": "ok", "aiConfigured": true }`. Useful for deployment health checks. It never reveals keys or internal details.

---

## 9. Security notes

- **API keys stay server-side.** The browser never receives `AI_API_KEY`, provider headers, or environment variables.
- **Helmet** sets security headers and a strict Content Security Policy. Only same-origin scripts and styles are loaded; no external CDNs.
- **CORS** always allows same-origin requests. Additional origins must be explicitly listed in `ALLOWED_ORIGINS`; wildcard credentials are not used.
- **Uploads** are limited by size and count in multer, checked by declared MIME type, then decoded by `sharp` to verify the real format. Filename extensions are not trusted.
- **Payload guards** reject oversized `Content-Length` before buffering and cap JSON bodies.
- **Rate limiting** is IP-based and configurable. This protects your AI bill from anonymous abuse.
- **AI output is untrusted.** The backend parses and normalizes it; the frontend renders it with DOM text nodes. Raw AI HTML is never injected.
- **Errors are sanitized.** Stack traces and internal paths are logged server-side only in development; clients receive friendly messages.
- **No image logging.** The app does not log image bytes, prompts, or authorization headers. Uploaded images are held in memory and discarded after the request.
- **No permanent image storage.** No upload directory, database, or history is created by the current version.

For production:

- Serve over HTTPS.
- Set `NODE_ENV=production`.
- Set `TRUST_PROXY=true` when behind a trusted reverse proxy so rate limiting sees real client IPs.
- Add your exact production origin to `ALLOWED_ORIGINS`.
- Keep `backend/.env` out of source control and restrict file permissions.
- Consider a managed WAF or additional edge rate limiting if the deployment is public.
- Review the AI provider’s data-retention policy. This app does not store images, but the configured provider processes them to generate the answer.

---

## 10. Privacy

Uploaded images are used only to generate the requested analysis. The app:

- does not write images to disk,
- does not create user accounts or tracking profiles,
- does not log image contents or secrets,
- does not expose uploaded files publicly,
- sends the image only to the AI provider configured by the operator.

The frontend states this clearly. Do not upload passwords, full payment card numbers, identity documents, or other sensitive data you do not need to share. High-risk medical, legal, financial, and emergency topics are treated cautiously and should be handled by qualified professionals.

---

## 11. Cost control

- Images are downscaled to at most `IMAGE_MAX_DIMENSION` and re-encoded before upload to the AI provider.
- Upload size is capped, question length is capped, and output tokens are capped.
- AI calls have a server timeout and a per-IP rate limit.
- The Analyze button is disabled during a request, preventing duplicate submissions.
- Images are not re-sent unless the user starts a new analysis.

---

## 12. Deployment

### Vercel

The project is configured for Vercel without changing the local workflow:

- `api/[...path].js` exports the existing Express app as one Vercel Function. All `/api/*` routes continue to use the same validation, image pipeline, OpenRouter call, rate limiting, and error handling.
- `vercel.json` serves `frontend/` as the static site and keeps the API function separate. No build command is required.
- `backend/.env` is excluded from Vercel uploads by `.vercelignore`; provide the values in the Vercel dashboard instead.
- The frontend already uses relative `/api/...` URLs, so it works on the Vercel domain and on custom domains without a base-URL change.

Vercel project settings:

| Setting | Value |
| --- | --- |
| Framework Preset | `Other` (also set in `vercel.json`) |
| Root Directory | repository root |
| Build Command | empty / disabled |
| Output Directory | `frontend` |
| Node.js Version | 20.9+ (22 or 24 recommended) |
| Install Command | default (`npm install` / `npm ci`) |

Add these environment variables in **Project Settings → Environment Variables** for Production and Preview:

```env
NODE_ENV=production
AI_API_KEY=your_private_openrouter_key
AI_API_URL=https://openrouter.ai/api/v1/chat/completions
AI_MODEL=openai/gpt-4o-mini
AI_API_STYLE=openai
```

`AI_API_KEY` is read only inside the serverless function. Never add it to frontend files or any `NEXT_PUBLIC_`/browser-exposed variable.

Vercel Functions accept request bodies up to **4.5 MB**. When `VERCEL` is present, `backend/config.js` automatically caps `MAX_UPLOAD_MB` at **4 MB** so multipart overhead stays safely under the platform limit; `/api/config` reports the effective value to the frontend. Local runs keep the normal limit. `TRUST_PROXY` defaults to `true` on Vercel so rate limiting sees the real client IP through the platform proxy.

Deployment limitations to be aware of:

- The in-memory rate limiter is per function instance, so it is approximate across serverless instances. Use a managed rate-limit store if you need a strict global limit.
- Vercel does not keep local files between requests. FIXLY AI already processes images in memory and writes nothing to disk, so this is compatible.
- Vercel requires Node.js 20.9+ for the installed `sharp` version.

### Other Node hosts

FIXLY AI also runs on Render, Railway, Fly.io, a VPS, or inside a container.

General steps:

1. Install dependencies with `npm ci` (or `npm install` if no lockfile is committed).
2. Provide environment variables through your host’s secret manager. Do not upload `.env`.
3. Start with `npm start`.
4. Expose the port from `PORT` (many hosts inject their own).
5. Add a health check on `/api/health`.
6. Terminate TLS at the proxy/host and set `TRUST_PROXY=true` if appropriate.
7. Set `NODE_ENV=production` and your public origin in `ALLOWED_ORIGINS`.

The repo does not include a Dockerfile or CI pipeline, keeping the first version simple. Add them for your chosen platform if needed.

---

## 13. Architecture and extensibility

Request flow:

```text
Browser
  └─ POST /api/analyze (multipart)
       ├─ size / rate / MIME checks
       ├─ sharp: verify, auto-orient, resize, re-encode
       ├─ AI adapter (OpenAI-compatible or Anthropic)
       ├─ response parsing + schema normalisation
       └─ JSON result → safe DOM rendering
```

To add a provider:

1. Add an adapter in `backend/services/ai.js` that accepts `{ imageBuffer, mimeType, question, signal }` and returns text.
2. Add its default URL/model to `backend/config.js`.
3. Select it with `AI_API_STYLE`.

The frontend only knows `POST /api/analyze`, so it does not change.

### Planned but intentionally not implemented

These are clearly marked as future work and are **not** fake features:

- User accounts, saved history, and credits
- Subscription/Stripe billing and usage tiers
- Premium models and longer analyses
- **DO IT FOR ME** — future opt-in, tightly scoped actions with explicit user approval. No shell execution, unrestricted file access, or browser control is implemented in this version.

---

## 14. Troubleshooting

**“FIXLY AI is not connected to an AI provider yet.”**
Add `AI_API_KEY` to `backend/.env` and restart the server. Confirm `AI_API_URL` and `AI_MODEL`.

**The provider rejects the request**
Check that the model supports image input, that the URL is correct for your provider, and that your account has access. If the provider rejects JSON mode, set `AI_JSON_MODE=false`.

**`sharp` installation errors**
Use Node 20.9+ (22 or 24 recommended) on a 64-bit platform and reinstall dependencies.

**Rate limited**
Wait for the configured window (`RATE_LIMIT_WINDOW_MS`) or adjust `RATE_LIMIT_MAX` for your environment.

**Port already in use**
Change `PORT` in `backend/.env`, then open the new URL.

**Images fail with 415**
Only real JPG, PNG, WebP, and GIF files are accepted. Renaming another format to `.png` will still be rejected because the server inspects the content.

---

## 15. Scripts

```bash
npm install     # install dependencies
npm start       # run the production-style server
npm run dev     # run with Node's built-in watch mode
```

---

## 16. Disclaimer

FIXLY AI is an AI-assisted visual explanation tool. It can be wrong or incomplete, and it does not replace a qualified professional. Verify important details. For medical, legal, financial, or safety-critical situations, contact an appropriate professional or local emergency service.
