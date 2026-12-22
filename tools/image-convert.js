// Image Converter: runs fully in the browser. Images are never uploaded.
import { makeZip, save, sizeText } from './shared.js';

const root = document.getElementById('p-imgconv');
const $ = s => root.querySelector(s);
const fileInput = $('#img-file'), drop = $('.drop'), format = $('#img-format'), quality = $('#img-quality');
const colors = $('#img-colors'), widthInput = $('#img-width');
const status = $('.tool-status'), results = $('.tool-results'), grid = $('.tool-grid'), zipBtn = $('.tool-zip');

const MAX_AREA = 50e6, TRACE_SIDE = 1200;
const FORMATS = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml' };
const QUALITY = { small: { canvas: 0.6, avif: 40 }, balanced: { canvas: 0.82, avif: 55 }, high: { canvas: 0.92, avif: 75 } };
let files = [], run = 0, images = [], urls = [];

class UserError extends Error {}

let worker, nextId = 0;
const jobs = new Map();
function inWorker(job) {
  if (!worker) {
    worker = new Worker(new URL('./image-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const j = jobs.get(data.id);
      jobs.delete(data.id);
      if (j) data.error ? j.reject(new Error(data.error)) : j.resolve(data.blob);
    };
    worker.onerror = e => { jobs.forEach(j => j.reject(new Error(e.message || 'worker failed'))); stopWorker(); };
  }
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    jobs.set(id, { resolve, reject });
    worker.postMessage({ id, ...job }, [job.image.data.buffer]);
  });
}
function stopWorker() {
  worker?.terminate();
  worker = null;
  jobs.forEach(j => j.reject(new Error('stopped')));
  jobs.clear();
}

function say(text, isError) {
  status.textContent = text;
  status.classList.toggle('err', !!isError);
}

function clearResults() {
  run++;
  if (jobs.size) stopWorker();
  urls.forEach(u => URL.revokeObjectURL(u));
  urls = [];
  images = [];
  grid.replaceChildren();
  results.hidden = true;
  zipBtn.hidden = true;
}

function pick(list) {
  const all = [...list];
  if (!all.length) return;
  clearResults();
  files = all.filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|avif|svg|gif|bmp)$/i.test(f.name));
  const skipped = all.length - files.length;
  $('.drop b').textContent = !files.length ? 'Choose images or drop them here' : files.length === 1 ? files[0].name : `${files.length} images chosen`;
  if (!files.length) return say('Those are not images. Choose JPG, PNG, WebP, AVIF, SVG, GIF or BMP files.', true);
  say('Ready. Click Convert.' + (skipped ? ` ${skipped} file${skipped === 1 ? ' was' : 's were'} skipped because ${skipped === 1 ? 'it is not an image' : 'they are not images'}.` : ''));
}

async function open(file) {
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
  const url = URL.createObjectURL(isSvg ? new Blob([file], { type: 'image/svg+xml' }) : file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new UserError(/\.hei[cf]$/i.test(file.name) ? 'iPhone HEIC photos are not supported. Export it as JPG first.' : 'This image is damaged or this browser cannot open it.');
  }
  return { img, isSvg, w: img.naturalWidth || 1000, h: img.naturalHeight || 1000, close: () => URL.revokeObjectURL(url) };
}

function draw(src, w, h, fill) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: !fill });
  if (!ctx) throw new UserError('This image is too large for this browser.');
  if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, w, h); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src.img, 0, 0, w, h);
  return { canvas, ctx };
}

async function convertOne(file, o) {
  const src = await open(file);
  try {
    if (src.isSvg && o.ext === 'svg') throw new UserError('This is already an SVG.');
    // photos are never enlarged; an SVG can be drawn at any size
    let w = o.width ? (src.isSvg ? o.width : Math.min(o.width, src.w)) : src.w;
    let h = Math.max(1, Math.round(w * src.h / src.w));
    if (w * h > MAX_AREA) {
      const s = Math.sqrt(MAX_AREA / (w * h));
      w = Math.floor(w * s);
      h = Math.max(1, Math.floor(h * s));
    }
    if (o.ext === 'svg') {
      // small logos are enlarged first, which gives smoother curves
      const s = Math.min(6, TRACE_SIDE / Math.max(w, h)), tw = Math.max(1, Math.round(w * s)), th = Math.max(1, Math.round(h * s));
      const image = draw(src, tw, th).ctx.getImageData(0, 0, tw, th);
      return { w, h, blob: await inWorker({ kind: 'svg', image, colors: o.colors, width: w, height: h }) };
    }
    if (o.ext === 'avif') {
      const image = draw(src, w, h).ctx.getImageData(0, 0, w, h);
      return { w, h, blob: await inWorker({ kind: 'avif', image, quality: o.quality.avif }) };
    }
    const { canvas } = draw(src, w, h, o.ext === 'jpg' ? '#fff' : null); // JPG has no transparency
    const blob = await new Promise(done => canvas.toBlob(done, FORMATS[o.ext], o.quality.canvas));
    if (!blob) throw new UserError('This image is too large for this browser.');
    if (blob.type !== FORMATS[o.ext]) throw new UserError(`This browser cannot save ${o.ext.toUpperCase()}. Use Chrome or Edge.`);
    return { w, h, blob };
  } finally {
    src.close();
  }
}

function addCard(file, img, error) {
  const card = document.createElement('figure');
  const cap = document.createElement('figcaption');
  if (error) {
    card.className = 'bad';
    cap.textContent = `${file.name}: ${error}`;
    card.append(cap);
  } else {
    const url = URL.createObjectURL(img.blob);
    urls.push(url);
    const pic = document.createElement('img');
    pic.src = url;
    pic.alt = img.name;
    const change = Math.round((img.blob.size / file.size - 1) * 100);
    const name = document.createElement('span');
    name.textContent = img.name;
    const info = document.createElement('small');
    info.textContent = `${img.w} × ${img.h} · ${sizeText(file.size)} → ${sizeText(img.blob.size)}` + (change && change < 1000 ? ` (${change > 0 ? '+' : ''}${change}%)` : '');
    cap.append(name, info);
    const link = document.createElement('a');
    link.href = url;
    link.download = img.name;
    link.textContent = 'Download';
    link.setAttribute('aria-label', `Download ${img.name}`);
    card.append(pic, cap, link);
  }
  grid.append(card);
  results.hidden = false;
}

async function convert() {
  if (!files.length) return say('Choose an image first.', true);
  const width = widthInput.value.trim();
  if (width && !(/^\d+$/.test(width) && +width >= 1 && +width <= 10000)) return say('Enter a width from 1 to 10000, or leave it empty.', true);
  clearResults();
  const me = run, list = files, used = new Set();
  const o = { ext: format.value, quality: QUALITY[quality.value], colors: +colors.value, width: +width || 0 };
  let failed = 0;
  for (const [i, file] of list.entries()) {
    say(`Converting ${file.name} (${i + 1} of ${list.length})…`);
    try {
      const out = await convertOne(file, o);
      if (me !== run) return;
      const base = file.name.replace(/\.[^.]+$/, '');
      let name = `${base}.${o.ext}`;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}-${n}.${o.ext}`;
      used.add(name.toLowerCase());
      const img = { ...out, name };
      images.push(img);
      addCard(file, img);
    } catch (e) {
      if (me !== run) return;
      failed++;
      if (!(e instanceof UserError)) console.error(e);
      addCard(file, null, e instanceof UserError ? e.message : 'could not be converted. Try a smaller width.');
    }
    zipBtn.hidden = images.length < 2;
  }
  say(`Done. ${images.length} image${images.length === 1 ? '' : 's'} ready.` + (failed ? ` ${failed} could not be converted.` : ''), !images.length);
}

function showOptions() {
  const f = format.value;
  $('.opt-quality').hidden = f === 'png' || f === 'svg'; // PNG keeps full quality, SVG uses colors
  $('.opt-colors').hidden = f !== 'svg';
  $('.svg-note').hidden = f !== 'svg';
}

format.addEventListener('change', showOptions);
fileInput.addEventListener('change', () => { pick(fileInput.files); fileInput.value = ''; });
$('form').addEventListener('submit', e => { e.preventDefault(); convert(); });
zipBtn.addEventListener('click', async () => {
  const url = URL.createObjectURL(await makeZip(images));
  save(url, `images-${format.value}.zip`);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
});
for (const type of ['dragover', 'dragleave', 'drop']) {
  root.addEventListener(type, e => {
    e.preventDefault();
    drop.classList.toggle('over', type === 'dragover');
    if (type === 'drop') pick(e.dataTransfer.files);
  });
}
showOptions();
