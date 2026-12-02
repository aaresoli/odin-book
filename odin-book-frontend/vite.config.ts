import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tsconfigPaths()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@shared": path.resolve(__dirname, "../shared"),
    },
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
          if (/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|@remix-run\/router)\//.test(id)) {
            return "react-vendor";
          }
          if (/node_modules\/(@emoji-mart|emoji-mart)\//.test(id)) return "emoji";
          if (/node_modules\/@giphy\//.test(id)) return "giphy";
          return undefined;
        },
      },
    },
  },
});
