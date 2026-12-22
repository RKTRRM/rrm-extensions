// PDF to Image: runs fully in the browser. The PDF is never uploaded.
import { makeZip, save } from './shared.js';

const root = document.getElementById('p-pdfimg');
const $ = s => root.querySelector(s);
const fileInput = $('#pdf-file'), drop = $('.drop'), form = $('.tool-form'), pagesInput = $('#pdf-pages');
const status = $('.tool-status'), results = $('.tool-results'), grid = $('.tool-grid'), zipBtn = $('.tool-zip');

const LIB = new URL('../vendor/pdfjs/', import.meta.url).href;
const MAX_SIDE = 16000, MAX_AREA = 100e6; // browsers fail silently on bigger canvases
let file = null, run = 0, images = [], urls = [];

let libPromise;
function loadLib() {
  libPromise ??= import(LIB + 'pdf.min.mjs').then(lib => {
    lib.GlobalWorkerOptions.workerSrc = LIB + 'pdf.worker.min.mjs';
    return lib;
  }).catch(e => { libPromise = null; throw e; });
  return libPromise;
}

function say(text, isError) {
  status.textContent = text;
  status.classList.toggle('err', !!isError);
}

function clearResults() {
  run++; // stops a conversion that is still going
  urls.forEach(u => URL.revokeObjectURL(u));
  urls = [];
  images = [];
  grid.replaceChildren();
  results.hidden = true;
}

function pick(f) {
  if (!f) return;
  clearResults();
  if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) {
    file = null;
    $('.drop b').textContent = 'Choose a PDF or drop it here';
    return say('That is not a PDF. Choose a .pdf file.', true);
  }
  file = f;
  $('.drop b').textContent = f.name;
  say('Ready. Click Convert.');
}

// "1-3, 5" -> [1, 2, 3, 5]. Empty means every page.
function parsePages(text, total) {
  if (!text.trim()) return Array.from({ length: total }, (_, i) => i + 1);
  const set = new Set();
  for (const part of text.split(',').map(s => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) throw new UserError(`"${part}" is not a page. Use a format like 1-3, 5.`);
    const from = +m[1], to = +(m[2] ?? m[1]);
    if (from < 1 || to < from || to > total) throw new UserError(`"${part}" is outside this PDF. It has ${total} page${total === 1 ? '' : 's'}.`);
    for (let i = from; i <= to; i++) set.add(i);
  }
  if (!set.size) throw new UserError('Enter page numbers like 1-3, 5, or leave it empty for all pages.');
  return [...set].sort((a, b) => a - b);
}

class UserError extends Error {}

function addCard(img) {
  const url = URL.createObjectURL(img.blob);
  urls.push(url);
  const card = document.createElement('figure');
  const pic = document.createElement('img');
  pic.src = url;
  pic.alt = `Page ${img.page}`;
  const cap = document.createElement('figcaption');
  cap.textContent = `Page ${img.page} · ${img.w} × ${img.h}`;
  const link = document.createElement('a');
  link.href = url;
  link.download = img.name;
  link.textContent = 'Download';
  link.setAttribute('aria-label', `Download page ${img.page}`);
  card.append(pic, cap, link);
  grid.append(card);
}

async function convert() {
  if (!file) return say('Choose a PDF first.', true);
  clearResults();
  const me = run, source = file;
  const type = $('#pdf-format').value, ext = type === 'image/png' ? 'png' : 'jpg';
  const dpi = +$('#pdf-size').value, range = pagesInput.value;
  let task, shrunk = 0;
  try {
    say('Opening the PDF…');
    const lib = await loadLib();
    const data = new Uint8Array(await source.arrayBuffer());
    if (me !== run) return;
    task = lib.getDocument({
      data, cMapUrl: LIB + 'cmaps/', cMapPacked: true, standardFontDataUrl: LIB + 'standard_fonts/',
      wasmUrl: LIB + 'wasm/', iccUrl: LIB + 'iccs/',
    });
    const doc = await task.promise;
    const pages = parsePages(range, doc.numPages);
    const base = source.name.replace(/\.pdf$/i, ''), pad = String(doc.numPages).length;
    for (const [i, n] of pages.entries()) {
      if (me !== run) return;
      say(`Converting page ${n} (${i + 1} of ${pages.length})…`);
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      let scale = dpi / 72;
      const limit = Math.min(MAX_SIDE / Math.max(size.width, size.height), Math.sqrt(MAX_AREA / (size.width * size.height)));
      if (scale > limit) { scale = limit; shrunk++; }
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      await page.render({ canvas, viewport }).promise;
      const blob = await new Promise(done => canvas.toBlob(done, type, 0.92));
      const w = canvas.width, h = canvas.height;
      canvas.width = canvas.height = 0; // frees the memory now
      page.cleanup();
      if (me !== run) return;
      if (!blob) throw new UserError(`Page ${n} is too large for this browser. Choose a smaller size.`);
      const img = { page: n, w, h, blob, name: `${base}-page-${String(n).padStart(pad, '0')}.${ext}` };
      images.push(img);
      addCard(img);
      results.hidden = false;
      zipBtn.hidden = images.length < 2;
    }
    say(`Done. ${images.length} image${images.length === 1 ? '' : 's'} ready.` + (shrunk ? ` ${shrunk} very large page${shrunk === 1 ? ' was' : 's were'} made smaller to fit the browser limit.` : ''));
  } catch (e) {
    if (me !== run) return;
    console.error(e);
    say(e instanceof UserError ? e.message
      : e?.name === 'PasswordException' ? 'This PDF has a password. Save a copy without the password, then try again.'
      : e?.name === 'InvalidPDFException' ? 'This file is damaged or is not a real PDF.'
      : location.protocol === 'file:' ? 'This tool only works on the live site, not from a file on your computer.'
      : 'Could not convert this PDF. Reload the page and try again.', true);
  } finally {
    task?.destroy();
  }
}

fileInput.addEventListener('change', () => { pick(fileInput.files[0]); fileInput.value = ''; });
form.addEventListener('submit', e => { e.preventDefault(); convert(); });
zipBtn.addEventListener('click', async () => {
  const url = URL.createObjectURL(await makeZip(images));
  save(url, images[0].name.replace(/-page-\d+\.\w+$/, '') + '-images.zip');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
});
for (const type of ['dragover', 'dragleave', 'drop']) {
  root.addEventListener(type, e => {
    e.preventDefault();
    drop.classList.toggle('over', type === 'dragover');
    if (type === 'drop') pick(e.dataTransfer.files[0]);
  });
}
