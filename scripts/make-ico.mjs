import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const buildDir = path.resolve('build');
const source = path.join(buildDir, 'icon.png');
const sizes = [256, 128, 64, 48, 32, 16];
const tmpDir = path.join(buildDir, '.ico-tmp');
fs.mkdirSync(tmpDir, { recursive: true });
const files = [];
for (const size of sizes) {
  const out = path.join(tmpDir, `icon-${size}.png`);
  await sharp(source).resize(size, size).png().toFile(out);
  files.push(out);
}
const ico = await pngToIco(images => images, files).catch(async () => {
  // png-to-ico v3: default export takes file paths
  const mod = await import('png-to-ico');
  const fn = mod.default;
  return fn(files);
});
const buf = Buffer.isBuffer(ico) ? ico : await ico;
fs.writeFileSync(path.join(buildDir, 'icon.ico'), buf);
fs.rmSync(tmpDir, { recursive: true, force: true });
console.log('wrote build/icon.ico', buf.length, 'bytes, count=', buf.readUInt16LE(4));
