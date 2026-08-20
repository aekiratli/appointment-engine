import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const ignored = new Set(["node_modules", ".next", ".git", "coverage"]);
const forbidden = [
  String.fromCharCode(109, 97, 114, 108, 101, 110),
  String.fromCharCode(114, 101, 115, 101, 114, 118, 105, 111),
];
const hits = [];

async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (ignored.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await walk(path);
    else {
      const data = await readFile(path).catch(() => null);
      if (!data || data.includes(0)) continue;
      const text = data.toString("utf8").toLowerCase();
      if (forbidden.some((word) => text.includes(word))) hits.push(relative(root, path));
    }
  }
}

await walk(root);
if (hits.length) {
  process.stderr.write(`Forbidden product references found:\n${hits.join("\n")}\n`);
  process.exit(1);
}
process.stdout.write("Product-reference scan passed.\n");
