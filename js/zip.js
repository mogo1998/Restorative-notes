// Minimal zip writer/reader (stored entries only, no compression). Enough for visit files.
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u) { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

export function makeZip(files) { // files: [{name, data: Uint8Array}]
  const te = new TextEncoder(); const parts = []; const central = []; let off = 0;
  const d = new Date(); const dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF, dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
  for (const f of files) {
    const name = te.encode(f.name), data = f.data, crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((a, p) => a + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  const all = parts.concat(central, [new Uint8Array(e.buffer)]);
  const out = new Uint8Array(all.reduce((a, p) => a + p.length, 0)); let o = 0; all.forEach(p => { out.set(p, o); o += p.length; });
  return out;
}

export function readZip(buf) { // stored entries only
  const u = new Uint8Array(buf), v = new DataView(u.buffer, u.byteOffset, u.byteLength); const td = new TextDecoder(); const out = {};
  let p = u.length - 22; while (p >= 0 && v.getUint32(p, true) !== 0x06054b50) p--; if (p < 0) throw new Error("Not a zip file");
  const n = v.getUint16(p + 10, true); let c = v.getUint32(p + 16, true);
  for (let i = 0; i < n; i++) {
    const method = v.getUint16(c + 10, true), size = v.getUint32(c + 20, true), nl = v.getUint16(c + 28, true), xl = v.getUint16(c + 30, true), cl = v.getUint16(c + 32, true), lo = v.getUint32(c + 42, true);
    const name = td.decode(u.subarray(c + 46, c + 46 + nl));
    if (method !== 0) throw new Error("Compressed zip entries are not supported: " + name);
    const lnl = v.getUint16(lo + 26, true), lxl = v.getUint16(lo + 28, true); const st = lo + 30 + lnl + lxl;
    out[name] = u.slice(st, st + size); c += 46 + nl + xl + cl;
  }
  return out;
}

// Reader for zips made by Windows, macOS or the iPad Files app (stored or deflated entries).
// Limits keep a bad file from filling memory. Returns [{name, data}] for files only.
export async function readZipAny(buf, maxEntries = 500, maxBytes = 50 * 1024 * 1024) {
  const u = new Uint8Array(buf), v = new DataView(u.buffer, u.byteOffset, u.byteLength); const td = new TextDecoder(); const out = [];
  let p = u.length - 22; while (p >= 0 && v.getUint32(p, true) !== 0x06054b50) p--; if (p < 0) throw new Error("Not a zip file");
  const n = v.getUint16(p + 10, true); let c = v.getUint32(p + 16, true); if (n > maxEntries) throw new Error("Zip has too many files");
  let total = 0;
  for (let i = 0; i < n; i++) {
    if (v.getUint32(c, true) !== 0x02014b50) throw new Error("Damaged zip file");
    const method = v.getUint16(c + 10, true), csize = v.getUint32(c + 20, true), size = v.getUint32(c + 24, true), nl = v.getUint16(c + 28, true), xl = v.getUint16(c + 30, true), cl = v.getUint16(c + 32, true), lo = v.getUint32(c + 42, true);
    const name = td.decode(u.subarray(c + 46, c + 46 + nl)); c += 46 + nl + xl + cl;
    if (name.endsWith("/") || /(^|\/)(__MACOSX|\.)/.test(name)) continue;
    total += size; if (total > maxBytes) throw new Error("Zip is too large");
    const lnl = v.getUint16(lo + 26, true), lxl = v.getUint16(lo + 28, true); const st = lo + 30 + lnl + lxl; const raw = u.slice(st, st + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) { const ds = new DecompressionStream("deflate-raw"); data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(ds)).arrayBuffer()); }
    else throw new Error("Unsupported compression in " + name);
    out.push({ name, data });
  }
  return out;
}
