# FlowSee Workspace — Website + Admin, CMS, SEO & AI

The FlowSee Workspace website (فلوسی) plus a complete administration system: secure login and roles, CMS for the public landing page and blog, independent SEO settings and technical audit, a live AI SEO assistant, reservation management, media library, settings, Google Search Console / Analytics integrations and audit logs.

The public landing page design is preserved. It now reads its content and SEO settings from the database while keeping the original HTML as a static fallback.

## Stack

- **Runtime:** Node.js 20+ (tested on Node 24), Express 4
- **Database:** libSQL — local SQLite file in development, remote [Turso](https://turso.tech) in production
- **Frontend:** existing static HTML/CSS/JS landing page, server-rendered SEO tags and dynamic public pages; a zero-build vanilla ES-module admin SPA at `/admin`
- **Auth:** scrypt password hashing, database sessions, HttpOnly SameSite cookies, CSRF tokens, login rate limiting, admin/editor roles
- **AI:** server-side proxy for NVIDIA NIM, Anthropic, OpenAI, OpenRouter and Gemini with streaming responses, retries, encrypted key storage and usage logs
- **Uploads:** images stored as BLOBs in the database (survive container restarts when the database is remote), MIME + magic-byte validation, 8 MB limit

No frontend build step is required. Dependencies are limited to `express`, `cookie-parser`, `multer`, `@libsql/client`, `dotenv`, `sanitize-html`.

## Quick start (local)

```bash
npm install
npm start
```

- Website: `http://localhost:8080/`
- Admin: `http://localhost:8080/admin`

On a fresh database, the admin page shows a **first-run setup** screen. The first account created becomes the **Admin (مدیر کل)**. No default password is shipped.

For local development, the database is stored in `data/flowsee.db` (gitignored). The server creates the schema, seeds the existing landing-page content and defaults automatically on boot.

Copy `.env.example` to `.env` to customise settings. The default AI provider is **NVIDIA NIM** with model `qwen/qwen4-35b-a3b`, configured through `NVIDIA_API_KEY` (or saved encrypted from **Admin → Settings → AI**). On this Mac the key is stored in `.env` (gitignored) and encrypted in the local database.

In FreeMilk, press **Run** — `.freemilk/launch.json` runs `npm run start` on port `8080`.

## Environment variables

| Variable | Purpose |
|---|---|
| `PORT` | Server port (default `8080`) |
| `SITE_URL` | Public origin used for canonical URLs, sitemap and OAuth redirect URI. If omitted, derived from the request. |
| `DATA_DIR` | Local database directory (default `./data`) |
| `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` | Remote libSQL database. Required for durable production storage. |
| `APP_SECRET` | Optional encryption key for API keys/OAuth tokens. If empty, a random secret is generated and stored in the database. |
| `AI_PROVIDER` / `AI_MODEL` | Optional override of the provider/model saved in admin settings. `.env.example` defaults to `nvidia` / `qwen/qwen4-35b-a3b`. |
| `NVIDIA_API_KEY` / `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `OPENROUTER_API_KEY` / `GEMINI_API_KEY` | Provider keys. They can instead be saved (encrypted) from **Admin → Settings → AI**. |
| `NVIDIA_BASE_URL` / `ANTHROPIC_BASE_URL` / `OPENAI_BASE_URL` / `OPENAI_API_BASE` / `OPENROUTER_BASE_URL` / `GEMINI_BASE_URL` | Optional provider-compatible endpoints (NVIDIA defaults to `https://integrate.api.nvidia.com/v1`). |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional Google OAuth credentials. They can instead be saved from **Admin → Integrations**. |

**Production note:** the container filesystem is ephemeral. Without `TURSO_DATABASE_URL`, the SQLite file (and all content, users, uploads and logs) resets when the container restarts. Use Turso for production persistence.

## Admin modules

- **Dashboard** — real counts of published pages/articles, SEO coverage, recent content changes, recent reservations, AI recommendations, notifications, AI usage, and live Search Console / GA4 performance only when connected.
- **Pages** — edit the homepage sections (hero, about & principles, workspace tiles & facilities, gallery, membership plans & steps, homepage SEO) and create/edit/delete custom pages (`/p/:slug`). Draft, publish, schedule, preview before publishing, featured image, slug, SEO fields and media picker.
- **Blog** — posts with category, tags, related articles, featured image, rich text editor, draft/publish/schedule, preview, author and independent SEO. Categories and tags are managed from buttons on the blog list.
- **SEO** — per-page and per-article SEO settings, editable slug, canonical, Open Graph, robots, JSON-LD, live Google-style preview, real checklist, site-wide audit, 301/302 redirects, sitemap and robots.txt links.
- **AI SEO Assistant** — live provider-backed tools:
  - SEO analysis of any page/article with problem, reason, suggestion, priority and implementation steps (recommendations are saved for review)
  - Meta generator (multiple titles/descriptions/OG/ALT/slugs) with edit + explicit approval
  - Keyword research (AI estimates clearly labelled; no invented search volume or difficulty numbers)
  - Blog writer: outline → editable outline → full article → editable draft; never auto-published
  - Content optimization with preview and explicit approval before applying
  - Site-wide audit (deterministic checks + optional AI prioritisation)
  - Recommendation review queue (approve/dismiss)
- **Reservations** — real FlowSee booking types (hourly desk, day pass, meeting room, monthly membership, private office/studio), customer details, status workflow, internal notes, filters, CSV export and admin-only delete. The public CTA still uses Azno as before; `POST /api/public/reservations` is available for a future public form, and staff can log phone/Instagram requests in the admin.
- **Media** — database-backed image library with upload, ALT/title editing, delete protection for referenced images and copy URL.
- **Users (admin only)** — create/edit/deactivate/delete admin and editor accounts, reset passwords. Guards keep at least one active admin and prevent self-lockout.
- **Settings (admin only)** — site/brand/contact info, SEO defaults, AI provider/model/key/test/usage/logs.
- **Google Integrations (admin only)** — OAuth setup panel with copyable redirect URI; connect/disconnect Search Console and GA4; choose property; display real performance data or clear disconnected states.
- **Activity log (admin only)** — audit trail of sensitive actions.

## Public site integration

- `GET /` is served by the server. SEO tags, canonical URL, robots meta and JSON-LD are rendered from the database; the existing page design is unchanged.
- A CMS bootstrap payload is embedded server-side and `public-cms.js` hydrates hero, about/principles, workspace cards/facilities, gallery, membership steps, footer/contact and site links from the database. `script.js` now reads membership plan data from the injected CMS payload.
- The static `index.html` still contains the original fallback content if the server/database is unavailable.
- Custom pages: `/p/:slug`. Blog: `/blog`, `/blog/:slug`, `/blog/category/:slug`, `/blog/tag/:slug`.
- `/sitemap.xml` and `/robots.txt` are generated dynamically. Active redirects from the database are applied before routes.
- Scheduled pages/posts are automatically promoted when due on public/admin requests.

## Database

Migrations run automatically at boot and are tracked in `schema_migrations`. Tables: `users`, `sessions`, `login_attempts`, `settings`, `media`, `categories`, `tags`, `pages`, `post_tags`, `post_related`, `seo_meta`, `redirects`, `reservations`, `ai_logs`, `ai_recommendations`, `google_connections`, `oauth_states`, `audit_logs`.

- Homepage content is stored as structured JSON in the `pages` row where `template = 'home'`.
- Custom pages and posts store sanitized HTML in `content_json`.
- SEO metadata lives in `seo_meta`, keyed by `(entity_type, entity_id)`.
- `seo_meta` with `entity_type = 'special'`, `entity_id = 0` stores the blog-index SEO settings.
- Uploaded images are stored as BLOBs in `media` and served at `/media/:id` with long-lived cache headers.

## SEO audit — what is checked

The audit only reports measurable checks and clearly labels content-quality checks versus technical checks:

- Missing SEO title / meta description
- Title and description length advisories
- Duplicate titles / descriptions across published content
- Missing H1 (page/article title)
- Heading hierarchy jumps in content HTML
- Missing ALT on content images, featured image and homepage images
- Broken internal links (resolved against published pages/posts/home anchors/static paths)
- Missing canonical URL / canonical pointing elsewhere
- `noindex` on published content
- Invalid custom structured data
- Short content and missing H2 sections for articles

The “coverage” percentage is simply passed checks ÷ executed checks. It is **not** a Google ranking estimate or an arbitrary content score. Empty states are shown when Google integrations are not connected.

## Google Search Console & GA4 setup

1. In Google Cloud Console create an OAuth client of type **Web application** and enable **Google Search Console API**, **Google Analytics Data API** and **Analytics Admin API**.
2. Add the Redirect URI shown on **Admin → Integrations** (`<SITE_URL>/api/admin/integrations/google/callback`) to Authorized redirect URIs. For a testing OAuth consent screen, add your Google account under Test users.
3. Save Client ID/Secret in the admin (encrypted at rest) or set `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`.
4. Click Connect for Search Console / GA4, approve read-only access, then select the site/property.

Access tokens and refresh tokens are encrypted with AES-256-GCM. If credentials are missing, the UI shows setup instructions and no metrics are fabricated. Live OAuth completion was not exercised in this environment because no Google account credentials were supplied; the OAuth URL generation, token exchange, refresh and API request code paths are implemented server-side.

## AI providers

- Supported: **NVIDIA NIM (default `qwen/qwen4-35b-a3b`)**, Anthropic (default `claude-haiku-5-5`), OpenAI (default `gpt-4o-mini`), OpenRouter (`openai/gpt-4o-mini`), Gemini (`gemini-2.0-flash`).
- NVIDIA NIM uses `https://integrate.api.nvidia.com/v1` and sends `chat_template_kwargs.enable_thinking = false` so reasoning models return final content quickly and with enough token headroom.
- Requests run only on the server. The browser never receives the API key; admin GET responses expose only `hasApiKey` and `keySource`.
- Long generations use provider streaming (Anthropic/OpenAI-compatible) to avoid proxy idle timeouts, with one retry on transient failures and robust JSON control-character repair.
- AI-generated content and metadata are proposals requiring explicit approval. Blog drafts are saved with `status = 'draft'`; publishing is a separate action.
- Live AI metadata, keyword research and blog outline generation were exercised locally against NVIDIA NIM (`qwen/qwen4-35b-a3b`); AI analysis, article generation (saved as draft), optimization apply and audit summary were exercised earlier against an Anthropic-compatible endpoint during development. Provider availability/quotas depend on your API key.

## Security notes

- Passwords hashed with scrypt (random salt per user); password policy: at least 8 characters including a letter and a digit.
- Session tokens are random 256-bit values stored hashed; cookie is HttpOnly, SameSite=Lax, Secure on HTTPS.
- Login attempts are rate-limited in the database (8 failures per 15 minutes per email/IP).
- CSRF token required on all admin mutations and logout.
- Role checks enforced server-side for admin-only sections.
- Helmet-style headers set manually: CSP, nosniff, referrer policy, frame options, permissions policy. Admin and API routes are `noindex`.
- Rich HTML sanitized with `sanitize-html`; image uploads verified by MIME and magic bytes; slugs/paths validated; SQL uses parameterized queries.
- API keys, OAuth client secrets and Google tokens are encrypted at rest. `system.secret` / settings are never exposed through public APIs.

## Backups & operations

- **Production:** use Turso's managed backups / point-in-time recovery for the database (content, settings, users, logs and media are all in the database). Schedule provider backups according to your recovery needs.
- **Local:** stop writes or copy `data/flowsee.db` (plus `-wal`/`-shm` files if present) to a safe backup folder; `npm run db:migrate` applies schema migrations without deleting data.
- **Secrets:** keep `.env` out of git; production keys are provided as environment variables. Rotating `APP_SECRET` makes previously stored encrypted API keys/OAuth tokens unreadable; re-enter them after rotation.

## Deployment

- `Dockerfile` uses `node:22-slim`, installs production dependencies, listens on `0.0.0.0:${PORT:-8080}`.
- In FreeMilk, **Publish** from Project Details builds the Dockerfile and runs the server. Set `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, your AI key and Google OAuth keys in the app's API keys / environment settings before publishing.
- First visit to `/admin` on a fresh production database creates the initial admin.

## Verified business content

Business details were sourced from FlowSee's public Azno listing and linked Instagram (`@flowsee.ir`) on 2026-12-26:

- Address: قزوین، خیابان فلسطین، بین چهارراه عمران و بنیاد، بالای رستوران ارمانی، طبقه دوم، واحد ۷
- Hours: every day, 08:00–22:00
- Spaces: shared desks, 4-person meeting room, private office/studio
- Prices: shared desk 40,000/hour (30,000/hour for 8 hours; 300,000/day); meeting room 250,000/hour (200,000/hour for 5 hours)
- Monthly membership and private-office pricing were not listed, so the site says «استعلام درباره شرایط عضویت».
- No public phone number was available; only Instagram and Azno booking links are shown.

## Project structure

- `index.html`, `styles.css`, `script.js`, `public-cms.js`, `pages.css` — public website
- `admin/` — admin SPA (`index.html`, `admin.css`, `js/…`)
- `server/` — Express server, database layer, security, SEO, AI, Google, routes
- `images/`, `fonts/`, `assets/` — real FlowSee photography, self-hosted IRANSans + Manrope, logo source
- `Dockerfile`, `.dockerignore`, `.freemilk/launch.json`, `.env.example`
# test deploy
