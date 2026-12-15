import { describe, it, expect } from "vitest";
import { detectType, mimeFor, withSuffix } from "./detect";

function bytes(...vals: number[]): Uint8Array {
  return new Uint8Array(vals);
}

describe("detectType", () => {
  it("ignores frame markers after the end of a WebP or PNG container", () => {
    const webp = atob("UklGRhwAAABXRUJQVlA4TA8AAAAvAAAAAAcQ/Y/+ByKi/wEAQU5NRgAAAAA=");
    expect(detectType(Uint8Array.from(webp, (c) => c.charCodeAt(0)))).toEqual({
      kind: "image",
      format: "webp",
    });
    const extended = Uint8Array.from(webp, (c) => c.charCodeAt(0));
    new DataView(extended.buffer).setUint32(4, extended.length - 8, true);
    expect(detectType(extended)).toBe("animated-image");
    const png = atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAoAAAABCAIAAABol6gpAAAAC0lEQVR4nGNgwAsAAB8AAYD9Q9oAAAAASUVORK5CYII=",
    );
    const trailing = png + "\0\0\0\x08acTL";
    expect(detectType(Uint8Array.from(trailing, (c) => c.charCodeAt(0)))).toEqual({
      kind: "image",
      format: "png",
    });
    const inside = png.slice(0, 33) + "\0\0\0\x08acTL" + "\0".repeat(12) + png.slice(33);
    expect(detectType(Uint8Array.from(inside, (c) => c.charCodeAt(0)))).toBe("animated-image");
  });

  it("distinguishes animated WebP, PNG and GIF from still images", () => {
    const animations = [
      "UklGRogAAABXRUJQVlA4WAoAAAACAAAAAAAAAAAAQU5JTQYAAAAAAAAAAABBTk1GKgAAAAAAAAAAAAAAAAAAAGQAAABWUDhMEQAAAC8AAAAABxD9j/4H/4GI6H8AAEFOTUYqAAAAAAAAAAAAAAAAAAAAZAAAAFZQOEwRAAAALwAAAAAH0P+I/gf/gYjofwAA",
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAABAAAAAQAAAAAAAAAAAAEACgAAWn8w0AAAAAxJREFUeJxj+M/AAAADAQEAyf6S7wAAABpmY1RMAAAAAQAAAAEAAAABAAAAAAAAAAAAAQAKAADBDNoEAAAAEGZkQVQAAAACeJxjYPjPAAACAgEAGz+uYAAAAABJRU5ErkJggg==",
      "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAkQBACwAAAAAAQABAAACAkwBADs=",
    ];
    for (const data of animations) {
      expect(detectType(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)))).toBe(
        "animated-image",
      );
    }

    // A single GIF frame with two commas inside a comment is still unsupported.
    const gif = atob("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAkQBADs=");
    const comment = "!\xfe\x02,,\x00";
    const still = gif.slice(0, 19) + comment + gif.slice(19);
    expect(detectType(Uint8Array.from(still, (c) => c.charCodeAt(0)))).toBeNull();
    const webp = new TextEncoder().encode("RIFF....WEBPJUNK\x05\0\0\0ANMF!\0");
    expect(detectType(webp)).toEqual({ kind: "image", format: "webp" });
    const animated = new Uint8Array([...webp, ...new TextEncoder().encode("ANMF\0\0\0\0")]);
    expect(detectType(animated)).toBe("animated-image");
  });

  it("detects PDF by %PDF", () => {
    expect(detectType(bytes(0x25, 0x50, 0x44, 0x46, 0x2d))).toEqual({
      kind: "pdf",
      format: "pdf",
    });
  });

  it("detects PNG by signature", () => {
    expect(detectType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00))).toEqual({
      kind: "image",
      format: "png",
    });
  });

  it("detects JPEG by SOI + marker", () => {
    expect(detectType(bytes(0xff, 0xd8, 0xff, 0xe0))).toEqual({
      kind: "image",
      format: "jpeg",
    });
  });

  it("detects WebP by RIFF....WEBP", () => {
    const b = bytes(
      0x52,
      0x49,
      0x46,
      0x46, // RIFF
      0x00,
      0x00,
      0x00,
      0x00, // size (ignored)
      0x57,
      0x45,
      0x42,
      0x50, // WEBP
    );
    expect(detectType(b)).toEqual({ kind: "image", format: "webp" });
  });

  it("does not mistake a bare RIFF (e.g. WAV) for WebP", () => {
    const wav = bytes(
      0x52,
      0x49,
      0x46,
      0x46,
      0x00,
      0x00,
      0x00,
      0x00,
      0x57,
      0x41,
      0x56,
      0x45, // WAVE
    );
    expect(detectType(wav)).toBeNull();
  });

  it("returns null for an unsupported format", () => {
    expect(detectType(bytes(0x00, 0x01, 0x02, 0x03))).toBeNull();
  });

  it("returns null for an empty buffer", () => {
    expect(detectType(bytes())).toBeNull();
  });
});

describe("mimeFor", () => {
  it("maps every format", () => {
    expect(mimeFor("pdf")).toBe("application/pdf");
    expect(mimeFor("png")).toBe("image/png");
    expect(mimeFor("jpeg")).toBe("image/jpeg");
    expect(mimeFor("webp")).toBe("image/webp");
  });
});

describe("withSuffix", () => {
  it("inserts before the extension", () => {
    expect(withSuffix("passeport.pdf", "filigrane")).toBe("passeport-filigrane.pdf");
  });

  it("handles names without an extension", () => {
    expect(withSuffix("scan", "filigrane")).toBe("scan-filigrane");
  });

  it("handles dotfiles without treating the leading dot as an extension", () => {
    expect(withSuffix(".htaccess", "x")).toBe(".htaccess-x");
  });

  it("uses the last dot for multi-dotted names", () => {
    expect(withSuffix("a.b.png", "wm")).toBe("a.b-wm.png");
  });
});
