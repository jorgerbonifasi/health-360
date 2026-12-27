// Generates the home-screen icons into public/. Needs `sharp` (not a project dependency):
//   NODE_PATH=/path/to/a/node_modules node scripts/icons.mjs   (or `npm i --no-save sharp`)
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const sharp = require("sharp");

// Running shoe, drawn on a 100x100 grid and centred on (51,52). Same dark tile and lime as Habit Tracker.
const shoe = `<path d="M14 46 L14 64 H86 C88 64 88 60 85 57 C78 51 68 50 60 45 C54 41 52 36 49 31 L32 31 C31 38 26 45 14 46 Z" fill="#a3e635"/>
<rect x="12" y="64" width="78" height="9" rx="4.5" fill="#e6e8e0"/>
<path d="M43 38 L50 45 M51 41 L58 48" fill="none" stroke="#0b0d10" stroke-width="3" stroke-linecap="round"/>`;
const svg = (scale) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<rect width="512" height="512" fill="#0b0d10"/>
<g transform="translate(256 256) scale(${5.12 * scale}) translate(-51 -52)">${shoe}</g></svg>`;

writeFileSync("public/favicon.svg", svg(1).replace('<rect width="512" height="512" fill="#0b0d10"/>', '<rect width="512" height="512" rx="112" fill="#0b0d10"/>'));
for (const [name, size, scale] of [["icon-192.png", 192, 1], ["icon-512.png", 512, 1], ["icon-maskable-512.png", 512, 0.72], ["apple-touch-icon.png", 180, 0.9]])
  await sharp(Buffer.from(svg(scale))).resize(size, size).png().toFile("public/" + name);
