// Basic format/size validation only. These checks are NOT malware scanning,
// PDF sanitization, image decoding, or a guarantee that a downloaded file is safe.
export const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const MAX_DIMENSION = 10_000;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const sofMarkers = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);
export function allowedFileMime(value) {
  const mime = String(value || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  return ["application/pdf", "image/png", "image/jpeg"].includes(mime)
    ? mime
    : null;
}
const dimensionsValid = (width, height) =>
  Number.isInteger(width) &&
  Number.isInteger(height) &&
  width > 0 &&
  height > 0 &&
  width <= MAX_DIMENSION &&
  height <= MAX_DIMENSION &&
  width * height <= MAX_PIXELS;
export function fileShapeValid(data, mime) {
  if (
    !Buffer.isBuffer(data) ||
    data.length < 12 ||
    data.length > MAX_UPLOAD_BYTES
  )
    return false;
  if (mime === "application/pdf") {
    // Require a PDF header and a final EOF marker, not only the initial magic bytes.
    return (
      /^%PDF-(?:1\.[0-7]|2\.0)(?:[\r\n \t])/.test(
        data.subarray(0, 12).toString("latin1"),
      ) &&
      /%%EOF[\x00\s]*$/.test(
        data.subarray(Math.max(0, data.length - 1024)).toString("latin1"),
      )
    );
  }
  if (mime === "image/png") {
    if (!data.subarray(0, 8).equals(pngSignature) || data.length < 45)
      return false;
    let pos = 8,
      sawHeader = false,
      sawImageData = false;
    while (pos + 12 <= data.length) {
      const size = data.readUInt32BE(pos),
        type = data.toString("ascii", pos + 4, pos + 8);
      const end = pos + 12 + size;
      if (end > data.length || !/^[A-Za-z]{4}$/.test(type)) return false;
      if (!sawHeader) {
        if (
          type !== "IHDR" ||
          size !== 13 ||
          !dimensionsValid(
            data.readUInt32BE(pos + 8),
            data.readUInt32BE(pos + 12),
          )
        )
          return false;
        sawHeader = true;
      } else if (type === "IHDR") return false;
      if (type === "IDAT" && size > 0) sawImageData = true;
      if (type === "IEND")
        return size === 0 && sawImageData && end === data.length;
      pos = end;
    }
    return false;
  }
  if (mime === "image/jpeg") {
    if (
      data[0] !== 255 ||
      data[1] !== 216 ||
      data[data.length - 2] !== 255 ||
      data[data.length - 1] !== 217
    )
      return false;
    let pos = 2,
      sawFrame = false;
    while (pos + 4 <= data.length) {
      if (data[pos] !== 255) return false;
      while (data[pos] === 255 && pos < data.length) pos++;
      const marker = data[pos++];
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (
        marker === 0xd8 ||
        marker === 0xd9 ||
        marker === 0 ||
        pos + 2 > data.length
      )
        return false;
      const size = data.readUInt16BE(pos),
        end = pos + size;
      if (size < 2 || end > data.length) return false;
      if (sofMarkers.has(marker)) {
        if (
          size < 8 ||
          !dimensionsValid(
            data.readUInt16BE(pos + 5),
            data.readUInt16BE(pos + 3),
          )
        )
          return false;
        sawFrame = true;
      }
      if (marker === 0xda) return sawFrame && end < data.length - 2;
      pos = end;
    }
  }
  return false;
}
export function matchingFileExtension(filename, mime) {
  const name =
    String(filename || "document")
      .replace(/\.+$/, "")
      .slice(0, 185) || "document";
  const extension =
    mime === "application/pdf"
      ? ".pdf"
      : mime === "image/png"
        ? ".png"
        : mime === "image/jpeg"
          ? ".jpg"
          : ".bin";
  if (mime === "image/jpeg" && /\.jpe?g$/i.test(name)) return name;
  if (name.toLowerCase().endsWith(extension)) return name;
  // Replace an existing extension rather than create an executable-looking final extension.
  return (name.replace(/\.[A-Za-z0-9]{1,10}$/, "") || "document") + extension;
}
