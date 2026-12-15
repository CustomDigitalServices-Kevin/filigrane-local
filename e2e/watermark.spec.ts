import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { degrees, PDFDocument, PDFName, PDFNumber } from "pdf-lib";
import { assetPath, assetBytes, magic, PDF_MAGIC, PNG_MAGIC } from "./helpers";

// Force French so the localized button labels are deterministic.
test.use({ locale: "fr-FR" });

test.describe("watermarking real files", () => {
  test("applies a renamed still WebP logo to a PNG even when PDF embedding fails", async ({
    page,
  }) => {
    await page.goto("/");
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles([assetPath("sample.pdf"), assetPath("sample.png")]);
    await page.getByRole("button", { name: "Logo / image" }).click();
    await page.getByLabel("Choisir un logo fixe").setInputFiles({
      name: "logo.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("UklGRhwAAABXRUJQVlA4TA8AAAAvAAAAAAcQ/Y/+ByKi/wEA", "base64"),
    });
    const apply = page.getByRole("button", { name: "Appliquer et tout télécharger" });
    await expect(apply).toBeEnabled();
    const [download] = await Promise.all([page.waitForEvent("download"), apply.click()]);
    expect(download.suggestedFilename()).toBe("sample-filigrane.png");
    expect(magic(readFileSync(await download.path()), 4)).toEqual(PNG_MAGIC);
    await expect(page.getByText("Le fichier n'a pas pu être décodé.")).toBeVisible();
  });

  test("clears the preview without measuring an empty tiled watermark", async ({ page }) => {
    await page.goto("/");
    await page.locator('input[type="file"]').first().setInputFiles(assetPath("sample.png"));
    const canvas = page.locator("canvas.preview__canvas");
    await expect(canvas).toHaveAttribute("width", "640");
    await canvas.evaluate((el: HTMLCanvasElement) => {
      const ctx = el.getContext("2d");
      if (ctx === null) throw new Error("Missing preview context");
      const measure = ctx.measureText.bind(ctx);
      ctx.measureText = (text) => {
        if (text.trim() === "") el.dataset.emptyMeasured = "true";
        return measure(text);
      };
    });
    const hasText = () =>
      canvas.evaluate((el: HTMLCanvasElement) => {
        const ctx = el.getContext("2d");
        if (ctx === null) throw new Error("Missing preview context");
        return ctx
          .getImageData(0, 0, el.width, el.height)
          .data.some((v, i) => i % 4 === 2 && v < 170);
      });
    await expect.poll(hasText).toBe(true);
    await page.getByRole("textbox", { name: "Texte du filigrane" }).fill("");
    await expect.poll(hasText).toBe(false);
    await expect(canvas).not.toHaveAttribute("data-empty-measured", "true");
  });

  test("scales the corner margin with UserUnit on a rotated PDF preview", async ({ page }) => {
    const doc = await PDFDocument.create();
    const sheet = doc.addPage([1000, 1000]);
    sheet.setCropBox(100, 150, 300, 200);
    sheet.setRotation(degrees(90));
    sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(4));
    await page.goto("/");
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: "rotated.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from(await doc.save()),
      });
    await page.getByRole("button", { name: "Logo / image" }).click();
    await page.getByRole("button", { name: "Unique" }).click();
    await page.getByRole("combobox").selectOption("top-left");
    const angle = page.getByRole("slider", { name: /^Angle/ });
    const size = page.getByRole("slider", { name: /^Taille du logo/ });
    for (let i = 0; i < 45; i++) await angle.press("ArrowLeft");
    for (let i = 0; i < 5; i++) await size.press("ArrowLeft");
    await page.getByLabel("Choisir un logo fixe (PNG ou JPG pour les PDF)").setInputFiles({
      name: "black.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAoAAAABCAIAAABol6gpAAAAC0lEQVR4nGNgwAsAAB8AAYD9Q9oAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    const canvas = page.locator("canvas.preview__canvas");
    await expect
      .poll(() =>
        canvas.evaluate((el: HTMLCanvasElement) => {
          const ctx = el.getContext("2d");
          if (ctx === null) return [];
          const data = ctx.getImageData(0, 0, el.width, el.height).data;
          const pixel = data.findIndex((v, i) => i % 4 === 0 && v < 230) / 4;
          return [el.width, el.height, pixel % el.width, Math.floor(pixel / el.width)];
        }),
      )
      .toEqual([800, 1200, 96, 96]);
  });

  test("places top left text in the upper half of the preview and exported PNG", async ({
    page,
  }) => {
    await page.goto("/");
    await page.locator('input[type="file"]').first().setInputFiles(assetPath("sample.png"));
    await page.getByRole("textbox", { name: "Texte du filigrane", exact: true }).fill("TEST");
    await page.getByRole("button", { name: "Unique" }).click();
    await page.getByRole("combobox").selectOption("top-left");

    // The sample gradient has a constant blue channel of 180. Red text lowers it.
    const markedHalves = async (png?: string): Promise<boolean[]> =>
      page.evaluate(async (data) => {
        const canvas = document.querySelector("canvas.preview__canvas");
        if (!(canvas instanceof HTMLCanvasElement)) return [];
        const target = data === undefined ? canvas : document.createElement("canvas");
        const ctx = target.getContext("2d");
        if (ctx === null) return [];
        if (data !== undefined) {
          const img = new Image();
          img.src = "data:image/png;base64," + data;
          await img.decode();
          target.width = img.width;
          target.height = img.height;
          ctx.drawImage(img, 0, 0);
        }
        return [0, 210].map((y) =>
          ctx.getImageData(0, y, 320, 210).data.some((v, i) => i % 4 === 2 && v < 170),
        );
      }, png);

    await expect.poll(() => markedHalves()).toEqual([true, false]);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Appliquer", exact: true }).click(),
    ]);
    const png = readFileSync(await download.path()).toString("base64");
    expect(await markedHalves(png)).toEqual([true, false]);
  });

  test("watermarks a real PDF and downloads a larger valid PDF", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Filigrane local" })).toBeVisible();

    await page.locator('input[type="file"]').first().setInputFiles(assetPath("sample.pdf"));
    await expect(page.getByText("sample.pdf")).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Appliquer", exact: true }).first().click(),
    ]);
    const path = await download.path();
    const out = new Uint8Array(readFileSync(path));

    expect(magic(out, 4)).toEqual(PDF_MAGIC);
    // The watermark adds content, so the output must be larger than the source.
    expect(out.byteLength).toBeGreaterThan(assetBytes("sample.pdf").byteLength);
    await expect(page.getByText("Terminé")).toBeVisible();
  });

  test("watermarks a real PNG and downloads a valid PNG", async ({ page }) => {
    await page.goto("/");
    await page.locator('input[type="file"]').first().setInputFiles(assetPath("sample.png"));
    await expect(page.getByText("sample.png")).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Appliquer", exact: true }).first().click(),
    ]);
    const out = new Uint8Array(readFileSync(await download.path()));
    expect(magic(out, 4)).toEqual(PNG_MAGIC);
    expect(out.byteLength).toBeGreaterThan(0);
  });

  test("renders a live preview canvas for the dropped file", async ({ page }) => {
    await page.goto("/");
    await page.locator('input[type="file"]').first().setInputFiles(assetPath("sample.pdf"));
    const canvas = page.locator("canvas.preview__canvas");
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    const box = await canvas.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(50);
  });

  test("rejects the single centered layout export path too", async ({ page }) => {
    await page.goto("/");
    await page.locator('input[type="file"]').first().setInputFiles(assetPath("sample.pdf"));
    await page.getByRole("button", { name: "Unique" }).click();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Appliquer", exact: true }).first().click(),
    ]);
    const out = new Uint8Array(readFileSync(await download.path()));
    expect(magic(out, 4)).toEqual(PDF_MAGIC);
  });
});
