// PDF watermarking with pdf-lib (MIT). Text uses the standard Helvetica font:
// its WinAnsi encoding covers every French accent (advisor 2026-07-21), so no
// custom TTF / fontkit is needed for the default text watermark. Everything
// runs in the browser (or in Node for tests) with no network access.

import { PDFDocument, StandardFonts, rgb, degrees, adjustDimsForRotation } from "pdf-lib";
import type { PDFFont, PDFImage, PDFPage } from "pdf-lib";
import { WatermarkError, type WatermarkConfig } from "../../core/types";
import { parseHexColor } from "../../core/color";
import { rejectAnimation } from "../../core/detect";
import { measurePdfText, unsupportedPdfCharacters } from "./pdf-text";
import {
  computeTiledAnchors,
  computeSingleAnchor,
  type Anchor,
  TEXT_LINE_GAP_MIN,
} from "../../core/text-layout";

// pdf-lib holds the whole document in memory with no streaming, so a huge PDF
// can OOM the tab (advisor risk). Reject early with a clear message instead.
export const MAX_PDF_BYTES = 150 * 1024 * 1024;
export const MAX_PDF_PAGES = 500;

const DEG_TO_RAD = Math.PI / 180;

function loadDocument(bytes: Uint8Array): Promise<PDFDocument> {
  // ignoreEncryption:false makes pdf-lib throw on an encrypted PDF rather than
  // silently producing a blank result (advisor gotcha, issue #1296).
  return PDFDocument.load(bytes, { ignoreEncryption: false }).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    if (/encrypt/i.test(message)) {
      throw new WatermarkError("encrypted-pdf", "Le PDF est protégé par mot de passe ou chiffré.");
    }
    throw new WatermarkError("corrupt-pdf", "Le PDF est illisible ou endommagé.");
  });
}

// PDF rectangles may specify their opposite corners in either order.
function normalizeBox({ x, y, width, height }: ReturnType<PDFPage["getMediaBox"]>) {
  return {
    x: Math.min(x, x + width),
    y: Math.min(y, y + height),
    width: Math.abs(width),
    height: Math.abs(height),
  };
}

// Match the PDF.js viewport, including crops that extend beyond the media box.
function visibleBox(page: PDFPage) {
  const media = normalizeBox(page.getMediaBox());
  let rawCrop: typeof media;
  try {
    rawCrop = page.getCropBox();
  } catch {
    // PDF.js ignores malformed optional crop rectangles.
    return media;
  }
  const crop = normalizeBox(rawCrop);
  const x = Math.max(media.x, crop.x);
  const y = Math.max(media.y, crop.y);
  const width = Math.min(media.x + media.width, crop.x + crop.width) - x;
  const height = Math.min(media.y + media.height, crop.y + crop.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : media;
}

// Map a displayed point (y-up) back to the unrotated PDF coordinate system.
function pagePoint(box: ReturnType<typeof visibleBox>, angle: number, { x, y }: Anchor): Anchor {
  switch (angle) {
    case 90:
      return { x: box.x + box.width - y, y: box.y + x };
    case 180:
      return { x: box.x + box.width - x, y: box.y + box.height - y };
    case 270:
      return { x: box.x + y, y: box.y + box.height - x };
    default:
      return { x: box.x + x, y: box.y + y };
  }
}

/** Draw origin so the stamp of size (w, h) is centered on (ax, ay), rotated. */
function centeredOrigin(
  ax: number,
  ay: number,
  w: number,
  h: number,
  angleDeg: number,
  descent: number,
): { x: number; y: number } {
  const rad = angleDeg * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // The text origin is on the baseline, which may lie outside the ink bounds.
  const baseline = h / 2 - descent;
  return {
    x: ax - (w / 2) * cos + baseline * sin,
    y: ay - (w / 2) * sin - baseline * cos,
  };
}

/**
 * Apply the configured watermark to every page of a PDF and return the new PDF
 * bytes. Throws a WatermarkError on encrypted/corrupt input or oversize files.
 */
export async function watermarkPdf(
  bytes: Uint8Array,
  config: WatermarkConfig,
): Promise<Uint8Array> {
  if (bytes.byteLength > MAX_PDF_BYTES) {
    throw new WatermarkError("too-large", "Le PDF dépasse la taille maximale (150 Mo).");
  }
  if (config.mode === "text" && config.text.trim() === "") {
    throw new WatermarkError("empty-text", "Le texte du filigrane est vide.");
  }
  if (config.mode === "text") {
    const characters = unsupportedPdfCharacters(config.text);
    if (characters) {
      throw new WatermarkError(
        "unsupported-characters",
        `Caractères incompatibles avec la police PDF (${characters}).`,
      );
    }
  }

  const doc = await loadDocument(bytes);
  const pages = doc.getPages();
  if (pages.length > MAX_PDF_PAGES) {
    throw new WatermarkError(
      "too-large",
      `Le PDF dépasse le nombre maximal de pages (${String(MAX_PDF_PAGES)}).`,
    );
  }

  const rgbColor = parseHexColor(config.color) ?? { r: 0.78, g: 0.12, b: 0.12 };
  const color = rgb(rgbColor.r, rgbColor.g, rgbColor.b);

  let font: PDFFont | null = null;
  let logo: PDFImage | null = null;
  if (config.mode === "text") {
    font = await doc.embedFont(StandardFonts.HelveticaBold);
  } else {
    if (config.imageBytes === null || config.imageFormat === null) {
      throw new WatermarkError("decode-failed", "Aucune image de filigrane fournie.");
    }
    rejectAnimation(config.imageBytes);
    try {
      logo =
        config.imageFormat === "png"
          ? await doc.embedPng(config.imageBytes)
          : await doc.embedJpg(config.imageBytes);
    } catch {
      throw new WatermarkError("decode-failed", "Le logo n'a pas pu être décodé.");
    }
  }

  const textBounds = font === null ? null : measurePdfText(font, config.text, config.fontSize);
  for (const page of pages) {
    const box = visibleBox(page);
    const pageAngle = ((page.getRotation().angle % 360) + 360) % 360;
    const { width, height } = adjustDimsForRotation(box, pageAngle);
    const rotate = degrees(config.rotation + pageAngle);

    // Keep the full line pitch for tiling, independent of the single stamp bounds.
    let stampW: number;
    let stampH: number;
    let tileH: number;
    let descent = 0;
    if (textBounds !== null) {
      stampW = textBounds.width;
      stampH = textBounds.height;
      descent = textBounds.descent;
      tileH = config.fontSize;
    } else if (logo !== null) {
      stampW = width * config.imageScale;
      stampH = stampW * (logo.height / logo.width);
      tileH = stampH;
    } else {
      continue;
    }

    // Text gets a guaranteed minimum line gap; a logo tiles isotropically.
    const gapY =
      config.mode === "text" ? Math.max(config.tileGap, TEXT_LINE_GAP_MIN) : config.tileGap;
    const anchors =
      config.layout === "tiled"
        ? computeTiledAnchors({
            pageWidth: width,
            pageHeight: height,
            angleDeg: config.rotation,
            tileWidth: stampW,
            tileHeight: tileH,
            gapX: config.tileGap,
            gapY,
          })
        : [computeSingleAnchor(width, height, config.position, stampW, stampH, config.rotation)];

    for (const anchor of anchors) {
      const origin = pagePoint(
        box,
        pageAngle,
        centeredOrigin(anchor.x, anchor.y, stampW, stampH, config.rotation, descent),
      );
      if (config.mode === "text" && font !== null) {
        page.drawText(config.text, {
          x: origin.x,
          y: origin.y,
          size: config.fontSize,
          font,
          color,
          opacity: config.opacity,
          rotate,
        });
      } else if (logo !== null) {
        page.drawImage(logo, {
          x: origin.x,
          y: origin.y,
          width: stampW,
          height: stampH,
          opacity: config.opacity,
          rotate,
        });
      }
    }
  }

  return doc.save();
}
