// Writes the licenses of the libraries that ship inside the app: node scripts/notices.mjs <out>
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const texts = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && /^(licen[cs]e|copying|notice|copyright)/i.test(f.name))
    .map((f) => readFileSync(join(dir, f.name), "utf8").trim());

const found = new Map();

const args = ["metadata", "--locked", "--format-version", "1", "--manifest-path", "src-tauri/Cargo.toml"];
for (const t of ["aarch64-apple-darwin", "x86_64-apple-darwin"]) args.push("--filter-platform", t);
const meta = JSON.parse(execFileSync("cargo", args, { encoding: "utf8", maxBuffer: 1 << 28 }));
const used = new Set(meta.resolve.nodes.map((n) => n.id));
for (const p of meta.packages)
  if (p.source && used.has(p.id)) found.set(`${p.name} ${p.version}`, { license: p.license, url: p.repository, texts: texts(dirname(p.manifest_path)) });

// The interface: what package.json lists for the app, and Svelte, which is compiled into it.
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const queue = [...Object.keys(pkg.dependencies), "svelte", "@sveltejs/kit"];
const seen = new Set();
while (queue.length) {
  const name = queue.pop();
  const dir = join("node_modules", name);
  if (seen.has(name) || !existsSync(dir)) continue;
  seen.add(name);
  const p = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  found.set(`${name} ${p.version}`, { license: p.license, url: p.homepage, texts: texts(dir) });
  queue.push(...Object.keys(p.dependencies ?? {}));
}

const bare = [...found].filter(([, l]) => !l.texts.length).map(([n]) => n);
writeFileSync(
  process.argv[2],
  "GrabThat includes these open-source libraries, under the licenses that follow.\n\n" +
    [...found]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([n, l]) => `${"=".repeat(72)}\n${n}\nLicense: ${l.license ?? "see its project"}\n${l.url ?? ""}\n\n${l.texts.join("\n\n")}`.trim())
      .join("\n\n") + "\n",
);
console.log(`${found.size} libraries; ${bare.length} ship no license file, so only the license is named`);
