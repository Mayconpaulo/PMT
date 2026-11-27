import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const publicImagesDir = path.resolve('public/images');
const publicModelsDir = path.resolve('public/models');
fs.mkdirSync(publicImagesDir, { recursive: true });
fs.mkdirSync(publicModelsDir, { recursive: true });

const vehicles = [
  { src: 'src/assets/images/vtr_5ton_1795806433906.jpg', dest: 'public/images/cat-5ton.png' },
  { src: 'src/assets/images/vtr_marrua_1795806434451.jpg', dest: 'public/images/cat-marrua.png' },
  { src: 'src/assets/images/vtr_civil_1795806435731.jpg', dest: 'public/images/cat-civil.png' },
  { src: 'src/assets/images/vtr_apoio_1795806437144.jpg', dest: 'public/images/cat-apoio.png' },
];

async function makeTransparentVehiclePng(srcPath, destPath) {
  const { data, info } = await sharp(srcPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const rgba = new Uint8Array(data);
  const visited = new Uint8Array(width * height);
  const isBg = new Uint8Array(width * height);

  // BFS flood-fill from image edges to detect outer studio white/light-gray backdrop
  // Preserves internal bright details (headlights, glass reflections)
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const isBackgroundCandidate = (idx) => {
    const o = idx * 4;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max - min;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    // Neutral white or light-gray studio floor shadow on pure white backdrop
    return luma >= 176 && sat <= 18;
  };

  const enqueue = (x, y) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    if (isBackgroundCandidate(idx)) {
      visited[idx] = 1;
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) enqueue(x - 1, y);
    if (x < width - 1) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y < height - 1) enqueue(x, y + 1);
  }

  // Also clear isolated pure-white interior gaps under chassis/between wheels & cab mirrors
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (isBg[idx]) continue;
      const o = idx * 4;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luma >= 246 && sat <= 8) {
        isBg[idx] = 1;
      }
    }
  }

  // Apply transparency and anti-aliased edge decontamination (removes white fringe on dark UI)
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    if (isBg[i]) {
      rgba[o] = 0;
      rgba[o + 1] = 0;
      rgba[o + 2] = 0;
      rgba[o + 3] = 0;
    }
  }

  // Smooth 2px boundary feather + decontaminate white halo on edge pixels
  const alphaCopy = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) alphaCopy[i] = rgba[i * 4 + 3];

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (alphaCopy[idx] === 0) continue;
      let bgNeighbors = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (alphaCopy[(y + dy) * width + (x + dx)] === 0) bgNeighbors++;
        }
      }
      if (bgNeighbors > 0) {
        const o = idx * 4;
        const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        if (luma > 180 && sat < 26) {
          // Soft edge pixel blended with white studio backdrop -> convert to clean partial alpha
          const alphaFrac = Math.max(0, Math.min(1, (242 - luma) / 95));
          rgba[o + 3] = Math.round(alphaFrac * 255);
          // Darken edge slightly to remove residual white matte
          rgba[o] = Math.max(0, Math.round(r * 0.55));
          rgba[o + 1] = Math.max(0, Math.round(g * 0.55));
          rgba[o + 2] = Math.max(0, Math.round(b * 0.55));
        } else if (bgNeighbors >= 4) {
          rgba[o + 3] = Math.round(255 * 0.85);
        }
      }
    }
  }

  // Find tight bounding box of opaque vehicle pixels
  let minX = width, minY = height, maxX = 0, maxY = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] > 40) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const cropW = Math.max(1, maxX - minX + 1);
  const cropH = Math.max(1, maxY - minY + 1);

  const croppedVehicle = await sharp(Buffer.from(rgba), {
    raw: { width, height, channels },
  })
    .extract({ left: minX, top: minY, width: cropW, height: cropH })
    .resize({ width: 700, height: 430, fit: 'inside', withoutEnlargement: false })
    .png()
    .toBuffer({ resolveWithObject: true });

  const outW = 800;
  const outH = 540;
  const vehW = croppedVehicle.info.width;
  const vehH = croppedVehicle.info.height;
  const left = Math.round((outW - vehW) / 2);
  const top = Math.round((outH - vehH) / 2) - 10;
  const shadowCy = top + vehH - 12;
  const shadowRx = Math.round(vehW * 0.44);
  const shadowRy = Math.round(vehH * 0.085);

  // Soft elliptical dark alpha contact shadow beneath tires (true RGBA transparency)
  const shadowSvg = Buffer.from(`
    <svg width="${outW}" height="${outH}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="tireShadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.58" />
          <stop offset="55%" stop-color="#000000" stop-opacity="0.28" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="${outW / 2}" cy="${shadowCy}" rx="${shadowRx}" ry="${shadowRy}" fill="url(#tireShadow)" />
    </svg>
  `);

  await sharp({
    create: {
      width: outW,
      height: outH,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([
      { input: shadowSvg, top: 0, left: 0 },
      { input: croppedVehicle.data, top, left },
    ])
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toFile(destPath);

  console.log(`Generated transparent RGBA PNG: ${destPath} (${outW}x${outH})`);
}

async function generatePwaIcons() {
  // Minimalist, geometric, institutional PMT monogram SVG (dark graphite + muted olive emblem)
  const makeIconSvg = (size, padRatio = 0.08, rounded = true) => {
    const pad = Math.round(size * padRatio);
    const inner = size - pad * 2;
    const rx = rounded ? Math.round(size * 0.18) : 0;
    const stroke = Math.max(4, Math.round(size * 0.025));
    return Buffer.from(`
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
        <rect width="${size}" height="${size}" rx="${rx}" fill="#111417"/>
        <rect x="${pad}" y="${pad}" width="${inner}" height="${inner}" rx="${Math.round(inner * 0.16)}" fill="#181C20" stroke="#4D5D3B" stroke-width="${stroke}"/>
        <g transform="translate(${size / 2}, ${size / 2})">
          <path d="M ${-inner * 0.28} ${-inner * 0.12} L 0 ${-inner * 0.28} L ${inner * 0.28} ${-inner * 0.12} L ${inner * 0.28} ${inner * 0.14} L 0 ${inner * 0.28} L ${-inner * 0.28} ${inner * 0.14} Z" fill="none" stroke="#6B7F52" stroke-width="${stroke * 1.15}" stroke-linejoin="round"/>
          <text x="0" y="${Math.round(size * 0.055)}" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="${Math.round(inner * 0.23)}" letter-spacing="${Math.round(size * 0.015)}" fill="#F3F5F7">PMT</text>
        </g>
      </svg>
    `);
  };

  fs.writeFileSync('public/icon.svg', makeIconSvg(512, 0.06, true));
  await sharp(makeIconSvg(192, 0.06, true)).png().toFile('public/pwa-192x192.png');
  await sharp(makeIconSvg(512, 0.06, true)).png().toFile('public/pwa-512x512.png');
  // Maskable icon with full-bleed background & 15% safe-zone padding
  await sharp(makeIconSvg(512, 0.16, false)).png().toFile('public/pwa-maskable-512x512.png');
  await sharp(makeIconSvg(180, 0.06, false)).png().toFile('public/apple-touch-icon.png');
  console.log('Generated PWA icons in public/');
}

async function main() {
  for (const v of vehicles) {
    await makeTransparentVehiclePng(v.src, v.dest);
  }
  await generatePwaIcons();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
