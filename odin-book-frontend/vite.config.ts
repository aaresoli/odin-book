import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Lazy pages `src/boot.ts` can preload on a cold load of their URL (see `routePage` there). */
const BOOT_PRELOAD_PAGES = [
  "Notifications",
  "Messages",
  "Bookmarks",
  "Explore",
  "Settings",
  "HashtagFeed",
  "FollowList",
  "Login",
  "Signup",
  "PostView",
];

/**
 * `src/boot.ts` is its own entry (Vite would merge a second module script in index.html into the
 * app bundle): this injects it into <head> as an async module so it runs as soon as it arrives.
 *
 * Also inlines, as a JSON data block (not a script: no CSP impact), the chunks each lazy page in
 * {@link BOOT_PRELOAD_PAGES} needs beyond the entry bundle, so boot can preload the current page's
 * code alongside the entry instead of one round trip after it runs. index.html is never cached,
 * so the map always matches the deployed chunks.
 */
const bootEntry = (): Plugin => {
  let base = "/";
  return {
    name: "odin-boot-entry",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const boot = {
          tag: "script",
          attrs: { type: "module", async: true, crossorigin: true, src: "/src/boot.ts" },
          injectTo: "head-prepend" as const,
        };
        if (!ctx.bundle) return [boot];
        const chunks = Object.values(ctx.bundle).filter((c) => c.type === "chunk");
        const bootChunk = chunks.find((c) => c.isEntry && c.name === "boot");
        const appChunk = chunks.find((c) => c.isEntry && c.name === "index");
        if (!bootChunk || !appChunk) throw new Error("entry chunks missing");
        boot.attrs.src = `${base}${bootChunk.fileName}`;
        const byFile = new Map(chunks.map((c) => [c.fileName, c]));
        const initial = new Set<string>();
        const collect = (file: string, into: Set<string>) => {
          if (initial.has(file) || into.has(file)) return;
          into.add(file);
          for (const dep of byFile.get(file)?.imports ?? []) collect(dep, into);
        };
        collect(appChunk.fileName, initial);
        const pages: Record<string, string[]> = {};
        for (const page of BOOT_PRELOAD_PAGES) {
          // The page's own chunk, or the shared chunk Rollup merged it into.
          const chunk = chunks.find((c) => c.moduleIds.some((id) => id.endsWith(`/src/pages/${page}.tsx`)));
          if (!chunk) throw new Error(`no chunk for lazy page ${page}`);
          const files = new Set<string>();
          collect(chunk.fileName, files);
          if (files.size) pages[page] = [...files].map((file) => `${base}${file}`);
        }
        return [
          {
            tag: "script",
            attrs: { type: "application/json", id: "odin-page-chunks" },
            children: JSON.stringify(pages),
            injectTo: "head", // after <meta charset>, which must stay in the first 1024 bytes
          },
          boot,
        ];
      },
    },
  };
};

/**
 * Writes maximum-compression `.gz` and `.br` siblings of the text assets, served as-is by
 * nginx `gzip_static` (and any server that honours precompressed files) instead of compressing
 * on the fly at nginx's default level 1: ~15% (gzip -9) to ~25% (brotli) fewer bytes.
 */
const precompress = (): Plugin => ({
  name: "odin-precompress",
  apply: "build",
  closeBundle() {
    const outDir = path.resolve(__dirname, "dist");
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? walk(full) : [full];
      });
    for (const file of walk(outDir)) {
      if (!/\.(js|css|html|svg|json|webmanifest|txt)$/.test(file)) continue;
      const body = fs.readFileSync(file);
      if (body.length < 1024) continue;
      fs.writeFileSync(`${file}.gz`, zlib.gzipSync(body, { level: 9 }));
      fs.writeFileSync(
        `${file}.br`,
        zlib.brotliCompressSync(body, {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
            [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length,
          },
        }),
      );
    }
  },
});

/**
 * React Router 7 only exports its `development` build (dev warnings on); production builds
 * use the identical `production` build it also ships (`ENABLE_DEV_WARNINGS = false`, so the
 * minifier drops the warning branches).
 */
const reactRouterProduction = (): { find: RegExp; replacement: string }[] => {
  const dist = path.resolve(__dirname, "node_modules/react-router/dist/production");
  return [
    { find: /^react-router$/, replacement: path.join(dist, "index.mjs") },
    { find: /^react-router\/dom$/, replacement: path.join(dist, "dom-export.mjs") },
  ];
};

/**
 * Production builds run on Preact (`preact/compat`) instead of React: the same components and
 * libraries (Radix, React Router, TanStack Query), ~40 KB brotli less on the critical path and a
 * faster first render. Dev (fast refresh) and the unit tests run on React; the e2e suite runs the
 * production build. `SPA_RUNTIME=react` builds with React (to rule Preact out when debugging).
 */
const preactCompat = (): { find: RegExp; replacement: string }[] => [
  { find: /^react-dom\/client$/, replacement: "preact/compat/client" },
  { find: /^react-dom$/, replacement: "preact/compat" },
  { find: /^react\/jsx-runtime$/, replacement: "preact/compat/jsx-runtime" },
  { find: /^react\/jsx-dev-runtime$/, replacement: "preact/compat/jsx-dev-runtime" },
  { find: /^react$/, replacement: "preact/compat" },
];

export default defineConfig(({ command }) => ({
  plugins: [react(), bootEntry(), precompress()],
  resolve: {
    alias: [
      ...(command === "build" ? reactRouterProduction() : []),
      ...(command === "build" && process.env.SPA_RUNTIME !== "react" ? preactCompat() : []),
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      { find: "@shared", replacement: path.resolve(__dirname, "../shared") },
    ],
    // `../shared` has no node_modules: resolve its bare imports (zod) from this app.
    dedupe: ["zod"],
  },
  build: {
    rolldownOptions: {
      input: { index: path.resolve(__dirname, "index.html"), boot: path.resolve(__dirname, "src/boot.ts") },
      output: {
        // Only group what is genuinely shared and stable; everything else is
        // split along dynamic imports (routes, pickers, lightbox, Sentry), so
        // first paint downloads only what the route needs.
        codeSplitting: {
          // A group takes only the modules it names. By default it also takes their dependencies:
          // the emoji group then owned Preact, and every page downloaded the emoji picker first.
          includeDependenciesRecursively: false,
          groups: [
            {
              name: "react-vendor",
              test: /node_modules\/(react|react-dom|scheduler|preact|react-router|react-router-dom)\//,
              priority: 2,
            },
            { name: "emoji", test: /node_modules\/(@emoji-mart|emoji-mart)\//, priority: 1 },
            { name: "giphy", test: /node_modules\/@giphy\//, priority: 1 },
            // Everything else the first page needs, in one file: shared pieces of a few hundred bytes
            // would each cost a request. `boot.ts` stays apart, because it runs before this downloads.
            { name: "app", tags: ["$initial"], test: (id) => !/\/src\/boot\.ts$/.test(id) },
          ],
        },
      },
    },
  },
}));
