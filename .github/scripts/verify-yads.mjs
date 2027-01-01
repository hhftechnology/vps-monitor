// Run from frontend/ or mobile/ after the frozen install.
// The release workflow also checks each file with sha256sum --check.
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";

const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const manifest = JSON.parse(read("../YADS-MANIFEST.json"));
const app = basename(process.cwd());
const { directory, revision, files, checksumsSha256, dependencies } = manifest;
const sums = read(join(directory, files));
assert.equal(createHash("sha256").update(sums).digest("hex"), checksumsSha256, "Unexpected YADS file manifest");
assert.equal(read(join(directory, "UPSTREAM")).trim(), revision.slice(0, 7), "Unexpected YADS revision");

const listed = new Set(sums.trim().split("\n").map(line => line.slice(68)));
for (const file of readdirSync(directory, { recursive: true, withFileTypes: true })) {
  if (!file.isFile()) continue;
  const name = join(file.parentPath, file.name).replaceAll("\\", "/").slice(directory.length + 1);
  if (name !== files) assert(listed.delete(name), "Unlisted YADS file " + name);
}
assert.equal(listed.size, 0, "Missing YADS files " + [...listed].join(", "));
for (const [name, version] of Object.entries(dependencies[app])) {
  assert.equal(JSON.parse(read(join("node_modules", name, "package.json"))).version, version,
    "Review YADS compatibility before updating " + name);
}

const palette = /\b(?:bg|text|border|ring|fill|stroke|from|to|via)-(?:stone|slate|gray|zinc|neutral|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+\b/;
const legacy = /["'](?:@radix-ui\/|(?:sonner|cmdk|class-variance-authority|tailwindcss-animate)["'])/;
for (const path of readdirSync("src", { recursive: true })) {
  if (!/\.tsx?$/.test(path) || /\.test\.tsx?$/.test(path) || path.startsWith("design-system")) continue;
  const source = read(join("src", path));
  assert.doesNotMatch(source, legacy, "Legacy UI import in " + path);
  if (path.endsWith(".tsx")) assert.doesNotMatch(source, palette, "Use a semantic color in " + path);
}
console.log(app + " YADS files, dependencies and tokens verified");
