import { afterEach, describe, it, expect, vi } from "vitest";
import { degrees, PDFDocument, PDFName, PDFPage } from "pdf-lib";
import { watermarkPdf, MAX_PDF_BYTES } from "./pdf-watermark";
import { DEFAULT_CONFIG, WatermarkError, type WatermarkConfig } from "../../core/types";

async function makePdf(pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([595, 842]);
  return doc.save();
}

const textConfig: WatermarkConfig = {
  ...DEFAULT_CONFIG,
  text: "RÉSERVÉ À MORPHEUS FORMATION",
};

describe("watermarkPdf", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const logoConfig: WatermarkConfig = {
    ...DEFAULT_CONFIG,
    mode: "image",
    imageFormat: "png",
    // Black 10 x 1 PNG.
    imageBytes: Uint8Array.from(
      atob(
        "iVBORw0KGgoAAAANSUhEUgAAAAoAAAABCAIAAABol6gpAAAAC0lEQVR4nGNgwAsAAB8AAYD9Q9oAAAAASUVORK5CYII=",
      ),
      (c) => c.charCodeAt(0),
    ),
    layout: "single",
    imageScale: 0.2,
    rotation: 0,
  };

  it("keeps the descender of a large lowercase watermark inside a short page", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 95]);
    const draw = vi.spyOn(PDFPage.prototype, "drawText");
    await watermarkPdf(await doc.save(), {
      ...textConfig,
      layout: "single",
      position: "bottom-left",
      text: "g",
      fontSize: 120,
      rotation: 0,
    });
    const baseline = draw.mock.calls[0]?.[1]?.y;
    if (baseline === undefined) throw new Error("Missing text baseline");
    // Helvetica Bold has a descender of 207 and an x-height of 532 per 1000 units.
    expect(baseline - 120 * 0.207).toBeGreaterThanOrEqual(0);
    expect(baseline + 120 * 0.532).toBeLessThanOrEqual(95);
  });

  it("keeps the underscore and cedilla inside a short page", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 95]);
    const src = await doc.save();
    const draw = vi.spyOn(PDFPage.prototype, "drawText");
    // Ink bounds of PDF.js Liberation Sans Bold in its native units.
    for (const [text, bottom, top] of [
      ["_", -250, -172],
      ["ç", -425, 1102],
    ] as const) {
      draw.mockClear();
      await watermarkPdf(src, {
        ...textConfig,
        layout: "single",
        position: "bottom-left",
        text,
        fontSize: 120,
        rotation: 0,
      });
      const baseline = draw.mock.lastCall?.[1]?.y;
      if (baseline === undefined) throw new Error("Missing text baseline");
      expect(baseline + (bottom * 120) / 2048).toBeGreaterThanOrEqual(0);
      expect(baseline + (top * 120) / 2048).toBeLessThanOrEqual(95);
    }
  });

  it("uses unkerned PDF advances to keep AVATAR inside the right margin", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([600, 800]);
    const draw = vi.spyOn(PDFPage.prototype, "drawText");
    await watermarkPdf(await doc.save(), {
      ...textConfig,
      text: "AVATAR",
      layout: "single",
      position: "top-right",
      fontSize: 120,
      rotation: 0,
    });
    const width = ((722 + 667 + 722 + 611 + 722 + 722) * 120) / 1000;
    expect(draw.mock.calls[0]?.[1]?.x).toBeCloseTo(600 - 24 - width);
  });

  it("keeps a wide corner logo inside a panoramic page", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([1000, 100]);
    const draw = vi.spyOn(PDFPage.prototype, "drawImage");
    await watermarkPdf(await doc.save(), {
      ...logoConfig,
      position: "top-left",
      imageScale: 0.8,
    });
    const options = draw.mock.calls[0]?.[1];
    expect(options).toMatchObject({ x: 24, width: 800, height: 80 });
    expect(options?.y).toBeGreaterThanOrEqual(0);
    expect(options?.y).toBeLessThanOrEqual(20);
  });

  it("centers single and tiled logos within the offset crop box", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([1000, 1000]).setCropBox(100, 150, 300, 200);
    const src = await doc.save();
    const draw = vi.spyOn(PDFPage.prototype, "drawImage");
    const center = { x: 220, y: 247, width: 60, height: 6 };
    await watermarkPdf(src, logoConfig);
    expect(draw.mock.calls[0]?.[1]).toMatchObject(center);
    draw.mockClear();
    await watermarkPdf(src, { ...logoConfig, layout: "tiled", tileGap: 1 });
    const tiles = draw.mock.calls.map((call) => call[1]);
    expect(tiles).toContainEqual(expect.objectContaining(center));
    expect(tiles).toContainEqual(expect.objectContaining({ ...center, x: 340 }));
  });

  it("normalizes reversed crop and media corners before intersecting them", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([1000, 1000]).setCropBox(400, 350, -300, -200);
    const page = doc.addPage([1000, 1000]);
    page.setMediaBox(400, 350, -300, -200);
    page.setCropBox(0, 0, 1000, 1000);
    const draw = vi.spyOn(PDFPage.prototype, "drawImage");
    await watermarkPdf(await doc.save(), logoConfig);
    expect(draw).toHaveBeenCalledTimes(2);
    for (const [, options] of draw.mock.calls) {
      expect(options).toMatchObject({ x: 220, y: 247, width: 60, height: 6 });
    }
  });

  it("falls back to the media box for an invalid crop rectangle", async () => {
    const doc = await PDFDocument.create();
    for (const crop of [[], [0, 0, "bad", 200]]) {
      doc.addPage([600, 800]).node.set(PDFName.of("CropBox"), doc.context.obj(crop));
    }
    const draw = vi.spyOn(PDFPage.prototype, "drawImage");
    await watermarkPdf(await doc.save(), logoConfig);
    expect(draw).toHaveBeenCalledTimes(2);
    for (const [, options] of draw.mock.calls) {
      expect(options).toMatchObject({ x: 240, y: 394, width: 120, height: 12 });
    }
  });

  it("keeps a top left logo upright on a page rotated by 90 degrees", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([1000, 1000]);
    page.setCropBox(100, 150, 300, 200);
    page.setRotation(degrees(90));
    const draw = vi.spyOn(PDFPage.prototype, "drawImage");
    await watermarkPdf(await doc.save(), { ...logoConfig, position: "top-left" });
    expect(draw.mock.calls[0]?.[1]).toMatchObject({
      x: 128,
      y: 174,
      width: 40,
      height: 4,
      rotate: degrees(90),
    });
  });

  it("preserves the page count", async () => {
    const src = await makePdf(3);
    const out = await watermarkPdf(src, textConfig);
    const reloaded = await PDFDocument.load(out);
    expect(reloaded.getPageCount()).toBe(3);
  });

  it("produces a larger document (watermark content added)", async () => {
    const src = await makePdf(1);
    const out = await watermarkPdf(src, textConfig);
    expect(out.byteLength).toBeGreaterThan(src.byteLength);
  });

  it("accepts French accents with the standard font (no fontkit needed)", async () => {
    const src = await makePdf(1);
    // Would throw 'WinAnsi cannot encode' only for non-latin glyphs.
    await expect(watermarkPdf(src, textConfig)).resolves.toBeInstanceOf(Uint8Array);
  });

  it("supports the single centered layout", async () => {
    const src = await makePdf(1);
    const out = await watermarkPdf(src, { ...textConfig, layout: "single" });
    expect((await PDFDocument.load(out)).getPageCount()).toBe(1);
  });

  it("rejects empty text with code empty-text", async () => {
    const src = await makePdf(1);
    await expect(watermarkPdf(src, { ...textConfig, text: "   " })).rejects.toMatchObject({
      code: "empty-text",
    });
  });

  it("reports all unencodable characters once before drawing PDF text", async () => {
    const src = await makePdf(1);
    const draw = vi.spyOn(PDFPage.prototype, "drawText");
    await expect(
      watermarkPdf(src, { ...textConfig, text: "Réservé à Ω🙂Ω 5\u202f€" }),
    ).rejects.toMatchObject({
      code: "unsupported-characters",
      message: "Caractères incompatibles avec la police PDF (Ω 🙂 U+202F).",
    });
    expect(draw).not.toHaveBeenCalled();
  });

  it("rejects a corrupt PDF with code corrupt-pdf", async () => {
    const junk = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x99, 0x99]);
    await expect(watermarkPdf(junk, textConfig)).rejects.toBeInstanceOf(WatermarkError);
    await expect(watermarkPdf(junk, textConfig)).rejects.toMatchObject({
      code: "corrupt-pdf",
    });
  });

  it("rejects an oversize buffer with code too-large", async () => {
    // Fake a huge buffer without allocating 150 MB: build a small valid PDF,
    // then lie about the length via a subarray-backed view is not possible, so
    // allocate a sparse typed array of the threshold + 1.
    const huge = new Uint8Array(MAX_PDF_BYTES + 1);
    huge.set([0x25, 0x50, 0x44, 0x46]);
    await expect(watermarkPdf(huge, textConfig)).rejects.toMatchObject({
      code: "too-large",
    });
  });

  it("embeds a PNG logo in image mode", async () => {
    const src = await makePdf(1);
    // 1x1 red PNG.
    const png = Uint8Array.from(
      atob(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      ),
      (c) => c.charCodeAt(0),
    );
    const config: WatermarkConfig = {
      ...DEFAULT_CONFIG,
      mode: "image",
      imageBytes: png,
      imageFormat: "png",
    };
    const out = await watermarkPdf(src, config);
    expect((await PDFDocument.load(out)).getPageCount()).toBe(1);
  });
});
