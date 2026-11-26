import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "public-site");
const allowUnconfigured = process.argv.includes("--allow-unconfigured");
const dataFiles = [
  "index.html",
  "style.css",
  "app.js",
  "manifest.webmanifest",
  "sw.js",
  "firebase.js",
  "supabase-auth.js",
  "supabase-piket.js",
  "three-bg.js"
];
const vendorFiles = [
  "ecobinsmart-motion.js",
  "supabase-js.umd.2.57.4.js",
  "qrcode-generator-2.0.4.js",
  "qr-scanner-1.4.2.umd.min.js",
  "qr-scanner-1.4.2-worker.min.js",
  "GSAP-LICENSE.txt",
  "MOTION-LICENSE.md",
  "FRAMER-MOTION-LICENSE.md",
  "MOTION-DOM-LICENSE.md",
  "MOTION-UTILS-LICENSE.md",
  "TSLIB-LICENSE.txt",
  "LENIS-LICENSE.txt",
  "SUPABASE-LICENSE.txt",
  "QRCODE-GENERATOR-LICENSE.txt",
  "QR-SCANNER-LICENSE.txt"
];

function readLocalConfig() {
  const configPath = path.join(root, "data", "supabase-config.js");
  if (!existsSync(configPath)) return null;
  const source = readFileSync(configPath, "utf8");
  const getString = (name) => {
    const match = source.match(new RegExp(`\\b${name}\\s*:\\s*("(?:\\\\.|[^"\\\\])*")`));
    return match ? JSON.parse(match[1]) : "";
  };
  return { url: getString("url"), anonKey: getString("anonKey") };
}

function validateConfig(config) {
  if (!config.url || !config.anonKey) {
    throw new Error("Set SUPABASE_URL and SUPABASE_ANON_KEY, or configure data/supabase-config.js.");
  }
  const url = new URL(config.url);
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
    throw new Error("SUPABASE_URL must use HTTPS except for localhost development.");
  }
  if (/service[_-]?role|sb_secret_|secret/i.test(config.anonKey)) {
    throw new Error("A secret/service-role key is forbidden in the public site.");
  }
  if (!config.anonKey.startsWith("sb_publishable_")) {
    const payload = config.anonKey.split(".")[1];
    let role = "";
    try {
      role = JSON.parse(Buffer.from(payload || "", "base64url").toString("utf8")).role || "";
    } catch {
      role = "";
    }
    if (role !== "anon") {
      throw new Error("Use a Supabase publishable key or legacy anon JWT; service-role keys are not allowed.");
    }
  }
  return config;
}

function copy(sourceRelative, targetRelative) {
  const source = path.join(root, sourceRelative);
  const target = path.join(output, targetRelative);
  if (!existsSync(source)) throw new Error(`Required build input is missing: ${sourceRelative}`);
  mkdirSync(path.dirname(target), { recursive: true });
  copyFileSync(source, target);
}

await build({
  entryPoints: [path.join(root, "data", "motion.js")],
  bundle: true,
  minify: true,
  platform: "browser",
  target: ["es2020"],
  format: "iife",
  outfile: path.join(root, "assets", "vendor", "ecobinsmart-motion.js"),
  legalComments: "inline"
});

for (const [packageName, sourceName, licenseName] of [
  ["motion", "LICENSE.md", "MOTION-LICENSE.md"],
  ["framer-motion", "LICENSE.md", "FRAMER-MOTION-LICENSE.md"],
  ["motion-dom", "LICENSE.md", "MOTION-DOM-LICENSE.md"],
  ["motion-utils", "LICENSE.md", "MOTION-UTILS-LICENSE.md"],
  ["tslib", "LICENSE.txt", "TSLIB-LICENSE.txt"],
  ["lenis", "LICENSE", "LENIS-LICENSE.txt"]
]) {
  copyFileSync(
    path.join(root, "node_modules", packageName, sourceName),
    path.join(root, "assets", "vendor", licenseName)
  );
}

const envUrl = process.env.SUPABASE_URL?.trim() || "";
const envKey = process.env.SUPABASE_ANON_KEY?.trim() || "";
if (Boolean(envUrl) !== Boolean(envKey)) {
  throw new Error("Set both SUPABASE_URL and SUPABASE_ANON_KEY.");
}
const config = envUrl ? { url: envUrl, anonKey: envKey } : readLocalConfig();
if (!config && !allowUnconfigured) {
  throw new Error("Supabase config is required. Set Vercel environment variables or configure the local ignored file.");
}
if (config) validateConfig(config);

mkdirSync(output, { recursive: true });
copy("index.html", "index.html");
for (const file of dataFiles) copy(path.join("data", file), path.join("data", file));
for (const file of vendorFiles) copy(path.join("assets", "vendor", file), path.join("assets", "vendor", file));

const publicConfig = path.join(output, "data", "supabase-config.js");
if (config) {
  writeFileSync(
    publicConfig,
    `"use strict";\nwindow.ECOBINSMART_SUPABASE_CONFIG = ${JSON.stringify(config, null, 2)};\n`,
    "utf8"
  );
} else {
  rmSync(publicConfig, { force: true });
  const indexPath = path.join(output, "data", "index.html");
  const html = readFileSync(indexPath, "utf8")
    .replace(/^[ \t]*<script src="supabase-config\.js"><\/script>\r?\n/m, "");
  writeFileSync(indexPath, html, "utf8");
}

console.log(`Static site built in public-site (${config ? "Supabase public key configured" : "unconfigured demo bundle"}).`);
