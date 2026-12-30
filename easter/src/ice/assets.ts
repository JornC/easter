import { CHUNK_CALLBACK, chunkName, PACK_CHUNKS, PACK_FILES, PACK_MAGIC } from "./pack";

export interface IceAssets {
  fields: Uint8Array;
  music: Uint8Array;
  /** data: URL, the calculator's CSP allows those for images. */
  thumb: string;
}

const SCRIPT = document.currentScript as HTMLScriptElement | null;

let loading: Promise<IceAssets> | null = null;
const listeners = new Set<(done: number) => void>();
let done = 0;

/** Loads the pack once; onProgress hears how many of the chunks have arrived. */
export function loadAssets(onProgress: (done: number, total: number) => void): Promise<IceAssets> {
  const listener = (n: number) => onProgress(n, PACK_CHUNKS);
  listeners.add(listener);
  listener(done);
  if (!loading) {
    loading = fetchPack().catch((e) => {
      loading = null;
      done = 0;
      throw e;
    });
  }
  return loading.finally(() => listeners.delete(listener));
}

function fetchPack(): Promise<IceAssets> {
  if (!SCRIPT?.src) return Promise.reject(new Error("Cannot tell where easter.js came from"));
  const base = SCRIPT.src.replace(/[^/]*$/, "");
  const parts: (Uint8Array | null)[] = new Array(PACK_CHUNKS).fill(null);
  return new Promise<IceAssets>((resolve, reject) => {
    // One after another, so the loading hexagon fills as the bytes arrive.
    let tag: HTMLScriptElement | null = null;
    const finish = () => {
      delete (window as any)[CHUNK_CALLBACK];
      tag?.remove();
    };
    const fail = (message: string) => {
      finish();
      reject(new Error(message));
    };
    const next = (i: number) => {
      const src = base + chunkName(i);
      tag?.remove();
      tag = document.createElement("script");
      tag.src = src;
      tag.onerror = () => fail(`Could not load ${src}`);
      // A script has run by its load event: one that did not hand over its part (an error page, say) never will.
      tag.onload = () => {
        if (!parts[i]) fail(`${src} is not part of the ice age`);
      };
      document.head.appendChild(tag);
    };
    (window as any)[CHUNK_CALLBACK] = (i: number, data: string) => {
      if (parts[i]) return;
      const bin = atob(data);
      const bytes = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      parts[i] = bytes;
      done++;
      listeners.forEach((l) => l(done));
      if (i + 1 < PACK_CHUNKS) {
        next(i + 1);
        return;
      }
      finish();
      try {
        resolve(unpack(parts as Uint8Array[]));
      } catch (e) {
        reject(e);
      }
    };
    next(0);
  });
}

function unpack(parts: Uint8Array[]): IceAssets {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const all = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  const magic = new TextDecoder().decode(all.subarray(0, 8));
  if (magic !== PACK_MAGIC) throw new Error(`Unknown ice pack ${magic}`);
  const headLength = new DataView(all.buffer).getUint32(8, true);
  const toc: Record<string, [number, number]> = JSON.parse(new TextDecoder().decode(all.subarray(12, 12 + headLength)));
  const file = (name: (typeof PACK_FILES)[number]) => {
    const [offset, length] = toc[name];
    return all.subarray(12 + headLength + offset, 12 + headLength + offset + length);
  };
  const thumb = file("thumb.jpg");
  let bin = "";
  for (let k = 0; k < thumb.length; k += 0x8000) bin += String.fromCharCode(...thumb.subarray(k, k + 0x8000));
  return { fields: file("fields.bin"), music: file("hebrides.mp3"), thumb: `data:image/jpeg;base64,${btoa(bin)}` };
}
