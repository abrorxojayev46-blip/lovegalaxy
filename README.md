# LoveGalaxy

Romantic website builder: a photo becomes a portrait made of thousands of glowing stars.

**Status:** Phase 3, steps 1–2 done (project scaffold + particle portrait engine). No database or public pages yet.

## Run it

```bash
npm install
npm run dev            # http://localhost:3000/en/lab/particles  (private engine lab, dev only)
npm run check          # typecheck + lint + unit tests
npm run build && ENABLE_PARTICLE_LAB=true npm start   # production build with the lab enabled
npm run test:e2e       # browser tests (needs a running server on :3100, see playwright.config.ts)
node scripts/preview/build.mjs   # single-file phone preview → dist-preview/index.html
```

The lab page is **404 in production** unless `ENABLE_PARTICLE_LAB=true`.

## Where things are

| Path | What |
|---|---|
| `src/features/particles/engine/` | Particle engine (framework-independent TypeScript) |
| `  analysis.ts` | Brightness, edges, background + subject maps, importance map |
| `  poisson.ts` | Variable-radius Poisson-disk (blue-noise) sampling |
| `  sampler.ts` / `sampler.worker.ts` | Particle generation, runs in a Web Worker |
| `  shaders.ts` / `webglRenderer.ts` | Three.js GPU renderer (all animation in the vertex shader) |
| `  quality.ts` | Device tiers + frame-time monitor (automatic downgrade) |
| `  ParticleEngine.ts` | Public engine API: setImage, formPortrait, disperse, setVisual, setSampling… |
| `src/features/particles/fallback/` | Canvas 2D renderer for devices without WebGL |
| `src/features/particles/react/` | `<ParticlePortrait>` React wrapper (lazy-loads Three.js) |
| `src/app/[locale]/lab/particles/` | Private test page |
| `src/config/limits.ts` | Single upload limit (10 MB) used everywhere |
| `src/messages/{en,uz}.json` | Translations (Uzbek: Latin script) |
| `tests/unit`, `tests/e2e` | Vitest + Playwright |

Demo photos: Kodak Lossless True Color Image Suite (images 4 and 18), released by Kodak for unrestricted use.

## Database (Supabase) — step 1

- Schema, access rules and the private `photos` bucket: `supabase/migrations/20261211000000_experiences.sql`
  (design: `docs/platform-spec.md`).
- Test it locally, no Supabase account needed: `npm run test:db`. It starts a throw-away Postgres
  that mimics a fresh Supabase database, applies the migrations and checks 44 access/integrity rules.
- Apply to a real project (once created): Supabase dashboard → SQL editor → run the migration, or
  `supabase link` + `supabase db push`.
- Keys go only in `.env.local` / Vercel environment variables — never in chat, code or git.
  `SUPABASE_SERVICE_ROLE_KEY` and `EDIT_TOKEN_PEPPER` must never have a `NEXT_PUBLIC_` prefix.
