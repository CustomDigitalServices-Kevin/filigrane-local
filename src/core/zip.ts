// ZIP packaging for the "download all" action, using fflate (MIT). Stored
// (no deflate) because the payloads are already-compressed PDF/JPEG/PNG/WebP:
// re-deflating them wastes CPU for no size gain.

import { zipSync } from "fflate";

export interface NamedBytes {
  name: string;
  bytes: Uint8Array;
}

/** Bundle files into a single ZIP, disambiguating duplicate names. */
export function zipFiles(files: readonly NamedBytes[]): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  const seen = new Map<string, number>();
  for (const file of files) {
    let name = file.name;
    // Uppercase unifies both forms of Greek sigma. Reserve generated names too.
    const key = name.toUpperCase();
    let count = seen.get(key) ?? 0;
    if (seen.has(key)) {
      const dot = file.name.lastIndexOf(".");
      const base = dot > 0 ? file.name.slice(0, dot) : file.name;
      const extension = dot > 0 ? file.name.slice(dot) : "";
      do {
        count++;
        name = `${base}-${String(count)}${extension}`;
      } while (seen.has(name.toUpperCase()));
      seen.set(key, count);
    }
    seen.set(name.toUpperCase(), 0);
    entries[name] = file.bytes;
  }
  return zipSync(entries, { level: 0 });
}
