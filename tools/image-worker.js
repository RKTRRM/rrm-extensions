// Runs the slow work (AVIF encoding and SVG tracing) off the page, so it stays responsive.
let avif;
async function toAvif({ image, quality }) {
  avif ??= import('../vendor/avif/avif_enc.js').then(m => m.default({ noInitialRun: true }));
  const encoder = await avif;
  const out = encoder.encode(new Uint8Array(image.data.buffer), image.width, image.height, {
    quality, qualityAlpha: -1, denoiseLevel: 0, tileColsLog2: 0, tileRowsLog2: 0, speed: 7, subsample: 1,
    chromaDeltaQ: false, sharpness: 0, tune: 0, enableSharpYUV: false, bitDepth: 8, lossless: false,
  });
  if (!out) throw new Error('AVIF encoding failed');
  return new Blob([out], { type: 'image/avif' });
}

// The image's real main colors, so logos keep their exact brand colors instead of an average.
// Also makes every pixel fully solid or fully see-through, which avoids faded edges.
function mainColors({ data }, max) {
  const buckets = new Map();
  let solid = 0, clear = false;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) { data.fill(0, i, i + 4); clear = true; continue; }
    data[i + 3] = 255;
    solid++;
    const key = (data[i] >> 3) << 10 | (data[i + 1] >> 3) << 5 | data[i + 2] >> 3;
    let b = buckets.get(key);
    if (!b) buckets.set(key, b = { n: 0, r: 0, g: 0, b: 0 });
    b.n++; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2];
  }
  const list = [...buckets.values()].filter(b => b.n >= solid * 0.001).sort((a, b) => b.n - a.n)
    .map(b => ({ r: Math.round(b.r / b.n), g: Math.round(b.g / b.n), b: Math.round(b.b / b.n), a: 255 }));
  const picked = [];
  // most common colors first, skipping near-duplicates; then allow closer shades if there is room
  for (const gap of [90, 60, 40]) {
    for (const c of list) {
      if (picked.length >= max) break;
      if (picked.every(p => Math.abs(p.r - c.r) + Math.abs(p.g - c.g) + Math.abs(p.b - c.b) >= gap)) picked.push(c);
    }
  }
  if (!picked.length && solid) picked.push({ r: 0, g: 0, b: 0, a: 255 });
  if (clear || !solid) picked.push({ r: 0, g: 0, b: 0, a: 0 });
  return picked;
}

async function toSvg({ image, colors, width, height }) {
  await import('../vendor/imagetracer/imagetracer.js');
  let svg = self.ImageTracer.imagedataToSVG(image, {
    pal: mainColors(image, colors), colorquantcycles: 1, pathomit: 8, ltres: 0.5, qtres: 0.5, roundcoords: 1, viewbox: true, strokewidth: 1,
  });
  svg = svg.replace(/<path [^>]*?opacity="0(?:\.0+)?"[^>]*?\/>/g, '') // see-through areas
    .replace('<svg ', `<svg width="${width}" height="${height}" `).replace(/ desc="[^"]*"/, '');
  return new Blob([svg], { type: 'image/svg+xml' });
}

self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ id: data.id, blob: await (data.kind === 'svg' ? toSvg(data) : toAvif(data)) });
  } catch (e) {
    self.postMessage({ id: data.id, error: String(e?.message || e) });
  }
};
