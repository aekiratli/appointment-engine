import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ignoredDirectories = new Set([
  ".git",
  ".next",
  "coverage",
  "node_modules",
]);
const requiredFiles = [
  "CHANGELOG.md",
  "CODE_OF_CONDUCT.md",
  "CONTRIBUTING.md",
  "LICENSE",
  "NOTICE",
  "README.md",
  "SECURITY.md",
];
const forbiddenExtensions = new Set([
  ".bak",
  ".db",
  ".dump",
  ".key",
  ".log",
  ".mobileprovision",
  ".p12",
  ".p8",
  ".pem",
  ".sqlite",
]);

const failures = [];

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;

    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(absolutePath)));
    } else if (entry.isFile()) {
      files.push(absolutePath);
    }
  }

  return files;
}

for (const requiredFile of requiredFiles) {
  try {
    await readFile(path.join(root, requiredFile));
  } catch {
    failures.push(`Missing required repository file: ${requiredFile}`);
  }
}

const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
if (packageJson.license !== "Apache-2.0") {
  failures.push('package.json must declare "license": "Apache-2.0"');
}

const files = await collectFiles(root);
const privateKeyMarker = ["-----BEGIN", "PRIVATE KEY-----"].join(" ");

for (const absolutePath of files) {
  const relativePath = path.relative(root, absolutePath);
  const basename = path.basename(relativePath);
  const extension = path.extname(basename).toLowerCase();

  if (basename.startsWith(".env") && basename !== ".env.example") {
    failures.push(`Environment file must not be published: ${relativePath}`);
  }
  if (forbiddenExtensions.has(extension)) {
    failures.push(`Sensitive or generated file must not be published: ${relativePath}`);
  }

  const contents = await readFile(absolutePath);
  if (!contents.includes(0) && contents.toString("utf8").includes(privateKeyMarker)) {
    failures.push(`Private key material detected in: ${relativePath}`);
  }
}

if (failures.length > 0) {
  console.error("Repository safety check failed:\n");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Repository safety check passed (${files.length} files scanned).`);
}
