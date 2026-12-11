# Phase 3 · Steps 1–2 — audit & test report (2026-12-11)

See the chat summary for the full narrative. Key numbers:

## Automated tests
- TypeScript strict (+ noUncheckedIndexedAccess): 0 errors · ESLint: 0 problems · npm audit (prod): 0 vulnerabilities
- Unit (Vitest): 34/34 — Poisson blue-noise properties, sampler, background control, quality tiers, frame monitor, upload limit, file sniffing, settings schema, translation parity + Uzbek characters
- Browser (Playwright, headless Chrome, software WebGL): 12/12 across iPhone 14 (390×844 @3x), Pixel 7 (412×915 @2.6x), small Android (360×740 @2x), desktop 1280×800

## Measured (30 000 stars, medium tier)
| Check | iPhone | Pixel 7 | Small Android | Desktop |
|---|---|---|---|---|
| Face correlation, formed | 0.85 | 0.86 | 0.84 | 0.84 |
| Face correlation, after disperse → reform | 0.85 | 0.86 | 0.84 | 0.84 |
| Whole-frame correlation, galaxy state | 0.11 | 0.11 | 0.11 | 0.09 |
| Brightness under finger: before / during / after | 81 / 35 / 80 | 82 / 34 / 82 | 77 / 32 / 76 | 53 / 16 / 55 |
| Pixels changing over 0.35 s (twinkle) | 19 % | 19 % | 20 % | 12 % |

Sampling time (Node, 2 CPU cores): 14k ≈ 0.3 s · 30k ≈ 0.3 s · 60k ≈ 0.5 s · 100k ≈ 0.8 s.
Adaptive quality: started at "high" on a software GPU → dropped to "medium" automatically.
Canvas 2D fallback: face correlation 0.67.

## Not verified (needs real devices)
Real frame rates on iPhone / Android GPUs, iOS Safari WebGL context loss, thermal throttling, real touch feel.


## Update — engine demonstration round (same day)
- New: real JPEG upload through the lab's file input, tested on all 4 screen sizes (Playwright 16/16).
  Uploaded photo vs portrait: face 0.93, whole photo 0.82.
- Fixed: skin-tone fidelity (gentle shadow lift, hue-preserving scaling — no more orange shift on darker skin).
- Fixed: FPS counter now shows "–" when no real frames are measured (manual-clock tests), never a fake 60.
- Browser-worker sampling at iPhone size: 14k 0.31 s · 30k 0.44 s · 60k 1.0 s. JS heap 10–14 MB.
- Software-rendered fps on this 2-core server (worst case, no GPU): 14 / 11 / 6 fps for low / medium / high.
- MediaPipe: not added (no demonstrated benefit for typical portraits; adds ~2 MB+).

## Update — phone-test fixes and visual direction (same day)
- Bug (physical Android phone, Claude app viewer): "Portretni yaratishda xatolik yuz berdi", 0 stars.
  Cause: demo photo loaded with fetch(data:…), blocked by the viewer's Content-Security-Policy (connect-src).
  Fix: photos load through <img> (img-src allows data:/blob:). Stale error messages clear when a new photo loads.
  Regression test: tests/e2e/preview-csp.spec.ts serves the real preview with an equivalent policy on 3 phone sizes
  (also asserts the policy blocks fetch, so the test cannot pass vacuously). Before the fix it reproduced "Error · 0 stars".
- Visuals: pastel galaxy (lavender, purple, pink, light blue, cyan) with painted nebula layers, dust lanes and sky haze;
  galaxy→portrait colour morph and 1.12× push-in; default "Pastel galaxy" grading; accent stars; highlight knee.
- Interface: compact header, status pill (tap for details), dismissible messages above a frosted dock, refined sheet.
- Results: unit 34/34; browser 28/28 (4 screen sizes). Face match: demo 0.85–0.87, uploaded JPEG 0.93.

## Update — portrait sharpness, brightness and colour (same day, after phone test)
Same two photos, iPhone-size screen, before vs after (Medium tier):
- Stars 30k → 60k (Low 20k→30k, High 60k→100k); stars smaller with a small/medium mix.
- Washed-out white areas: 2.1 % → 0.3 % (demo), 3.8 % → 1.5 % (upload); High 7.4 % → 1.1 %.
- Colourfulness: 23.3 → 26.4 (demo), 16.7 → 23.5 (upload).
- Face match (coarse): 0.917 → 0.935, 0.956 → 0.960. Fine-grid: 0.849 → 0.840, 0.911 → 0.871 (finer star texture is penalised by this metric).
- Software-renderer FPS (no GPU, worst case): Low 14 → 30, Medium 11 → 16, High 6 → 7.
- Test change: whole-frame guard 0.55 → 0.50 (backdrop deliberately dimmed); in-browser metric now downsamples exactly.

---

## Love letter — full sequence (added 2026-12-11)

**What was built.** The complete experience from `docs/experience-spec.md` (spec not modified), in `src/features/experience/`:
galaxy → stars gather into a 3D-style pastel envelope → tap to open (seal pops, flap opens, letter rises) → letter unfolds → text appears line by line (tap the paper to show it all) → **Continue** after the full text → letter dissolves into stars → stars form the portrait → recipient's name, final message, "Read the letter again" / "Watch the stars again".

- The engine now morphs between four shapes (galaxy, envelope, letter, portrait) with the same stars throughout; the envelope and letter star-shapes are traced from the real on-screen envelope and letter, so the hand-off is seamless.
- **The portrait is never drawn before Continue** (the photo is prepared silently in the background).
- Auto-continue: off by default; when on, 30 s default, 10–120 s, restarts when the reader touches or scrolls, pauses while the app is in the background.
- Editable in Settings → Love letter: your name, recipient's name, title, letter, final message, auto-continue + delay, "Play the love letter", "Use sample text". Only on the device; nothing is saved or sent.
- All letter text is inserted as plain text (HTML in a letter is shown as text, never run).
- English and Uzbek (Latin, ʻ/ʼ), Cormorant Garamond serif, reduced-motion friendly, keyboard accessible (Enter/Space opens the envelope).
- Controls are hidden during the experience and return in the final scene. `?lab=1` opens the plain engine lab.

**Not included.** Music (needs your approval of tracks), Supabase/publishing (Step 3 not approved).

**Tests (all run, all passing).**
- Unit: 44/44 (new: letter limits, auto-continue range, Uzbek characters, scene order).
- New e2e, under the viewer's security policy, on iPhone 14 / Pixel 7 / small Android: 12/12 — exact scene order; portrait never shown before Continue (checked continuously); envelope waits for a tap; Continue only after the whole text; auto-continue off by default, on → continues by itself, touch restarts the countdown; read again; a new photo in the final scene becomes the new portrait; creator text from Settings; HTML injection blocked; Uzbek; no horizontal overflow.
- Earlier preview tests updated to `?lab=1`: 12/12. Next.js lab tests: passing. Typecheck + lint clean.
- Fixed during testing: the "Tap to open" hint pulsed to fully invisible — now always readable.
- Video of the whole sequence: `love-letter-sequence.mp4` (software rendering, so slower and choppier than a real phone).

---

## Signature letter paper (approved concept, built 2026-12-11)

- New `src/features/experience/paperArt.ts`: arched crown with a celestial heart emblem, a notch holding a rose-lavender wax seal, naturally torn edges, pearlescent lavender / blush / sky-blue surface with tiny stars woven in, paper grain, fold creases, silver constellation corners, and a second sheet layered behind.
- Drawn for the letter's exact size and cached as one image, so folding, the glow and scrolling don't redo any SVG filter work while they animate.
- Unfolding light: the creases glow, a soft aura blooms behind the paper and light motes rise (with reduced motion: aura only).
- The writing area is measured from the ornaments so text never sits under them (unit-tested on 3 sizes); long letters scroll with soft fades at the top and bottom of the writing area. Ink is dark plum on pearl, 17.5 px Cormorant Garamond.
- The stars now dissolve from the paper's real silhouette, seal and emblem.
- The paper peeking out of the envelope uses the same pearl tones. Nothing else changed.
- Tests: unit 49/49 (new: writing area clear of ornaments, closed outline, art self-contained); phone e2e under the viewer's policy 24/24. Typecheck + lint clean.

### Dissolve fix (2026-12-11, from phone testing: "the letter freezes when it disappears")
- Cause: on Continue the letter waited, unchanged, while its star shape was re-made (after the reader scrolled), then turned into stars and flew off straight away.
- Now: the letter lights up at once when Continue is tapped → the paper melts away as the same words and shape light up as stars → it holds as a letter of stars for 1.4 s → the stars fly to form the portrait. The blur filter on the paper (costly on phones) was removed.
- Measured in software rendering: no frame over 120 ms during the whole dissolve. Unit 49/49, phone e2e 24/24.

---

## Platform — step 1: database, photo storage, access rules (2026-12-11)

Spec `docs/platform-spec.md` approved (lost edit link unrecoverable; generic link preview; editing after sharing allowed).

- `supabase/migrations/20261211000000_experiences.sql`: `experiences` table (unguessable 12-char slug,
  pending/published, letter fields with the app's exact limits, photo fields, `edit_token_hash` only),
  `rate_limits` (salted-hash keys, purged after 30 days — so no IP hash is kept on experiences, a small
  privacy improvement on the approved design), private `photos` bucket (10 MB, JPG/PNG/WebP).
- Public Supabase roles are locked out completely: RLS on with no policies and all privileges revoked.
  Only the server (service role) can read or write.
- Tests: `npm run test:db` — 44 checks on a local Postgres that mimics Supabase's roles and defaults
  (anon/authenticated blocked from every read/write/upload; database rejects bad data; rate limiting).
  Verified the test fails if the protection is removed. Unit test keeps DB limits equal to the app's
  limits. Unit 53/53, typecheck + lint clean.
- Not yet done: applying to a real Supabase project (none exists yet) and the server APIs (step 2).
