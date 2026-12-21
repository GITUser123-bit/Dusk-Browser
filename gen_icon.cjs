const sharp = require('sharp');
const { readPNG } = require('png-to-ico/lib/png.js');
const { imagesToIco } = require('png-to-ico');
const fs = require('fs');
const path = require('path');

const src = '../.cloud-attachments/b83db3eceac6c77efd6feba4e32516b779a57f4c0195523992b933a03f85bd3f.png';
const sizes = [16, 24, 32, 48, 64, 128, 256];

(async () => {
  // write scaled PNGs
  for (const s of sizes) {
    await sharp(src).resize(s, s, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' })
      .png().toFile(`build/icon-${s}.png`);
    console.log('wrote', s);
  }
  // 512 for icon.png
  await sharp(src).resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' })
    .png().toFile('build/icon.png');
  // assets copies
  fs.copyFileSync('build/icon-64.png', 'src/assets/dusk-64.png');
  fs.copyFileSync('build/icon-256.png', 'src/assets/dusk-256.png');
  console.log('copied assets');

  // build ico
  const images = [];
  for (const s of sizes) {
    const buf = await sharp(src).resize(s, s, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' }).png().toBuffer();
    const png = await readPNG(buf);
    images.push(png);
  }
  const ico = imagesToIco(images);
  fs.writeFileSync('build/icon.ico', ico);
  console.log('wrote icon.ico', ico.length);
})();
