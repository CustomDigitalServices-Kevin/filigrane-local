// Format detection by magic bytes, not by filename extension: a file dropped
// with the wrong extension must still be routed to the right engine (or
// rejected cleanly). Only the formats the tool actually supports are matched.

import { WatermarkError, type ImageFormat, type InputKind } from "./types";

export interface DetectedType {
  kind: InputKind;
  format: ImageFormat | "pdf";
}

function startsWith(bytes: Uint8Array, sig: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (bytes[offset + i] !== sig[i]) return false;
  }
  return true;
}

const PDF = [0x25, 0x50, 0x44, 0x46]; // %PDF
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const RIFF = [0x52, 0x49, 0x46, 0x46]; // RIFF
const WEBP = [0x57, 0x45, 0x42, 0x50]; // WEBP at offset 8
const ANMF = [0x41, 0x4e, 0x4d, 0x46];
const ACTL = [0x61, 0x63, 0x54, 0x4c];
const IEND = [0x49, 0x45, 0x4e, 0x44];

// Inspect chunk headers only. Compressed pixels and metadata can contain the same bytes.
function hasAnimationChunk(bytes: Uint8Array, format: "png" | "webp"): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const webp = format === "webp";
  const end = webp ? Math.min(bytes.length, 8 + view.getUint32(4, true)) : bytes.length;
  let offset = webp ? 12 : 8;
  while (offset + 8 <= end) {
    if (!webp && startsWith(bytes, IEND, offset + 4)) break;
    if (webp ? startsWith(bytes, ANMF, offset) : startsWith(bytes, ACTL, offset + 4)) return true;
    const size = view.getUint32(webp ? offset + 4 : offset, webp);
    // RIFF pads odd sizes. PNG follows each payload with a CRC.
    offset += size + (webp ? 8 + (size % 2) : 12);
  }
  return false;
}

function colorTableSize(flags: number): number {
  return flags & 0x80 ? 3 * (2 << (flags & 7)) : 0;
}

function hasMultipleGifFrames(bytes: Uint8Array): boolean {
  let offset = 13 + colorTableSize(bytes[10] ?? 0);
  let frames = 0;
  while (offset < bytes.length) {
    const block = bytes[offset];
    if (block === 0x2c) {
      if (offset + 10 > bytes.length) return false;
      if (++frames === 2) return true;
      // Image descriptor, local color table and LZW minimum code size.
      offset += 11 + colorTableSize(bytes[offset + 9] ?? 0);
    } else if (block === 0x21) {
      offset += 2; // Extension introducer and label.
    } else {
      return false;
    }
    // Both extensions and images end with a zero-length sub-block.
    while (offset < bytes.length) {
      const size = bytes[offset++] ?? 0;
      if (size === 0) break;
      offset += size;
    }
  }
  return false;
}

/**
 * Distinguish animations from other unsupported files so the UI can explain the rejection.
 */
export function detectType(bytes: Uint8Array): DetectedType | "animated-image" | null {
  if (startsWith(bytes, PDF)) return { kind: "pdf", format: "pdf" };
  if (startsWith(bytes, PNG)) {
    return hasAnimationChunk(bytes, "png") ? "animated-image" : { kind: "image", format: "png" };
  }
  if (startsWith(bytes, JPEG)) return { kind: "image", format: "jpeg" };
  if (startsWith(bytes, RIFF) && startsWith(bytes, WEBP, 8)) {
    return hasAnimationChunk(bytes, "webp") ? "animated-image" : { kind: "image", format: "webp" };
  }
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38]) && hasMultipleGifFrames(bytes)) {
    return "animated-image";
  }
  return null;
}

export function rejectAnimation(bytes: Uint8Array): void {
  if (detectType(bytes) === "animated-image") {
    throw new WatermarkError("animated-image", "Les images animées ne sont pas prises en charge.");
  }
}

/** MIME type for a produced output of the given format. */
export function mimeFor(format: ImageFormat | "pdf"): string {
  switch (format) {
    case "pdf":
      return "application/pdf";
    case "png":
      return "image/png";
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
  }
}

/** Append a suffix before the extension: "a.pdf" -> "a-filigrane.pdf". */
export function withSuffix(name: string, suffix: string, format?: ImageFormat | "pdf"): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  const keep =
    format === undefined ||
    extension.toLowerCase() === `.${format}` ||
    (format === "jpeg" && extension.toLowerCase() === ".jpg");
  return `${base}-${suffix}${keep ? extension : `.${format}`}`;
}
