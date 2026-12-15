import type { PDFFont } from "pdf-lib";

// Helvetica Bold uses pdf-lib's WinAnsi repertoire. Keep the PDF engine out of
// the UI bundle while checking the same code points before dispatch to the worker.
const unsupported = /[^\x20-\x7e\xa0-\xffŒœŠšŸŽžƒˆ˜\u2013\u2014‘’‚“”„†‡•…‰‹›€™]/gu;

export function unsupportedPdfCharacters(text: string): string {
  return [...new Set(text.match(unsupported))]
    .map((char) => {
      // The blank Braille pattern is a symbol, outside the ignorable categories.
      if (!/[\u2800\p{C}\p{Z}\p{M}\p{Default_Ignorable_Code_Point}]/u.test(char)) return char;
      const code = char.codePointAt(0);
      return code === undefined ? char : `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
    })
    .join(" ");
}

// Vertical ink bounds of PDF.js's Helvetica Bold substitute (LiberationSans-Bold.ttf,
// 2048 units per em). Each group uses the lowest yMin and highest yMax of its glyphs.
// Spaces advance the cursor without contributing ink.
const inkBounds: readonly [string, number, number][] = [
  ["_", -250, -172],
  ["¸", -425, 0],
  [",‚„", -317, 305],
  [".…", 0, 305],
  ["-\u00ad\u2013\u2014", 409, 653],
  ["¬", 141, 793],
  ["~·", 516, 840],
  ["«»•‹›", 141, 969],
  [";¡¿", -348, 1082],
  [":=mnrvwxz", 0, 1103],
  ["aceosuæœ", -20, 1103],
  ["gpqyµç", -434, 1105],
  ["ø", -55, 1133],
  ["+¤×÷", 161, 1201],
  ["<>±", 0, 1270],
  ["§¶", -264, 1427],
  ["!\"#'*1247?ABDEFHIKLMNPRTVWXYZ^£¥¨ª°²³¹º¼¾ÆÐÞï‘’“”™", 0, 1430],
  ["%&035689CGJOSUt¢©®½äëöüŒ‰€", -31, 1430],
  ["Q", -403, 1430],
  ["Çÿ", -425, 1430],
  ["@", -324, 1454],
  ["()[]j{|}¦ýþƒ", -455, 1502],
  ["$†‡", -152, 1520],
  ["/\\bdØßàáâãèéêðòóôõùúûš", -73, 1529],
  ["`fhikl´ìíîñžˆ˜", 0, 1529],
  ["¯", 1452, 1546],
  ["å", -20, 1685],
  ["ÀÁÂÃÄÅÈÉÊËÌÍÎÏÑÝŸŽ", 0, 1835],
  ["ÒÓÔÕÖÙÚÛÜŠ", -20, 1835],
];

export function measurePdfText(font: PDFFont, text: string, size: number) {
  // pdf-lib writes a single Tj operation without pair kerning.
  let width = 0;
  for (const char of text) width += font.widthOfTextAtSize(char, size);
  let bottom = Infinity;
  let top = -Infinity;
  const used = new Set(text);
  for (const [chars, low, high] of inkBounds) {
    if (!Array.from(chars).some((char) => used.has(char))) continue;
    bottom = Math.min(bottom, low);
    top = Math.max(top, high);
  }
  if (bottom > top) return { width, height: font.heightAtSize(size), descent: 0 };
  const scale = size / 2048;
  return { width, height: (top - bottom) * scale, descent: -bottom * scale };
}
