// Routes one input through the right engine. Kept engine-agnostic so both the
// worker and (in tests) a direct call share the exact same dispatch.

import { watermarkPdf } from "../engines/pdf/pdf-watermark";
import { watermarkImage } from "../engines/image/image-watermark";
import { detectType, mimeFor, withSuffix } from "./detect";
import {
  WatermarkError,
  type InputFile,
  type WatermarkConfig,
  type WatermarkResult,
} from "./types";

/** Apply the watermark to a single detected input file. */
export async function applyWatermark(
  input: InputFile,
  config: WatermarkConfig,
): Promise<WatermarkResult> {
  if (input.kind === "pdf") {
    const out = await watermarkPdf(input.bytes, config);
    return {
      id: input.id,
      name: withSuffix(input.name, "filigrane", "pdf"),
      mime: mimeFor("pdf"),
      bytes: out,
    };
  }
  if (input.format === "pdf") {
    // Defensive: an image-kind file should never carry the pdf format.
    throw new WatermarkError("unsupported-format", "Format incohérent.");
  }
  const out = await watermarkImage(input.bytes, input.format, config);
  const detected = detectType(out);
  const format =
    detected === null || detected === "animated-image" ? input.format : detected.format;
  return {
    id: input.id,
    name: withSuffix(input.name, "filigrane", format),
    mime: mimeFor(format),
    bytes: out,
  };
}
