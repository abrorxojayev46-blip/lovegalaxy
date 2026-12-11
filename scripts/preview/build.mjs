// Builds a single self-contained HTML preview of the particle engine:
//   node scripts/preview/build.mjs  →  dist-preview/index.html
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const alias = { "@": join(root, "src") };

const worker = await build({
  entryPoints: [join(root, "src/features/particles/engine/sampler.worker.ts")],
  bundle: true,
  minify: true,
  format: "iife",
  write: false,
  alias,
  target: "es2020",
});
const workerSrc = worker.outputFiles[0].text;

const dataUri = (file, mime) => `data:${mime};base64,${readFileSync(join(root, file)).toString("base64")}`;

const main = await build({
  entryPoints: [join(root, "scripts/preview/standalone.ts")],
  bundle: true,
  minify: true,
  format: "iife",
  write: false,
  alias,
  target: "es2020",
  logLevel: "error",
  define: {
    __WORKER_SRC__: JSON.stringify(workerSrc),
    __DEMO_PORTRAIT__: JSON.stringify(dataUri("public/lab/demo-portrait.webp", "image/webp")),
    __DEMO_FULL__: JSON.stringify(dataUri("public/lab/demo-full-length.webp", "image/webp")),
    "process.env.NODE_ENV": '"production"',
  },
});

const template = readFileSync(join(root, "scripts/preview/template.html"), "utf8");
const bundle = main.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const html = template.replace("/*__BUNDLE__*/", () => bundle);
mkdirSync(join(root, "dist-preview"), { recursive: true });
writeFileSync(join(root, "dist-preview/index.html"), html);
console.log(`dist-preview/index.html  ${(html.length / 1024).toFixed(0)} KB (worker ${(workerSrc.length / 1024).toFixed(0)} KB)`);
