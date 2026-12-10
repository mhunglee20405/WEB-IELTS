const fs = require("fs");
const path = require("path");

const rootDir = process.env.PREPARE_STANDALONE_ROOT
  ? path.resolve(process.env.PREPARE_STANDALONE_ROOT)
  : path.resolve(__dirname, "..");

const standaloneDir = path.join(rootDir, ".next", "standalone");

if (!fs.existsSync(standaloneDir)) {
  process.exit(0);
}

const publicDir = path.join(rootDir, "public");
const standalonePublicDir = path.join(standaloneDir, "public");
if (fs.existsSync(publicDir)) {
  fs.cpSync(publicDir, standalonePublicDir, { recursive: true, force: true });
}

const staticDir = path.join(rootDir, ".next", "static");
const standaloneStaticDir = path.join(standaloneDir, ".next", "static");
if (fs.existsSync(staticDir)) {
  fs.mkdirSync(path.dirname(standaloneStaticDir), { recursive: true });
  fs.cpSync(staticDir, standaloneStaticDir, { recursive: true, force: true });
}

const buildApiModePath = path.join(standaloneDir, ".build-api-mode");
const shouldPreserveExistingMode =
  process.env.npm_lifecycle_event === "start" &&
  !process.env.NEXT_PUBLIC_API_MODE &&
  fs.existsSync(buildApiModePath);

if (!shouldPreserveExistingMode) {
  const buildApiMode = (process.env.NEXT_PUBLIC_API_MODE || "live").trim();
  fs.writeFileSync(buildApiModePath, buildApiMode, "utf8");
}

console.log("[prepare-standalone] Synced standalone public and static assets.");
