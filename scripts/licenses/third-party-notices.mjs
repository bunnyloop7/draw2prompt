// Generates THIRD_PARTY_NOTICES.txt for the draw2prompt desktop builds.
//
//   node scripts/licenses/third-party-notices.mjs          write the file
//   node scripts/licenses/third-party-notices.mjs --check  fail if it is out of date
//
// Covered: Rust crates linked into the app for the release targets (normal
// dependencies, proc-macros excluded), npm packages bundled into the desktop UI,
// and the components listed in MANUAL. Needs cargo and an installed node_modules.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const ROOT = path.resolve(import.meta.dirname, "../..");
const TEXTS_DIR = path.join(import.meta.dirname, "texts");
const OUT = path.join(ROOT, "THIRD_PARTY_NOTICES.txt");
const CARGO_MANIFEST = path.join(ROOT, "apps/desktop/src-tauri/Cargo.toml");
const NPM_APP = "apps/desktop";
const TARGETS = [
  { triple: "x86_64-pc-windows-msvc", platform: "Windows" },
  { triple: "aarch64-apple-darwin", platform: "macOS" },
  { triple: "x86_64-apple-darwin", platform: "macOS" }
];
const PLATFORM_ORDER = ["Windows", "macOS"];

// Components that package metadata does not reveal.
const MANUAL = [
  {
    name: "Microsoft WebView2 SDK loader (WebView2LoaderStatic.lib)",
    version: "1.0.3800.47",
    license: "Microsoft WebView2 SDK license (BSD-3-Clause style)",
    source: "https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47",
    platforms: ["Windows"],
    note: "Statically linked into the Windows build by webview2-com-sys 0.39.1.",
    // Re-check the SDK version bundled by this crate and its license when the crate changes.
    via: { crate: "webview2-com-sys", version: "0.39.1" },
    textFile: "Microsoft-WebView2-SDK.txt"
  },
  {
    name: "Rust standard library (std, core, alloc)",
    version: "",
    license: "MIT OR Apache-2.0",
    source: "https://github.com/rust-lang/rust",
    platforms: ["Windows", "macOS"],
    note: "Linked into every Rust binary; its version follows the Rust toolchain used for the build.",
    template: { id: "MIT", holders: "The Rust Project Developers" }
  }
];

const LICENSE_NAME_RE = /^(?:licen[cs]e|copying|copyright|notice|unlicense)(?:[-._].*)?$/i;
const NOT_LICENSE_EXT = new Set([".spdx", ".rs", ".js", ".mjs", ".cjs", ".ts", ".json", ".toml", ".html"]);
const FALLBACK_ORDER = ["MIT", "BSD-3-Clause", "BSL-1.0", "Apache-2.0"];

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function normalize(text) {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.trimEnd());
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");
}

function licenseFilesIn(dir) {
  const pick = (d) =>
    fs.existsSync(d)
      ? fs
          .readdirSync(d, { withFileTypes: true })
          .filter((e) => e.isFile() && LICENSE_NAME_RE.test(e.name) && !NOT_LICENSE_EXT.has(path.extname(e.name).toLowerCase()))
          .map((e) => path.join(d, e.name))
          .sort(cmp)
      : [];
  const files = pick(dir);
  return files.length ? files : pick(path.join(dir, "LICENSES"));
}

function template(id, holders) {
  const file = id === "Apache-2.0" ? path.join(ROOT, "LICENSE") : path.join(TEXTS_DIR, `${id}.txt`);
  return fs.readFileSync(file, "utf8").replaceAll("{{holders}}", holders);
}

function fallbackText(c) {
  const ids = c.license.split(/\s+(?:OR|AND|WITH)\s+|[()/]/).map((s) => s.trim());
  const id = FALLBACK_ORDER.find((x) => ids.includes(x));
  if (!id) return null;
  c.fallbackId = id;
  return template(id, c.holders || `${c.name} contributors`);
}

function cargo(args) {
  return execFileSync("cargo", [...args, "--locked", "--manifest-path", CARGO_MANIFEST], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"]
  });
}

function rustComponents() {
  const platforms = new Map();
  const packages = new Map();
  for (const t of TARGETS) {
    const tree = cargo(["tree", "-e", "normal,no-proc-macro", "--target", t.triple, "--prefix", "none", "-f", "{p}"]);
    for (const line of tree.split(/\r?\n/)) {
      const m = /^(\S+) v(\S+)/.exec(line.trim());
      if (!m) continue;
      const key = `${m[1]}@${m[2]}`;
      if (!platforms.has(key)) platforms.set(key, new Set());
      platforms.get(key).add(t.platform);
    }
    const meta = JSON.parse(cargo(["metadata", "--format-version", "1", "--filter-platform", t.triple]));
    for (const p of meta.packages) if (!packages.has(`${p.name}@${p.version}`)) packages.set(`${p.name}@${p.version}`, p);
  }
  const out = [];
  for (const [key, plats] of platforms) {
    const p = packages.get(key);
    if (!p) throw new Error(`cargo metadata has no entry for ${key}`);
    if (p.source == null) continue; // this workspace's own crate
    const dir = path.dirname(p.manifest_path);
    const files = licenseFilesIn(dir);
    if (p.license_file) {
      const lf = path.resolve(dir, p.license_file);
      if (fs.existsSync(lf) && !files.includes(lf)) files.push(lf);
    }
    out.push({
      name: p.name,
      version: p.version,
      license: p.license ?? `see ${p.license_file}`,
      source: p.repository || p.homepage || "",
      registry: `https://crates.io/crates/${p.name}/${p.version}`,
      platforms: [...plats],
      holders: (p.authors || []).map((a) => a.replace(/\s*<[^>]*>/g, "").trim()).filter(Boolean).join(", "),
      files,
      dir
    });
  }
  return out;
}

function repoUrl(repo) {
  const raw = typeof repo === "string" ? repo : repo?.url || "";
  return raw.replace(/^git\+/, "").replace(/\.git$/, "").replace(/^github:/, "https://github.com/");
}

function npmComponents() {
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8"));
  const resolve = (from, name) => {
    let base = from;
    for (;;) {
      const key = `${base ? `${base}/` : ""}node_modules/${name}`;
      if (lock.packages[key]) return key;
      if (!base) return null;
      const i = base.lastIndexOf("/node_modules/");
      base = i >= 0 ? base.slice(0, i) : "";
    }
  };
  const depsOf = (key) => {
    const e = lock.packages[key];
    return [...Object.keys(e.dependencies || {}), ...Object.keys(e.optionalDependencies || {})].map((n) => [key, n]);
  };
  const out = [];
  const seen = new Set([NPM_APP]);
  const queue = depsOf(NPM_APP);
  while (queue.length) {
    const [from, name] = queue.shift();
    let key = resolve(from, name);
    if (!key) {
      if (lock.packages[from].optionalDependencies?.[name]) continue;
      throw new Error(`package-lock.json cannot resolve ${name} from ${from}`);
    }
    if (lock.packages[key].link) key = lock.packages[key].resolved; // workspace package: our own code
    if (seen.has(key)) continue;
    seen.add(key);
    queue.push(...depsOf(key));
    if (!key.includes("node_modules/")) continue;
    const dir = path.join(ROOT, key);
    const pj = path.join(dir, "package.json");
    if (!fs.existsSync(pj)) throw new Error(`${key} is not installed; run npm ci first`);
    const pkg = JSON.parse(fs.readFileSync(pj, "utf8"));
    const spdx = path.join(dir, "LICENSE.spdx");
    const spdxHolder = fs.existsSync(spdx) ? /^PackageCopyrightText:\s*(.+)$/m.exec(fs.readFileSync(spdx, "utf8"))?.[1] : "";
    const person = (x) => (typeof x === "string" ? x.replace(/\s*[<(][^>)]*[>)]/g, "").trim() : x?.name || "");
    out.push({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license || lock.packages[key].license || "UNKNOWN",
      source: repoUrl(pkg.repository),
      registry: `https://www.npmjs.com/package/${pkg.name}/v/${pkg.version}`,
      platforms: ["Windows", "macOS"],
      holders: person(pkg.author) || (pkg.contributors || []).map(person).filter(Boolean).join(", ") || (spdxHolder || "").trim(),
      files: licenseFilesIn(dir),
      dir
    });
  }
  return out;
}

function manualComponents(rust) {
  return MANUAL.map((m) => {
    if (m.via) {
      const found = rust.filter((c) => c.name === m.via.crate).map((c) => c.version);
      if (!found.includes(m.via.version)) {
        throw new Error(
          `MANUAL entry "${m.name}" expects ${m.via.crate} ${m.via.version}, but the build uses ${found.join(", ") || "no such crate"}. ` +
            "Re-check the bundled component version and license, then update MANUAL in scripts/licenses/third-party-notices.mjs."
        );
      }
    }
    return {
      ...m,
      files: m.textFile ? [path.join(TEXTS_DIR, m.textFile)] : [],
      texts: m.template ? [template(m.template.id, m.template.holders)] : undefined
    };
  });
}

function wrap(prefix, words, width = 78) {
  const lines = [];
  let line = prefix;
  for (const w of words) {
    if (line.length + w.length + 1 > width && line.trim().length > prefix.trim().length) {
      lines.push(line.trimEnd());
      line = " ".repeat(prefix.length);
    }
    line += `${w} `;
  }
  lines.push(line.trimEnd());
  return lines;
}

function generate() {
  const rust = rustComponents();
  const npm = npmComponents();
  const manual = manualComponents(rust);
  const byName = (a, b) => cmp(a.name, b.name) || cmp(a.version, b.version);
  const sections = [
    ["Rust crates linked into the desktop application", rust.sort(byName)],
    ["JavaScript packages bundled into the desktop interface", npm.sort(byName)],
    ["Other components", manual]
  ];

  const missing = [];
  const textIds = new Map();
  const textUsers = [];
  for (const [, comps] of sections) {
    for (const c of comps) {
      let raw = c.texts ?? c.files.map((f) => fs.readFileSync(f, "utf8"));
      if (raw.length === 0) {
        const fb = fallbackText(c);
        if (fb == null) missing.push(`${c.name} ${c.version} (${c.license})`);
        else raw = [fb];
      }
      c.textRefs = [];
      for (const t of raw) {
        const n = normalize(t);
        if (!n) continue;
        if (!textIds.has(n)) {
          textIds.set(n, textIds.size + 1);
          textUsers.push([]);
        }
        const id = textIds.get(n);
        if (!c.textRefs.includes(id)) c.textRefs.push(id);
        textUsers[id - 1].push(`${c.name}${c.version ? ` ${c.version}` : ""}`);
      }
    }
  }
  if (missing.length) {
    throw new Error(`No license text found and no standard text available for:\n  ${missing.join("\n  ")}`);
  }

  const L = [];
  L.push("draw2prompt third-party notices", "===============================", "");
  L.push(
    "The draw2prompt desktop application (Windows x64 and macOS universal builds)",
    "includes the third-party software listed below. Each component is used under",
    "the license shown with it; the full license texts follow the component list.",
    "",
    "Source code for each component is available from the source repository or",
    "the package page listed with it.",
    "",
    "draw2prompt itself is licensed under the Apache License 2.0 (see LICENSE and",
    "NOTICE).",
    "",
    "This file is generated by scripts/licenses/third-party-notices.mjs from",
    "apps/desktop/src-tauri/Cargo.lock and package-lock.json. Do not edit it by",
    "hand; run `npm run notices` after changing dependencies.",
    ""
  );
  for (const [title, comps] of sections) {
    L.push("", `${title} (${comps.length})`, "-".repeat(title.length + String(comps.length).length + 3), "");
    for (const c of comps) {
      L.push(`- ${c.name}${c.version ? ` ${c.version}` : ""}`);
      L.push(`    License: ${c.license}`);
      if (c.source) L.push(`    Source: ${c.source}`);
      if (c.registry) L.push(`    Package: ${c.registry}`);
      L.push(`    Platforms: ${PLATFORM_ORDER.filter((p) => c.platforms.includes(p)).join(", ")}`);
      if (c.note) L.push(`    Note: ${c.note}`);
      const refs = c.textRefs.map((id) => `[L${id}]`).join(" ");
      L.push(
        `    License text: ${refs}` +
          (c.fallbackId ? ` (standard ${c.fallbackId} text; the published package ships no license file)` : "")
      );
    }
  }
  L.push("", "", "License texts", "-------------");
  for (const [text, id] of textIds) {
    L.push("", ...wrap(`[L${id}] Used by: `, textUsers[id - 1].map((u, i, a) => (i < a.length - 1 ? `${u},` : u))));
    L.push("=".repeat(78), text, "=".repeat(78));
  }
  const output = `${L.join("\n")}\n`;

  const localRoots = new Set([ROOT, ...[...rust, ...npm].map((c) => path.dirname(c.dir))]);
  for (const r of localRoots) {
    if (output.includes(r) || output.includes(r.replaceAll("\\", "/"))) throw new Error(`Generated notices leak a local path: ${r}`);
  }
  return { output, counts: [rust.length, npm.length, manual.length, textIds.size] };
}

const { output, counts } = generate();
const summary = `${counts[0]} Rust crates, ${counts[1]} npm packages, ${counts[2]} other components, ${counts[3]} license texts`;
if (process.argv.includes("--check")) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8").replace(/\r\n?/g, "\n") : "";
  if (current !== output) {
    const a = current.split("\n");
    const b = output.split("\n");
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    console.error(`THIRD_PARTY_NOTICES.txt is out of date (first difference at line ${i + 1}). Run: npm run notices`);
    console.error(`  file:     ${JSON.stringify(a[i] ?? "<end of file>")}`);
    console.error(`  expected: ${JSON.stringify(b[i] ?? "<end of file>")}`);
    process.exit(1);
  }
  console.log(`THIRD_PARTY_NOTICES.txt is up to date (${summary}).`);
} else {
  fs.writeFileSync(OUT, output);
  console.log(`Wrote THIRD_PARTY_NOTICES.txt (${summary}).`);
}
