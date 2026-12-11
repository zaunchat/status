// Bundles incidents/*.md (except _*.md, the template) into src/generated/notes.json, which the
// Worker imports. The Worker parses them (src/notes.ts); `npm test` checks every file parses.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "incidents");
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
  .sort()
  .map((file) => ({ file, text: readFileSync(join(dir, file), "utf8") }));
mkdirSync(join(root, "src/generated"), { recursive: true });
writeFileSync(join(root, "src/generated/notes.json"), JSON.stringify({ builtAt: Date.now(), files }, null, 1) + "\n");
console.log(`notes: ${files.length} file(s)`);
