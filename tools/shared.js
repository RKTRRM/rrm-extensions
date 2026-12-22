// Helpers used by every tool.

export function save(url, name) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}

export function sizeText(bytes) {
  return bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
}

// Minimal zip writer. JPG and PNG are already compressed, so files are stored as they are.
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export async function makeZip(files) {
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
