import { describe, it, expect } from "vitest";
import { unzipSync } from "fflate";
import { zipFiles } from "./zip";

function u8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

/** Read one entry from an unzipped archive, failing loudly if absent. */
function entry(archive: Record<string, Uint8Array>, name: string): string {
  const bytes = archive[name];
  if (bytes === undefined) throw new Error(`missing entry ${name}`);
  return new TextDecoder().decode(bytes);
}

describe("zipFiles", () => {
  it("packages files that round-trip through unzip", () => {
    const zip = zipFiles([
      { name: "a.pdf", bytes: u8("alpha") },
      { name: "b.png", bytes: u8("bravo") },
    ]);
    const out = unzipSync(zip);
    expect(entry(out, "a.pdf")).toBe("alpha");
    expect(entry(out, "b.png")).toBe("bravo");
  });

  it("disambiguates duplicate filenames instead of overwriting", () => {
    const zip = zipFiles([
      { name: "scan-filigrane.pdf", bytes: u8("one") },
      { name: "scan-filigrane.pdf", bytes: u8("two") },
    ]);
    const out = unzipSync(zip);
    const names = Object.keys(out).sort();
    expect(names).toEqual(["scan-filigrane-1.pdf", "scan-filigrane.pdf"]);
    expect(entry(out, "scan-filigrane.pdf")).toBe("one");
    expect(entry(out, "scan-filigrane-1.pdf")).toBe("two");
  });

  it("produces an empty but valid archive for no files", () => {
    const zip = zipFiles([]);
    expect(Object.keys(unzipSync(zip))).toEqual([]);
  });

  it("preserves both PNGs when corrected extensions differ only in case", () => {
    const out = unzipSync(
      zipFiles([
        { name: "photo-filigrane.png", bytes: u8("one") },
        { name: "photo-filigrane.PNG", bytes: u8("two") },
      ]),
    );
    expect(entry(out, "photo-filigrane.png")).toBe("one");
    expect(entry(out, "photo-filigrane-1.PNG")).toBe("two");
  });

  it("disambiguates Greek sigma and final sigma on case-insensitive extraction", () => {
    const out = unzipSync(
      zipFiles([
        { name: "Σ-filigrane.png", bytes: u8("one") },
        { name: "ς-filigrane.png", bytes: u8("two") },
        { name: "σ-filigrane.png", bytes: u8("three") },
      ]),
    );
    expect(entry(out, "Σ-filigrane.png")).toBe("one");
    expect(entry(out, "ς-filigrane-1.png")).toBe("two");
    expect(entry(out, "σ-filigrane-2.png")).toBe("three");
  });

  it("reserves generated ZIP names and skips existing numbered entries", () => {
    const out = unzipSync(
      zipFiles([
        { name: "a.pdf", bytes: u8("one") },
        { name: "a-1.pdf", bytes: u8("two") },
        { name: "a.pdf", bytes: u8("three") },
        { name: "A-2.pdf", bytes: u8("four") },
      ]),
    );
    expect(entry(out, "a.pdf")).toBe("one");
    expect(entry(out, "a-1.pdf")).toBe("two");
    expect(entry(out, "a-2.pdf")).toBe("three");
    expect(entry(out, "A-2-1.pdf")).toBe("four");
  });
});
