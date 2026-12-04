import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzip } from "node:zlib";
import { promisify } from "node:util";

const compress = promisify(gzip);

async function precompress(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      await precompress(path);
      continue;
    }
    if (!/\.(css|html|js|json|svg|txt|webmanifest)$/.test(entry.name)) continue;
    const original = await readFile(path);
    if (original.length < 1024) continue;
    const compressed = await compress(original, { level: 9 });
    if (compressed.length < original.length) await writeFile(`${path}.gz`, compressed);
  }
}

await precompress("dist");
