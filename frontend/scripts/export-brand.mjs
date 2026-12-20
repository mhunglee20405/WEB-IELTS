// Run with node scripts/export-brand.mjs after replacing the official public/brand SVGs.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const path = (name) => fileURLToPath(new URL("../" + name, import.meta.url));
const mark = await readFile(path("public/brand/monogram-white.svg"), "utf8");
const square = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <rect width="100" height="100" fill="#000"/>
  ${mark.trim().replace(/width="[^"]+" height="[^"]+"/, 'x="21" width="58" height="100" preserveAspectRatio="xMidYMid meet"')}
</svg>
`;
await writeFile(path("src/app/icon.svg"), square);
for (const size of [180, 192, 512]) {
  const file = size === 180 ? "src/app/apple-icon.png" : `public/icons/icon-${size}.png`;
  await sharp(Buffer.from(square), { density: 576 }).resize(size).removeAlpha().png().toFile(path(file));
}

const logo = await sharp(path("public/brand/full-slogan-white.svg")).resize(440).png().toBuffer();
await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#000" } })
  .composite([{ input: logo, gravity: "centre" }])
  .png().toFile(path("public/icons/og-image.png"));

// Email clients often block remote images and SVG. Embed a 2x PNG via CID.
await sharp(path("public/brand/main-black.svg")).resize(320).flatten({ background: "#fff" })
  .png().toFile(path("../Backend/src/modules/mail/rise-logo.png"));
