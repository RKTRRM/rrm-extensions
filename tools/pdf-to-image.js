// PDF to Image: runs fully in the browser. The PDF is never uploaded.
const root = document.getElementById('p-pdfimg');
const $ = s => root.querySelector(s);
const fileInput = $('#pdf-file'), drop = $('.drop'), form = $('.pdf-form'), pagesInput = $('#pdf-pages');
const status = $('.pdf-status'), results = $('.pdf-results'), grid = $('.pdf-grid'), zipBtn = $('.pdf-zip');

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

function save(url, name) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}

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

// Minimal zip writer. JPG and PNG are already compressed, so files are stored as they are.
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
async function makeZip(files) {
  const parts = [], central = [];
  let offset = 0;
  const now = new Date();
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1;
  const date = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate();
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), data = new Uint8Array(await f.blob.arrayBuffer());
    let crc = 0xffffffff;
    for (let i = 0; i < data.length; i++) crc = CRC[(crc ^ data[i]) & 255] ^ (crc >>> 8);
    crc = (crc ^ 0xffffffff) >>> 0;
    const head = (sig, isCentral) => {
      const v = new DataView(new ArrayBuffer(isCentral ? 46 : 30)), s = isCentral ? 2 : 0;
      v.setUint32(0, sig, true);
      if (isCentral) v.setUint16(4, 20, true);
      v.setUint16(4 + s, 20, true);
      v.setUint16(6 + s, 0x0800, true); // file names are UTF-8
      v.setUint16(10 + s, time, true);
      v.setUint16(12 + s, date, true);
      v.setUint32(14 + s, crc, true);
      v.setUint32(18 + s, data.length, true);
      v.setUint32(22 + s, data.length, true);
      v.setUint16(26 + s, name.length, true);
      if (isCentral) v.setUint32(42, offset, true);
      return v.buffer;
    };
    parts.push(head(0x04034b50), name, f.blob);
    central.push(head(0x02014b50, true), name);
    offset += 30 + name.length + data.length;
  }
  const dir = new Blob(central), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, dir.size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, dir, end.buffer], { type: 'application/zip' });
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
