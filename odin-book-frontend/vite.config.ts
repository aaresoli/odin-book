import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Keep React for development and unit tests, and use the smaller compatible runtime in builds.
const preactCompat = [
  { find: /^react-dom\/client$/, replacement: "preact/compat/client" },
  { find: /^react-dom$/, replacement: "preact/compat" },
  { find: /^react\/jsx-runtime$/, replacement: "preact/compat/jsx-runtime" },
  { find: /^react\/jsx-dev-runtime$/, replacement: "preact/compat/jsx-dev-runtime" },
  { find: /^react$/, replacement: "preact/compat" },
];

export default defineConfig(({ command }) => ({
  plugins: [react()],
  resolve: {
    alias: [
      ...(command === "build" && process.env.SPA_RUNTIME !== "react" ? preactCompat : []),
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      { find: "@shared", replacement: path.resolve(__dirname, "../shared") },
    ],
    // `../shared` has no node_modules: resolve its bare imports (zod) from this app.
    dedupe: ["zod"],
  },
  build: {
    rollupOptions: {
      output: {
        // Only group what is genuinely shared and stable; everything else is
        // split by Rollup along dynamic imports (routes, pickers, lightbox,
        // Sentry), so first paint downloads only what the route needs.
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (
            /node_modules\/(react|react-dom|scheduler|preact|react-router|react-router-dom|@remix-run\/router)\//.test(
              id,
            )
          ) {
            return "react-vendor";
          }
          if (/node_modules\/(@emoji-mart|emoji-mart)\//.test(id)) return "emoji";
          if (/node_modules\/@giphy\//.test(id)) return "giphy";
          return undefined;
        },
      },
    },
  },
}));
