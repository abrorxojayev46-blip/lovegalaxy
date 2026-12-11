# LoveGalaxy — Platform Workflow & Security Specification

Status: **approved 2026-12-11** (with the three decisions in §9). Being built step by step (§8).

This is a **core product requirement**: LoveGalaxy is a creation-and-sharing platform.
The recipient experience itself (scene order, hard rules) is defined in
[`experience-spec.md`](./experience-spec.md) and is unchanged by this document.

---

## 1. Two roles, two separate surfaces

| | Creator | Recipient |
|---|---|---|
| Enters via | `lovegalaxy.app/{locale}/create` | the **public link** `lovegalaxy.app/{locale}/s/{slug}` |
| Can | upload photo, write letter, preview, publish, edit, delete | watch the experience: open the envelope, read, tap Continue, touch the stars |
| Holds | the **private edit link** (secret) | only the public link |
| Code shipped to the browser | studio + player | **player only** — no studio code, no editing API calls |

The public page and the studio are **separate route trees with separate bundles**. The public page
never imports a studio component, so editing controls cannot appear there, not even hidden.

## 2. Creator flow

```
Open LoveGalaxy ─► Create
   1. Upload photo        (validated on device: JPG/PNG/WebP, ≤ 10 MB, ≥ 300 px; resized to ≤ 1600 px)
   2. Recipient's name
   3. Write the love letter  (title, letter, signature name, optional final message,
                              optional auto-continue 10–120 s)
   4. Preview             (plays the exact recipient sequence, locally — nothing uploaded yet)
   5. Publish             (Turnstile human check → save → photo upload → verify)
   6. Done screen:
        ▸ Share link   lovegalaxy.app/uz/s/7fQk2mXp9aRt      [Copy] [Share…]
        ▸ Private edit link (keep secret)                     [Copy] [Save]
          "Anyone with this link can change or delete your LoveGalaxy.
           It is shown once and cannot be recovered."
```

- Until Publish, the draft lives **only on the creator's device** (IndexedDB): photo, text, settings.
  Closing the tab and coming back restores it. Nothing is sent to the server before Publish.
- Preview uses the same `ExperiencePlayer` and engine as the public page, fed from the local draft.
- The creator may come back any time with the **private edit link** to change text, replace the photo,
  or delete the experience. The public link never changes when content is edited.

## 3. Recipient flow (read-only)

Opening `/{locale}/s/{slug}` shows **only** the finished experience:

Galaxy → Star Envelope → Envelope Opening → Letter Unfolding → Love Letter → Dissolve into Stars →
Particle Portrait → Final Scene.

The recipient can only: tap the envelope, scroll/read the letter, tap Continue, touch the stars,
"Read the letter again", "Watch the stars again", and switch language of the UI chrome.

The public page contains **none** of: upload controls, letter editing, settings/customisation panels,
Publish, dashboard, quality/lab controls, or any creation option. A small, unobtrusive
"Make your own LoveGalaxy" link in the final scene is the only route into creation, and it opens a
**new, empty** studio — never the creator's content.

Unknown, unpublished or deleted slug → a gentle "This LoveGalaxy isn't available" page (404).

## 4. Links and secrets

| Item | Format | Where it lives |
|---|---|---|
| **Public slug** | 12 random base58 chars (~70 bits) — unguessable, not sequential | URL path; database (unique) |
| **Edit token** | 32 random bytes, base64url (256 bits) | shown to the creator **once**; DB stores only `HMAC-SHA256(token, EDIT_TOKEN_PEPPER)` |
| Private edit link | `/{locale}/s/{slug}/edit#k={token}` | creator's device only |

Why the token sits after `#`: the fragment is **never sent to the server**, so it never appears in
server/CDN logs, analytics, or `Referer` headers. The edit page reads it in the browser and sends it
only in an `Authorization: Bearer` header to the edit APIs, over HTTPS. The page then removes it from
the address bar (`history.replaceState`) and the edit page sets `Referrer-Policy: no-referrer`.

The token is never: in the public page's HTML/JS/JSON, in the database in clear, in logs, in URLs sent
to the server, or derivable from the slug. Token comparison is constant-time.

## 5. Architecture

```
Browser (studio / edit)                 Next.js server (Vercel)                 Supabase
───────────────────────                 ───────────────────────                 ────────
draft in IndexedDB
Publish ──POST /api/experiences──────►  verify Turnstile, rate-limit (ip hash)
          {fields}                       validate (Zod, limits)
                                         create row status=pending ───────────► experiences (RLS: no anon access)
                                         create signed UPLOAD url ────────────► storage: photos (private bucket)
        ◄── {slug, editToken, uploadUrl}
upload photo ──PUT uploadUrl─────────────────────────────────────────────────► photos/{id}/original
        ──POST /api/experiences/{slug}/complete (Bearer token)──►
                                         download + verify: magic bytes, size,
                                         dimensions; re-encode WebP ≤1600 px,
                                         strip EXIF/GPS ─────────────────────► photos/{id}/v1.webp
                                         status=published
        ◄── {publicUrl}

Recipient ──GET /{locale}/s/{slug}──►   server component reads PUBLIC columns of a
                                         published row (service role, server-only)
                                         + signed READ url for the photo (1 h)
        ◄── HTML (player only) + experience JSON (public fields) + photo url
```

### Database — `experiences`
`id uuid pk` · `slug text unique` · `status pending|published` · `locale` · `sender_name` ·
`recipient_name` · `title` · `body` (≤ 5 000) · `final_message` (≤ 280) · `auto_continue` ·
`auto_continue_seconds` (10–120) · `color_mode` · `envelope_style` · `music_track` (nullable, approved list) ·
`photo_path` · `photo_width` · `photo_height` · `photo_version` · **`edit_token_hash`** · `ip_hash` ·
`created_at` · `updated_at` · `published_at`.

- **Row Level Security ON with no policies for `anon`/`authenticated`** → the public Supabase key can
  read or write nothing. Every access goes through Next.js server code using the service-role key.
- `SUPABASE_SERVICE_ROLE_KEY`, `EDIT_TOKEN_PEPPER`, `IP_HASH_SALT`, `TURNSTILE_SECRET_KEY`, `CRON_SECRET`
  live only in server-only modules (`import "server-only"`); a build check fails if any is referenced
  from client code or prefixed `NEXT_PUBLIC_`.
- The public loader selects an explicit **allow-list** of columns (a `PublicExperience` type); it can
  never return `edit_token_hash`, `ip_hash` or `photo_path`.

### Storage — `photos` bucket
Private bucket (no public URLs, no listing). `file_size_limit` = `MAX_UPLOAD_BYTES` (10 MB, same
constant as the client). Upload URLs are single-use and short-lived (10 min). Read URLs are signed per
page view and expire after 1 hour. The stored photo is re-encoded (EXIF/GPS removed).

### APIs

| Endpoint | Who | Auth | Purpose |
|---|---|---|---|
| `POST /api/experiences` | creator | Turnstile + rate limit | create pending experience, return slug, edit token (once), upload URL |
| `POST /api/experiences/{slug}/complete` | creator | edit token | verify + re-encode photo, publish |
| `GET /api/experiences/{slug}/private` | creator | edit token | load full content into the edit studio |
| `PATCH /api/experiences/{slug}` | creator | edit token | update text/settings; optional new photo upload URL |
| `DELETE /api/experiences/{slug}` | creator | edit token | delete row + all photo files immediately |
| `GET /api/cron/cleanup` | Vercel Cron | `CRON_SECRET` | remove `pending` rows + uploads older than 24 h |

There is **no public API**. Recipients receive data only through the server-rendered page.
A missing/wrong token returns the same `404` as a non-existent slug (no way to probe which slugs exist).
Edit APIs are rate-limited per IP hash and per slug; `Cache-Control: no-store` on all private responses.

## 6. Privacy rules

1. The photo and letter are shown **only** inside the published experience at its public link.
2. Pages are `noindex, nofollow`; `robots.txt` disallows `/s/`. Not listed, searchable or browsable anywhere.
3. Link previews (WhatsApp, Telegram, iMessage) show a **generic** LoveGalaxy card — never the photo
   and never the letter (per experience hard rule 2).
4. The portrait is never drawn before the reader leaves the letter (unchanged hard rule).
5. EXIF/GPS metadata is stripped from stored photos.
6. IP addresses are never stored — only a salted hash, for rate limiting, kept 30 days.
7. Retention: an experience stays until its creator deletes it; deletion removes the row and every
   photo file at once. Abandoned unpublished uploads are removed after 24 h.
8. Security headers: CSP (no inline-eval, `img-src 'self' blob: data: <supabase storage>`),
   `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS.

## 7. Tests that will prove it (with the build)

- Public page HTML/JS contains no studio component, no upload input, no settings, no Publish button
  (DOM assertions + bundle scan for studio module names) — EN and UZ, phone sizes.
- Public page and its data never contain the edit token, `edit_token_hash`, `ip_hash` or storage path
  (response scan with a known test token).
- Every edit API: no token → 404; wrong token → 404; other slug's token → 404; right token → works.
- Supabase anon key cannot select/insert/update/delete `experiences` or read `photos` (RLS test).
- Full creator flow: upload → name → letter → preview → publish → open public link in a fresh
  browser context → exact scene order → read-only.
- Edit via private link changes content; public link unchanged; delete → public link 404, photo gone.
- Upload rules: > 10 MB, wrong type, spoofed extension, tiny image → rejected at client and server.
- Cleanup removes pending rows/uploads older than 24 h only.

## 8. Build order after approval

1. **Supabase schema + storage + RLS** (migration, bucket limit from `MAX_UPLOAD_BYTES`, RLS tests).
2. **Server APIs** (create / complete / private / patch / delete / cleanup) + token & security tests.
3. **Public experience page** `/{locale}/s/{slug}` (player only) + read-only tests.
4. **Creator studio** (upload → name → letter → preview → publish → done screen) + local drafts.
5. **Edit page** (private link) — reuse the studio in edit mode, delete with confirmation.
6. End-to-end tests, phone testing, report.

Each step is shown to you before the next starts.

## 9. Decisions (approved 2026-12-11)

1. **Lost private edit link** — unrecoverable (no accounts, nothing personal stored). Possible later:
   optional email to receive the edit link.
2. **Link preview card** — generic "Someone sent you a LoveGalaxy ✦" with no names and no photo.
3. **Edit after sharing** — allowed; the recipient always sees the latest version.
