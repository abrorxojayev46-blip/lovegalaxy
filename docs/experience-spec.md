# LoveGalaxy — Public Experience Specification

Status: **approved sequence, not yet built** (written 2026-12-11).
Scope of this document: product behaviour + implementation plan for the public
experience page (`/[locale]/s/[slug]`) and the studio preview. Nothing here is
implemented yet. The Particle Engine approval is a separate gate.

This sequence is the core identity of LoveGalaxy and must be preserved in every
later phase.

---

## 1. Fixed scene order

| # | Scene | What the recipient sees | Advances when |
|---|---|---|---|
| 1 | **Galaxy** | A colourful pastel spiral galaxy (lavender, pastel pink, light blue, cyan) with nebula clouds and twinkling stars | automatically after ~3.5 s |
| 2 | **Star envelope formation** | The galaxy's stars gather and become a premium 3D-style envelope | formation finishes (~3 s), then waits |
| 3 | **Envelope opening** | Recipient taps → the wax seal breaks, the flap opens slowly, a folded letter is visible inside | tap (this tap also starts the music) |
| 4 | **Letter unfolding** | The folded letter rises out of the envelope and unfolds gently | automatic (~2.6 s) |
| 5 | **Letter text** | The creator's message appears line by line in an elegant serif; the reader has unlimited time | reader taps **Continue** (or optional auto-continue) |
| 6 | **Dissolve → portrait** | The letter dissolves into thousands of glowing pastel particles, which travel and form the uploaded photo as a star portrait | automatic (~2.5 s dissolve + ~4 s formation) |
| 7 | **Final scene** | Recipient's name, then the optional final message, fade in gently; the portrait stays alive and touchable | — |

### Hard rules

1. The letter (scenes 3–5) **always** comes before the portrait.
2. The portrait is **never drawn** before the reader leaves scene 5. Its particle
   data may be prepared invisibly in a Web Worker during scenes 1–5, but no pixel
   of the photo is rendered and the photo is not shown in link previews.
3. Every star portrait uses the **actual uploaded photo**.
4. The envelope and letter are **animated parts of the experience**, never static images.
5. Palette throughout: pastel lavender / purple, pink, light blue, cyan on deep night.
6. Nothing auto-advances away from the letter unless the creator enabled auto-continue.

## 2. Scene details

### Scene 1 — Galaxy
- Uses the engine's galaxy (painted nebula layers + pastel stars, already built in the lab).
- Plays immediately on load; a tiny "LoveGalaxy" mark and the music icon (muted until scene 3) are the only UI.

### Scene 2 — Star envelope formation
- Galaxy stars move to **envelope targets**: points sampled (same Poisson-disk sampler) from
  an envelope silhouette rendered offscreen with the exact geometry of the 3D envelope.
  Denser on the outline, flap edges and seal so the shape reads clearly.
- When ≥ 95 % of stars have arrived, the **real 3D envelope fades in on exactly the same
  position and size**, and the stars dim into a soft glow around it (matched-geometry crossfade).
- A gentle "Tap to open" hint pulses below the envelope.

### Scene 3 — Envelope opening (3D-style)
- Layered envelope built with CSS 3D transforms + Framer Motion: back panel, inner lining,
  folded letter, front pocket, flap (rotateX around its top edge with perspective), wax seal.
- Premium look: subtle paper grain, soft inner shadow, light edge highlights, pastel-tinted
  paper (style chosen by the creator).
- Motion: seal cracks and fades (0.5 s) → flap opens slowly (1.2 s, ease-in-out) with its
  shadow moving across the letter.

### Scene 4 — Letter unfolding
- The folded letter slides up out of the pocket (1.0 s), the envelope sinks and fades,
  then the letter unfolds in two panels (rotateX on fold lines, 1.4 s) and scales to the reading size.

### Scene 5 — Letter text
- Title, then body, revealed **line by line** with a soft ink-wipe mask; speed scales with
  length (≈ 45 characters/s, a single line never faster than 0.6 s).
- Tapping the letter reveals all text at once. Long letters scroll inside the paper.
- **Continue** fades in 1.5 s after the text has finished. Nothing else moves on its own.
- **Auto-continue** (creator option, off by default, 10–120 s, default 30 s): the countdown
  starts only after the full text is visible, is shown as a faint line under Continue,
  restarts on any touch/scroll, pauses when the tab is hidden.
- Font: elegant serif with full Uzbek Latin support (oʻ gʻ ʼ) — Cormorant Garamond (verified glyphs).

### Scene 6 — Dissolve → portrait
- The letter (paper + text) is drawn once to an offscreen canvas with the same fonts and
  layout; stars are placed **exactly** on the paper and the inked glyphs (text gets denser stars).
- The DOM letter fades out while those stars fade in at identical positions → the letter
  appears to dissolve into light.
- Stars drift outward briefly, then travel (with the existing swirl + staggered easing) and
  form the portrait; colours morph from letter/pastel colours to the photo's pastel grading.

### Scene 7 — Final scene
- ~1 s after the portrait has formed: recipient's name fades in (large serif), then the
  optional final message (≤ 280 characters).
- Portrait keeps twinkling and responds to touch. Two quiet links: "Read the letter again"
  (replays scenes 4–5 over the portrait) and "Watch the stars again" (replays scene 6).

## 3. What the creator can customise (studio)

Sender name · recipient name · title · letter text (≤ 5 000) · final message (optional, ≤ 280) ·
photo · music · envelope style (pastel paper themes) · particle style / colour mode ·
auto-continue on/off + delay. The studio preview plays this exact sequence.

## 4. Implementation plan (for the experience build step — not started)

### Engine extension: keyframed target shapes
The approved portrait algorithm stays unchanged. The engine gains **named target sets**
with the same particle count:

| Target set | Source |
|---|---|
| `galaxy` | existing scatter positions + galaxy colours |
| `envelope` | Poisson-disk samples of the rendered envelope silhouette |
| `letter` | Poisson-disk samples of the rendered letter (paper + glyphs) |
| `portrait` | existing photo sampling (worker) |

The shader morphs between two bound sets (`from` → `to`) with the existing staggered easing;
on each scene change the attribute buffers are swapped (no per-frame CPU cost). All sets are
computed in the Web Worker; the portrait set is computed but not bound until scene 6.

### Scene controller
A small state machine (`galaxy → envelopeForming → envelopeReady → opening → unfolding →
reading → dissolving → forming → final`) owns timing, input gating, music start, auto-continue
and the hard rules above. Rendering: WebGL canvas (stars) behind a DOM layer (envelope,
letter, final text) for crisp, accessible, translatable typography.

### Data model additions (already agreed)
`final_message` (optional, ≤ 280), `auto_continue` (default false), `auto_continue_seconds`
(10–120, default 30 when enabled). Envelope style keeps its existing field.

### Mobile
Same particle tiers and automatic downgrade; DOM envelope/letter are GPU-composited transforms
only; offscreen letter rasterisation ≤ 1 MP; reduced-motion variant replaces travel with fades.

### Tests (to add with the build)
- Order: galaxy → envelope → opening → letter → portrait → final, in EN and UZ, on phone sizes.
- The portrait target set is never bound and no photo pixels are drawn before Continue.
- Envelope only opens on tap; music starts on that tap.
- Continue appears only after the full text is visible; auto-continue timing, reset on touch, pause when hidden.
- Envelope and letter star shapes match their DOM counterparts (position/size within tolerance).
- Dissolve → portrait reaches the same recognisability as the lab (face correlation ≥ 0.75).
- Final scene appears only after the portrait has formed; optional final message omitted cleanly.
- Reduced-motion path; 90 Hz / 60 Hz frame-time independence.
