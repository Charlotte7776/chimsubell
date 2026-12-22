import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

// Packaging only: preserve the user-selected F artwork; resize for launcher formats.
const [source, output, moduleRoot] = process.argv.slice(2);
if (!source || !output || !moduleRoot) {
  throw new Error('Usage: node scripts/build-pwa-icons.mjs <selected-F.png> <public/icons> <bundled-node_modules>');
}
const require = createRequire(resolve(moduleRoot, 'sharp/package.json'));
const sharp = require('sharp');
const input = resolve(source), directory = resolve(output);
const metadata = await sharp(input).metadata();
if (!metadata.width || metadata.width !== metadata.height) throw new Error('A square source icon is required');
await mkdir(directory, { recursive: true });
for (const size of [192, 512, 180]) {
  const name = size === 180 ? 'rainpath-f-apple-180.png' : `rainpath-f-${size}.png`;
  await sharp(input).resize(size, size, { kernel: 'lanczos3' }).png().toFile(resolve(directory, name));
}
// Android may crop to a circle. Padding is separate from the unchanged regular icon.
const { data: corner } = await sharp(input).extract({ left: 0, top: 0, width: 1, height: 1 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const background = { r: corner[0], g: corner[1], b: corner[2], alpha: 1 };
const maskable = resolve(directory, 'rainpath-f-maskable-512.png');
await sharp(input).resize(352, 352, { kernel: 'lanczos3' })
  .extend({ top: 80, bottom: 80, left: 80, right: 80, background }).png().toFile(maskable);
const { data, info } = await sharp(maskable).removeAlpha().raw().toBuffer({ resolveWithObject: true });
let maxWhiteRadius = 0;
for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
  const i = (y * info.width + x) * info.channels;
  if (data[i] > 220 && data[i + 1] > 220 && data[i + 2] > 220) {
    maxWhiteRadius = Math.max(maxWhiteRadius, Math.hypot(x - 255.5, y - 255.5));
  }
}
if (maxWhiteRadius > 204.8) throw new Error('Foreground leaves the maskable safe circle');
console.log(JSON.stringify({ files: 4, sourceSize: metadata.width, maskableForegroundRadius: maxWhiteRadius, safeCircleRadius: 204.8 }));
