import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, Plugin } from "vite";
import { CHUNK_CALLBACK, chunkName, PACK_CHUNKS, PACK_FILES, PACK_MAGIC } from "./src/ice/pack";

/** Writes the ice age assets as ice-0.js ... ice-5.js next to easter.js (see src/ice/pack.ts). */
function icePack(): Plugin {
  const path = (name: string) => resolve("assets/ice", name);
  return {
    name: "ice-pack",
    buildStart() {
      PACK_FILES.forEach((name) => this.addWatchFile(path(name)));
    },
    generateBundle() {
      const files = PACK_FILES.map((name) => readFileSync(path(name)));
      const toc: Record<string, [number, number]> = {};
      let offset = 0;
      PACK_FILES.forEach((name, i) => {
        toc[name] = [offset, files[i].length];
        offset += files[i].length;
      });
      const head = Buffer.from(JSON.stringify(toc));
      const length = Buffer.alloc(4);
      length.writeUInt32LE(head.length);
      const pack = Buffer.concat([Buffer.from(PACK_MAGIC), length, head, ...files]);
      const size = Math.ceil(pack.length / PACK_CHUNKS);
      for (let i = 0; i < PACK_CHUNKS; i++) {
        const part = pack.subarray(i * size, (i + 1) * size).toString("base64");
        this.emitFile({
          type: "asset",
          fileName: chunkName(i),
          source: `window.${CHUNK_CALLBACK}&&window.${CHUNK_CALLBACK}(${i},"${part}");\n`,
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [icePack()],
  build: {
    lib: {
      entry: "src/main.ts",
      name: "MapGame",
      fileName: () => "easter.js",
      formats: ["iife"],
    },
    rollupOptions: {
      external: ["ol"],
      output: {
        globals: {
          ol: "ol",
        },
      },
    },
    minify: true,
    sourcemap: false,
    outDir: "dist",
    emptyOutDir: true,
  },
});
