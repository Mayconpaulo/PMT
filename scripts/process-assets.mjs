import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const publicImagesDir = path.resolve('public/images');
const publicModelsDir = path.resolve('public/models');
fs.mkdirSync(publicImagesDir, { recursive: true });
fs.mkdirSync(publicModelsDir, { recursive: true });

const vehicles = [
  {
    src: 'src/assets/images/vtr_5ton_atego_1795835817499.jpg',
    dest: 'public/images/cat-5ton.png',
    upperBgLuma: 226,
    floorZoneRatio: 0.72,
    floorBgLuma: 120,
    interiorHoleMinArea: 140,
  },
  {
    src: 'src/assets/images/vtr_agrale_marrua_1795835818938.jpg',
    dest: 'public/images/cat-marrua.png',
    upperBgLuma: 226,
    floorZoneRatio: 0.71,
    floorBgLuma: 120,
    interiorHoleMinArea: 120,
  },
  {
    src: 'src/assets/images/vtr_civil_admin_1795835819803.jpg',
    dest: 'public/images/cat-civil.png',
    upperBgLuma: 243,
    floorZoneRatio: 0.65,
    floorBgLuma: 112,
    interiorHoleMinArea: 320,
  },
  {
    src: 'src/assets/images/vtr_apoio_manutencao_1795835821549.jpg',
    dest: 'public/images/cat-apoio.png',
    upperBgLuma: 226,
    floorZoneRatio: 0.73,
    floorBgLuma: 92,
    interiorHoleMinArea: 90,
  },
];

async function makeTransparentVehiclePng({
  src,
  dest,
  upperBgLuma,
  floorZoneRatio,
  floorBgLuma,
  interiorHoleMinArea,
}) {
  const { data, info } = await sharp(src)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const totalPixels = width * height;
  const rgba = new Uint8Array(data);
  const visited = new Uint8Array(totalPixels);
  const isBg = new Uint8Array(totalPixels);

  const floorStartY = Math.round(height * floorZoneRatio);

  const getLumaSat = (idx) => {
    const o = idx * 4;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    return {
      r,
      g,
      b,
      sat: max - min,
      luma: 0.299 * r + 0.587 * g + 0.114 * b,
    };
  };

  // 1. Zone-aware BFS flood-fill from outer edges:
  // - Upper zone preserves bright metallic reflections on hoods/chrome (only cuts pure studio white)
  // - Floor zone cleanly removes original studio floor cast shadows while preserving dark rubber tires
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  const isOuterBgCandidate = (idx, y) => {
    const { luma, sat } = getLumaSat(idx);
    if (y >= floorStartY) {
      return luma >= floorBgLuma && sat <= 11;
    }
    return luma >= upperBgLuma && sat <= 12;
  };

  const enqueue = (x, y) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    if (isOuterBgCandidate(idx, y)) {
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

  // 2. Remove enclosed pure-white studio cutouts (inside roof rack, bullbar, mirror arms, under-chassis gaps)
  const holeVisited = new Uint8Array(totalPixels);
  const compQueue = new Int32Array(totalPixels);

  const isPureWhiteHole = (idx) => {
    if (isBg[idx]) return false;
    const { luma, sat } = getLumaSat(idx);
    return luma >= 242 && sat <= 8;
  };

  for (let i = 0; i < totalPixels; i++) {
    if (holeVisited[i] || !isPureWhiteHole(i)) continue;
    let cHead = 0;
    let cTail = 0;
    holeVisited[i] = 1;
    compQueue[cTail++] = i;

    while (cHead < cTail) {
      const idx = compQueue[cHead++];
      const x = idx % width;
      const y = (idx - x) / width;
      if (x > 0) {
        const n = idx - 1;
        if (!holeVisited[n] && isPureWhiteHole(n)) {
          holeVisited[n] = 1;
          compQueue[cTail++] = n;
        }
      }
      if (x < width - 1) {
        const n = idx + 1;
        if (!holeVisited[n] && isPureWhiteHole(n)) {
          holeVisited[n] = 1;
          compQueue[cTail++] = n;
        }
      }
      if (y > 0) {
        const n = idx - width;
        if (!holeVisited[n] && isPureWhiteHole(n)) {
          holeVisited[n] = 1;
          compQueue[cTail++] = n;
        }
      }
      if (y < height - 1) {
        const n = idx + width;
        if (!holeVisited[n] && isPureWhiteHole(n)) {
          holeVisited[n] = 1;
          compQueue[cTail++] = n;
        }
      }
    }

    if (cTail >= interiorHoleMinArea) {
      for (let k = 0; k < cTail; k++) {
        isBg[compQueue[k]] = 1;
      }
    }
  }

  // 3. Apply transparent alpha to all background pixels
  for (let i = 0; i < totalPixels; i++) {
    if (isBg[i]) {
      const o = i * 4;
      rgba[o] = 0;
      rgba[o + 1] = 0;
      rgba[o + 2] = 0;
      rgba[o + 3] = 0;
    }
  }

  // 4. Two-pass anti-aliased edge decontamination (zero white fringe on dark graphite UI)
  for (let pass = 0; pass < 2; pass++) {
    const alphaSnap = new Uint8Array(totalPixels);
    for (let i = 0; i < totalPixels; i++) alphaSnap[i] = rgba[i * 4 + 3];

    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x;
        if (alphaSnap[idx] === 0) continue;

        let transparentNeighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (alphaSnap[(y + dy) * width + (x + dx)] < 32) {
              transparentNeighbors++;
            }
          }
        }

        if (transparentNeighbors > 0) {
          const o = idx * 4;
          const r = rgba[o];
          const g = rgba[o + 1];
          const b = rgba[o + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const sat = Math.max(r, g, b) - Math.min(r, g, b);

          if (y >= floorStartY && luma > 92 && sat < 14) {
            // Soften residual floor-shadow edge pixels under tires
            const alphaFrac = Math.max(0, Math.min(1, (145 - luma) / 55));
            rgba[o + 3] = Math.min(rgba[o + 3], Math.round(alphaFrac * 180));
            rgba[o] = Math.round(r * 0.4);
            rgba[o + 1] = Math.round(g * 0.4);
            rgba[o + 2] = Math.round(b * 0.4);
          } else if (luma > 185 && sat < 22) {
            const alphaFrac = Math.max(0, Math.min(1, (246 - luma) / 72));
            rgba[o + 3] = Math.min(rgba[o + 3], Math.round(alphaFrac * (pass === 0 ? 235 : 210)));
            const bgFactor = 1 - alphaFrac;
            if (alphaFrac > 0.12) {
              rgba[o] = Math.max(0, Math.min(255, Math.round((r - 255 * bgFactor) / alphaFrac)));
              rgba[o + 1] = Math.max(0, Math.min(255, Math.round((g - 255 * bgFactor) / alphaFrac)));
              rgba[o + 2] = Math.max(0, Math.min(255, Math.round((b - 255 * bgFactor) / alphaFrac)));
            }
          } else if (pass === 0 && transparentNeighbors >= 4) {
            rgba[o + 3] = Math.round(rgba[o + 3] * 0.85);
          }
        }
      }
    }
  }

  // 4b. Remove any tiny disconnected floor-shadow specks (keep only the connected vehicle silhouette)
  const fgVisited = new Uint8Array(totalPixels);
  const fgQueue = new Int32Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    if (fgVisited[i] || rgba[i * 4 + 3] === 0) continue;
    let fHead = 0;
    let fTail = 0;
    fgVisited[i] = 1;
    fgQueue[fTail++] = i;
    while (fHead < fTail) {
      const idx = fgQueue[fHead++];
      const x = idx % width;
      const y = (idx - x) / width;
      if (x > 0 && !fgVisited[idx - 1] && rgba[(idx - 1) * 4 + 3] > 0) {
        fgVisited[idx - 1] = 1;
        fgQueue[fTail++] = idx - 1;
      }
      if (x < width - 1 && !fgVisited[idx + 1] && rgba[(idx + 1) * 4 + 3] > 0) {
        fgVisited[idx + 1] = 1;
        fgQueue[fTail++] = idx + 1;
      }
      if (y > 0 && !fgVisited[idx - width] && rgba[(idx - width) * 4 + 3] > 0) {
        fgVisited[idx - width] = 1;
        fgQueue[fTail++] = idx - width;
      }
      if (y < height - 1 && !fgVisited[idx + width] && rgba[(idx + width) * 4 + 3] > 0) {
        fgVisited[idx + width] = 1;
        fgQueue[fTail++] = idx + width;
      }
    }
    if (fTail < 2000) {
      for (let k = 0; k < fTail; k++) {
        const o = fgQueue[k] * 4;
        rgba[o] = 0;
        rgba[o + 1] = 0;
        rgba[o + 2] = 0;
        rgba[o + 3] = 0;
      }
    }
  }

  // 5. Tight bounding box of opaque vehicle
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] > 64) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const cropW = Math.max(1, maxX - minX + 1);
  const cropH = Math.max(1, maxY - minY + 1);

  const outW = 1080;
  const outH = 720;

  const croppedVehicle = await sharp(Buffer.from(rgba), {
    raw: { width, height, channels },
  })
    .extract({ left: minX, top: minY, width: cropW, height: cropH })
    .resize({ width: 954, height: 580, fit: 'inside', withoutEnlargement: false })
    .png()
    .toBuffer({ resolveWithObject: true });

  const vehW = croppedVehicle.info.width;
  const vehH = croppedVehicle.info.height;
  const left = Math.round((outW - vehW) / 2);
  const top = Math.round((outH - vehH) / 2) - 16;

  // Dual-layer realistic soft ground contact shadow directly below tires (pure alpha channel)
  const shadowBaseY = top + vehH - 14;
  const centerX = outW / 2;
  const outerRx = Math.round(vehW * 0.45);
  const outerRy = Math.round(vehH * 0.085);
  const coreRx = Math.round(vehW * 0.36);
  const coreRy = Math.round(vehH * 0.044);

  const shadowSvg = Buffer.from(`
    <svg width="${outW}" height="${outH}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="ambientGroundShadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.52" />
          <stop offset="50%" stop-color="#000000" stop-opacity="0.26" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="tireContactShadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.72" />
          <stop offset="55%" stop-color="#000000" stop-opacity="0.32" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0" />
        </radialGradient>
      </defs>
      <g transform="rotate(-3.2 ${centerX} ${shadowBaseY})">
        <ellipse cx="${centerX + 6}" cy="${shadowBaseY}" rx="${outerRx}" ry="${outerRy}" fill="url(#ambientGroundShadow)" />
        <ellipse cx="${centerX - 8}" cy="${shadowBaseY + 4}" rx="${coreRx}" ry="${coreRy}" fill="url(#tireContactShadow)" />
      </g>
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
    .png({ compressionLevel: 9, adaptiveFiltering: true, palette: false })
    .toFile(dest);

  const stat = fs.statSync(dest);
  const meta = await sharp(dest).metadata();
  console.log(
    `Generated ${dest}: ${meta.width}x${meta.height}, channels=${meta.channels}, hasAlpha=${meta.hasAlpha}, size=${Math.round(
      stat.size / 1024
    )}KB`
  );
}

async function main() {
  for (const v of vehicles) {
    await makeTransparentVehiclePng(v);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
