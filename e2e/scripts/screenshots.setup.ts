import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Re-seeds the demo database so every capture shows the same, fresh showcase data. */
export default function seedDemoDatabase() {
  if (process.env.SCREENSHOTS_SEED === "0") {
    console.log("SCREENSHOTS_SEED=0: using the database as it is.");
    return;
  }
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is not set. The screenshot run re-seeds (wipes) that database: point it at a " +
        "dedicated demo database, or set SCREENSHOTS_SEED=0 to use an already-seeded one.",
    );
  }
  execFileSync("npm", ["run", "db:seed"], {
    cwd: fileURLToPath(new URL("../../odin-book-backend/", import.meta.url)),
    stdio: "inherit",
    shell: process.platform === "win32", // npm is a .cmd file there
  });
}
