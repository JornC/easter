// The ice age assets travel as one binary pack, split over script files next to easter.js. Nexus sends no CORS
// headers, so a script tag is the only way to load them from there.

export const PACK_CHUNKS = 6;
export const PACK_FILES = ["fields.bin", "hebrides.mp3", "thumb.jpg"] as const;
export const PACK_MAGIC = "ICEPACK1";
export const CHUNK_CALLBACK = "__MAP_GAME_ICE_CHUNK__";

export function chunkName(i: number): string {
  return `ice-${i}.js`;
}
