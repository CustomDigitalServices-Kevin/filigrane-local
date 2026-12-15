import { expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../core/types";
import { watermarkImage } from "./image-watermark";

it("rejects animated WebP before decoding a single frame", async () => {
  const bytes = new TextEncoder().encode("RIFF\x0c\0\0\0WEBPANMF\0\0\0\0");
  await expect(watermarkImage(bytes, "webp", DEFAULT_CONFIG)).rejects.toMatchObject({
    code: "animated-image",
  });
});

it("rejects an animated PNG logo before decoding the source image", async () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
  const logo = new Uint8Array([...png, ...new TextEncoder().encode("\0\0\0\x08acTL")]);
  await expect(
    watermarkImage(png, "png", {
      ...DEFAULT_CONFIG,
      mode: "image",
      imageBytes: logo,
      imageFormat: "png",
    }),
  ).rejects.toMatchObject({ code: "animated-image" });
});
