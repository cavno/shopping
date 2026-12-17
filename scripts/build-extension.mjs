#!/usr/bin/env node
// Builds the PurePick extension for Chrome and Firefox from the one source
// folder extension/. Fixes go into extension/ and land in both packages.
//
//   node scripts/build-extension.mjs            -> dist/extension/{chrome,firefox}/ and .zip files
//   node scripts/build-extension.mjs firefox    -> only Firefox
//
// extension/manifest.json is the Chrome manifest (so extension/ still loads
// unpacked in Chrome). The Firefox manifest is derived from it here:
//   - background: Firefox has no extension service workers, so the helpers and
//     background.js are listed under background.scripts (an event page).
//   - browser_specific_settings.gecko: add-on id (needed for storage and for
//     signing), minimum Firefox 140 (world "MAIN" content scripts need 128, the
//     data collection declaration below needs 140) and that declaration.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "extension");
const OUT = path.join(ROOT, "dist", "extension");
const SKIP = new Set(["tests", "manifest.json", ".DS_Store"]);

export const GECKO_ID = "purepick@cavno.org";
export const FIREFOX_MIN = "140.0";

export function firefoxManifest(chrome) {
  const m = structuredClone(chrome);
  const sw = m.background && m.background.service_worker;
  const src = fs.readFileSync(path.join(SRC, sw), "utf8");
  const imported = [];
  const re = /importScripts\(([^)]*)\)/g;
  for (let x; (x = re.exec(src)); ) {
    for (const s of x[1].matchAll(/["']([^"']+)["']/g)) imported.push(s[1]);
  }
  m.background = { scripts: [...imported, sw] };
  m.browser_specific_settings = {
    gecko: {
      id: GECKO_ID,
      strict_min_version: FIREFOX_MIN,
      // Page content (reviews, posts) is uploaded to the PurePick server you
      // set in the extension. Firefox shows this at install.
      data_collection_permissions: { required: ["websiteContent"] },
    },
  };
  return m;
}

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    if (SKIP.has(name)) continue;
    const a = path.join(from, name);
    const b = path.join(to, name);
    if (fs.statSync(a).isDirectory()) copyTree(a, b);
    else fs.copyFileSync(a, b);
  }
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) out.push(...listFiles(p, base));
    else out.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return out;
}

// Minimal zip writer (deflate), so the build needs nothing but Node 22+.
function zipDir(dir, file) {
  const locals = [];
  const central = [];
  let offset = 0;
  const dosTime = (1 << 21) | (1 << 16); // fixed 1980-01-01 so builds are reproducible
  for (const rel of listFiles(dir)) {
    const data = fs.readFileSync(path.join(dir, rel));
    const comp = zlib.deflateRawSync(data, { level: 9 });
    const name = Buffer.from(rel, "utf8");
    const crc = zlib.crc32(data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x0800, 6); // UTF-8 names
    h.writeUInt16LE(8, 8);
    h.writeUInt32LE(dosTime, 10);
    h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(comp.length, 18);
    h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(name.length, 26);
    locals.push(h, name, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(dosTime, 12);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(comp.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += h.length + name.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  fs.writeFileSync(file, Buffer.concat([...locals, cd, end]));
}

function build(target) {
  const chrome = JSON.parse(fs.readFileSync(path.join(SRC, "manifest.json"), "utf8"));
  const manifest = target === "firefox" ? firefoxManifest(chrome) : chrome;
  const dir = path.join(OUT, target);
  fs.rmSync(dir, { recursive: true, force: true });
  copyTree(SRC, dir);
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  const zip = path.join(OUT, `purepick-${target}-${manifest.version}.zip`);
  zipDir(dir, zip);
  console.log(`${target}: ${path.relative(ROOT, dir)}/  ${path.relative(ROOT, zip)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const want = process.argv.slice(2);
  const targets = want.length ? want : ["chrome", "firefox"];
  for (const t of targets) {
    if (t !== "chrome" && t !== "firefox") {
      console.error(`unknown target: ${t} (chrome | firefox)`);
      process.exit(1);
    }
    build(t);
  }
}
