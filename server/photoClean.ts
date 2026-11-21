/**
 * A PHOTO'S COPY FOR PUBLIC USE (the owner's knowledge feed spec, 10-22: "photos: original private, strip location and EXIF before
 * public use"). His photo is kept as he sent it; the copy anything public uses carries the picture and nothing else: no location,
 * no camera, no date taken, no comment, no XMP or IPTC block. Read from the file's own byte structure (its segments and chunks),
 * never its words; no image is decoded or re-encoded, so the picture itself is the same pixels.
 *
 *  - JPEG: every APP1 to APP13 and APP15 segment and every comment is left out (EXIF with its GPS block, XMP, IPTC, maker
 *    notes); JFIF (APP0), the colour profile (APP2) and Adobe's colour flag (APP14), which the picture needs to show its colours,
 *    are kept. The one EXIF value that changes how it shows, its orientation, is written back alone so the copy stands the
 *    right way up.
 *  - PNG: the text, EXIF and time chunks are left out.
 *  - WebP: the EXIF and XMP chunks are left out and the header's flags for them cleared.
 * Any other format (a phone's HEIC photo, a GIF) has no public copy made here: null, and the caller says so. Pure.
 */

export type CleanPhoto = { bytes: Buffer; mime: "image/jpeg" | "image/png" | "image/webp" };

/** The public copy, or null when the format is not one cleaned here. */
export function publicCopy(src: Buffer): CleanPhoto | null {
  if (src.length >= 3 && src[0] === 0xff && src[1] === 0xd8 && src[2] === 0xff) { const b = cleanJpeg(src); return b ? { bytes: b, mime: "image/jpeg" } : null; }
  if (src.length >= 8 && src.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) { const b = cleanPng(src); return b ? { bytes: b, mime: "image/png" } : null; }
  if (src.length >= 12 && src.subarray(0, 4).toString("latin1") === "RIFF" && src.subarray(8, 12).toString("latin1") === "WEBP") { const b = cleanWebp(src); return b ? { bytes: b, mime: "image/webp" } : null; }
  return null;
}

/** The orientation an EXIF block states (1 to 8), or null. Reads the TIFF header and the first directory only. */
export function exifOrientation(app1: Buffer): number | null {
  // app1: the segment's body after its length: "Exif\0\0" then the TIFF data.
  if (app1.length < 14 || app1.subarray(0, 6).toString("latin1") !== "Exif\u0000\u0000") return null;
  const t = app1.subarray(6);
  const le = t.subarray(0, 2).toString("latin1") === "II";
  if (!le && t.subarray(0, 2).toString("latin1") !== "MM") return null;
  const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  if (t.length < 8) return null;
  const ifd = u32(4);
  if (ifd + 2 > t.length) return null;
  const n = u16(ifd);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > t.length) return null;
    if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : null; }
  }
  return null;
}

/** An APP1 segment, whole, holding one EXIF value: the orientation. */
function orientationSegment(o: number): Buffer {
  const body = Buffer.alloc(32);
  body.write("Exif\u0000\u0000", 0, "latin1");
  body.write("MM", 6, "latin1"); body.writeUInt16BE(42, 8); body.writeUInt32BE(8, 10);
  body.writeUInt16BE(1, 14);                       // one entry
  body.writeUInt16BE(0x0112, 16); body.writeUInt16BE(3, 18); body.writeUInt32BE(1, 20); body.writeUInt16BE(o, 24); // SHORT, count 1
  body.writeUInt32BE(0, 28);                       // no next directory
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

/** A JPEG with its metadata segments left out (above). Null when its structure cannot be followed. */
export function cleanJpeg(src: Buffer): Buffer | null {
  const out: Buffer[] = [src.subarray(0, 2)];
  let orientation: number | null = null;
  let i = 2;
  let wroteOrientation = false;
  while (i + 4 <= src.length) {
    if (src[i] !== 0xff) return null;
    const marker = src[i + 1];
    if (marker === 0xff) { i += 1; continue; }                         // fill byte
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { out.push(src.subarray(i, i + 2)); i += 2; continue; }
    if (marker === 0xd9) { out.push(src.subarray(i, i + 2)); return Buffer.concat(out); }
    const len = src.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > src.length) return null;
    const seg = src.subarray(i, i + 2 + len);
    if (marker === 0xda) {
      // Start of scan: the picture's data follows to the end; kept whole.
      if (orientation != null && orientation !== 1 && !wroteOrientation) { out.push(orientationSegment(orientation)); wroteOrientation = true; }
      out.push(src.subarray(i));
      return Buffer.concat(out);
    }
    const isApp = marker >= 0xe0 && marker <= 0xef;
    const keep = !(marker === 0xfe || (isApp && marker !== 0xe0 && marker !== 0xe2 && marker !== 0xee));
    if (marker === 0xe1 && orientation == null) orientation = exifOrientation(seg.subarray(4));
    if (keep) {
      // The orientation goes right after JFIF (or first, with none), before any table.
      if (!isApp && orientation != null && orientation !== 1 && !wroteOrientation) { out.push(orientationSegment(orientation)); wroteOrientation = true; }
      out.push(seg);
    }
    i += 2 + len;
  }
  return null;
}

const PNG_DROP = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);

/** A PNG with its text, EXIF and time chunks left out. Null when its structure cannot be followed. */
export function cleanPng(src: Buffer): Buffer | null {
  const out: Buffer[] = [src.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= src.length) {
    const len = src.readUInt32BE(i);
    const type = src.subarray(i + 4, i + 8).toString("latin1");
    const end = i + 12 + len;
    if (end > src.length) return null;
    if (!PNG_DROP.has(type)) out.push(src.subarray(i, end));
    i = end;
    if (type === "IEND") return Buffer.concat(out);
  }
  return null;
}

/** A WebP with its EXIF and XMP chunks left out and its header flags for them cleared. Null when its structure cannot be followed. */
export function cleanWebp(src: Buffer): Buffer | null {
  const chunks: Buffer[] = [];
  let i = 12;
  while (i + 8 <= src.length) {
    const type = src.subarray(i, i + 4).toString("latin1");
    const len = src.readUInt32LE(i + 4);
    const end = i + 8 + len + (len % 2);
    if (i + 8 + len > src.length) return null;
    if (type !== "EXIF" && type !== "XMP ") {
      const c = Buffer.from(src.subarray(i, Math.min(end, src.length)));
      if (type === "VP8X" && c.length > 8) c[8] = c[8] & ~0x0c;   // the EXIF (0x08) and XMP (0x04) flags
      chunks.push(c);
    }
    i = end;
  }
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1"); head.writeUInt32LE(body.length + 4, 4); head.write("WEBP", 8, "latin1");
  return Buffer.concat([head, body]);
}

/** Whether a JPEG still carries an EXIF GPS block or XMP: for the proof that a copy is clean. Pure. */
export function jpegHasLocation(src: Buffer): boolean {
  let i = 2;
  while (i + 4 <= src.length && src[i] === 0xff) {
    const marker = src[i + 1];
    if (marker === 0xda || marker === 0xd9) return false;
    const len = src.readUInt16BE(i + 2);
    if (marker === 0xe1) {
      const body = src.subarray(i + 4, i + 2 + len);
      if (body.subarray(0, 4).toString("latin1") === "http") return true;           // XMP
      if (body.subarray(0, 6).toString("latin1") === "Exif\u0000\u0000" && hasGpsPointer(body)) return true;
    }
    i += 2 + len;
  }
  return false;
}

/** An EXIF block's first directory names a GPS directory (tag 0x8825). */
function hasGpsPointer(app1: Buffer): boolean {
  const t = app1.subarray(6);
  if (t.length < 8) return false;
  const le = t.subarray(0, 2).toString("latin1") === "II";
  const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const ifd = u32(4);
  if (ifd + 2 > t.length) return false;
  const n = u16(ifd);
  for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (e + 12 <= t.length && u16(e) === 0x8825) return true; }
  return false;
}
