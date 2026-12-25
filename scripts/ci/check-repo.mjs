import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const ROOT = path.resolve(import.meta.dirname, "../..");
const failures = [];

function check(condition, message) {
  if (!condition) failures.push(message);
}

// 1. LICENSE & NOTICE checks
const licensePath = path.join(ROOT, "LICENSE");
const noticePath = path.join(ROOT, "NOTICE");
check(fs.existsSync(licensePath), "Missing LICENSE file");
check(fs.existsSync(noticePath), "Missing NOTICE file");

if (fs.existsSync(licensePath)) {
  const license = fs.readFileSync(licensePath, "utf8");
  check(license.includes("Apache License") && license.includes("Version 2.0"), "LICENSE must contain Apache License 2.0");
}
if (fs.existsSync(noticePath)) {
  const notice = fs.readFileSync(noticePath, "utf8");
  check(notice.includes("https://github.com/bunnyloop7"), "NOTICE must include https://github.com/bunnyloop7");
}
// Freshness of THIRD_PARTY_NOTICES.txt is checked separately by `npm run notices:check` (needs cargo).
const THIRD_PARTY_NOTICES = "THIRD_PARTY_NOTICES.txt";
check(fs.existsSync(path.join(ROOT, THIRD_PARTY_NOTICES)), `Missing ${THIRD_PARTY_NOTICES} (run npm run notices)`);

// 2. Geometry JSON Schema & SKILL.md frontmatter checks
const schemaPath = path.join(ROOT, "schemas/geometry.v1.schema.json");
check(fs.existsSync(schemaPath), "Missing schemas/geometry.v1.schema.json");
if (fs.existsSync(schemaPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
    check(parsed.properties?.schema_version?.const === 1, "geometry v1 schema_version must be const 1");
  } catch (err) {
    failures.push(`Invalid JSON in schemas/geometry.v1.schema.json: ${err.message}`);
  }
}

const schemaV2Path = path.join(ROOT, "schemas/geometry.v2.schema.json");
check(fs.existsSync(schemaV2Path), "Missing schemas/geometry.v2.schema.json");
if (fs.existsSync(schemaV2Path)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(schemaV2Path, "utf8"));
    check(parsed.properties?.schema_version?.const === 2, "geometry v2 schema_version must be const 2");
  } catch (err) {
    failures.push(`Invalid JSON in schemas/geometry.v2.schema.json: ${err.message}`);
  }
}

const skillPath = path.join(ROOT, "skills/drawprompt/SKILL.md");
check(fs.existsSync(skillPath), "Missing skills/drawprompt/SKILL.md");
if (fs.existsSync(skillPath)) {
  const skillText = fs.readFileSync(skillPath, "utf8");
  check(skillText.startsWith("---"), "skills/drawprompt/SKILL.md must start with YAML frontmatter");
  check(skillText.includes("name: drawprompt"), "SKILL.md frontmatter missing name: drawprompt");
  check(skillText.includes("format_version: 3"), "SKILL.md frontmatter missing format_version: 3");
}

// 3. Walk text files for secrets and leaked personal paths
const IGNORE_DIRS = new Set(["node_modules", ".git", "dist", "coverage", "target"]);
const TEXT_EXTS = new Set([".md", ".ts", ".tsx", ".js", ".mjs", ".json", ".rs", ".toml", ".html", ".css", ".yml", ".yaml"]);

const SECRET_PATTERNS = [
  { name: "OpenAI/Anthropic style key", re: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{24,}\b/ },
  { name: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{24,}\b/ },
  { name: "Private key block", re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: "AWS access key", re: /\bAKIA[0-9A-Z]{16}\b/ }
];

const PERSONAL_PATH_RE = /(?:[A-Za-z]:\\Users\\(?!<user>)[A-Za-z0-9._-]+|\/Users\/(?!<user>)[A-Za-z0-9._-]+)/;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    const ext = path.extname(entry.name);
    if (!TEXT_EXTS.has(ext) && entry.name !== "NOTICE" && entry.name !== "LICENSE" && entry.name !== THIRD_PARTY_NOTICES) continue;
    const rel = path.relative(ROOT, full).replaceAll("\\", "/");
    if (rel === "scripts/ci/check-repo.mjs") continue;
    const text = fs.readFileSync(full, "utf8");
    for (const pat of SECRET_PATTERNS) {
      if (pat.re.test(text)) {
        failures.push(`Potential secret (${pat.name}) in ${rel}`);
      }
    }
    if (PERSONAL_PATH_RE.test(text)) {
      failures.push(`Potential personal user path leaked in ${rel}`);
    }
  }
}

walk(ROOT);

// 4. Relative markdown link checks in README.md and docs/*.md
const mdFiles = [
  path.join(ROOT, "README.md"),
  ...fs.readdirSync(path.join(ROOT, "docs")).filter((f) => f.endsWith(".md")).map((f) => path.join(ROOT, "docs", f))
];

const LINK_RE = /\[[^\]]+\]\(([^)]+)\)/g;
for (const md of mdFiles) {
  const content = fs.readFileSync(md, "utf8");
  const dir = path.dirname(md);
  for (const match of content.matchAll(LINK_RE)) {
    const rawTarget = match[1].trim();
    if (/^(?:https?:|mailto:|#)/.test(rawTarget)) continue;
    const cleanTarget = rawTarget.split("#")[0];
    if (!cleanTarget) continue;
    const resolved = path.resolve(dir, cleanTarget);
    if (!fs.existsSync(resolved)) {
      failures.push(`Broken markdown link in ${path.relative(ROOT, md)}: ${rawTarget}`);
    }
  }
}

// 5. Desktop bundle metadata & real icon asset checks (Windows + macOS 14.0+)
const tauriConfPath = path.join(ROOT, "apps/desktop/src-tauri/tauri.conf.json");
check(fs.existsSync(tauriConfPath), "Missing apps/desktop/src-tauri/tauri.conf.json");
if (fs.existsSync(tauriConfPath)) {
  try {
    const conf = JSON.parse(fs.readFileSync(tauriConfPath, "utf8"));
    const minMac = conf?.bundle?.macOS?.minimumSystemVersion;
    check(typeof minMac === "string" && parseFloat(minMac) >= 14.0, "tauri.conf.json bundle.macOS.minimumSystemVersion must be >= 14.0");
    const infoPlistRel = conf?.bundle?.macOS?.infoPlist;
    check(typeof infoPlistRel === "string" && infoPlistRel.length > 0, "tauri.conf.json bundle.macOS.infoPlist must be set");
    if (typeof infoPlistRel === "string" && infoPlistRel.length > 0) {
      const infoPlistFull = path.resolve(path.dirname(tauriConfPath), infoPlistRel);
      check(fs.existsSync(infoPlistFull), `Missing macOS Info.plist: ${infoPlistRel}`);
      if (fs.existsSync(infoPlistFull)) {
        const plist = fs.readFileSync(infoPlistFull, "utf8");
        check(plist.includes("NSScreenCaptureUsageDescription"), "Info.plist must declare NSScreenCaptureUsageDescription");
      }
    }
    const resources = conf?.bundle?.resources ?? {};
    for (const [src, dest] of [["../../../LICENSE", "LICENSE.txt"], ["../../../NOTICE", "NOTICE.txt"], [`../../../${THIRD_PARTY_NOTICES}`, THIRD_PARTY_NOTICES]]) {
      check(resources[src] === dest, `tauri.conf.json bundle.resources must map ${src} to ${dest}`);
    }
    const icons = Array.isArray(conf?.bundle?.icon) ? conf.bundle.icon : [];
    check(icons.length >= 5, "tauri.conf.json bundle.icon must list PNG, ICNS, and ICO assets");
    const expectedDims = { "32x32.png": 32, "128x128.png": 128, "128x128@2x.png": 256 };
    for (const rel of icons) {
      const full = path.join(ROOT, "apps/desktop/src-tauri", rel);
      if (!fs.existsSync(full)) {
        failures.push(`Missing bundle icon: ${rel}`);
        continue;
      }
      const buf = fs.readFileSync(full);
      const base = path.basename(rel);
      if (rel.endsWith(".png")) {
        check(buf.length > 24 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), `Invalid PNG signature: ${rel}`);
        if (expectedDims[base] && buf.length >= 24) {
          const w = buf.readUInt32BE(16);
          const h = buf.readUInt32BE(20);
          check(w === expectedDims[base] && h === expectedDims[base], `Icon ${rel} is ${w}x${h}, expected ${expectedDims[base]}x${expectedDims[base]}`);
        }
      } else if (rel.endsWith(".ico")) {
        check(buf.length >= 22 && buf.readUInt16LE(0) === 0 && buf.readUInt16LE(2) === 1 && buf.readUInt16LE(4) >= 3, `Invalid or single-size ICO: ${rel}`);
      } else if (rel.endsWith(".icns")) {
        check(buf.length >= 16 && buf.subarray(0, 4).toString("ascii") === "icns", `Invalid ICNS header: ${rel}`);
      }
    }
  } catch (err) {
    failures.push(`Invalid JSON in tauri.conf.json: ${err.message}`);
  }
}

// 6. Release workflow & README installer filename alignment
const releaseWorkflowPath = path.join(ROOT, ".github/workflows/release.yml");
check(fs.existsSync(releaseWorkflowPath), "Missing .github/workflows/release.yml");
if (fs.existsSync(releaseWorkflowPath)) {
  const wf = fs.readFileSync(releaseWorkflowPath, "utf8");
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  for (const asset of ["draw2prompt-windows-x64-setup.exe", "draw2prompt-macos-universal.dmg"]) {
    check(wf.includes(asset), `release.yml missing stable asset name: ${asset}`);
    check(readme.includes(asset), `README.md missing installer download link for: ${asset}`);
  }
  check(wf.includes(`release-assets/${THIRD_PARTY_NOTICES}`), `release.yml must attach ${THIRD_PARTY_NOTICES} to the release`);
}

if (failures.length > 0) {
  console.error("CI repository checks FAILED:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log("CI repository checks PASSED (LICENSE, NOTICE, third-party notices, schema, secrets, personal paths, markdown links, bundle/icons/resources, release workflow).");
