// Builds the web app with local defaults for the two build-time settings. Plain Node, so it also works in Windows' cmd.
import { spawnSync } from "node:child_process";

const { status } = spawnSync("npm --prefix odin-book-frontend run build", {
  shell: true,
  stdio: "inherit",
  env: {
    ...process.env,
    VITE_API_URL: process.env.VITE_API_URL || "http://localhost:3000",
    VITE_TOKEN: process.env.VITE_TOKEN || "odin_book_token",
  },
});
process.exitCode = status ?? 1;
