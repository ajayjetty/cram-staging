/**
 * HIS FILE STORE, STOOD IN (server/storage.ts): kept in memory for the run, so a template's bytes and a drafted letter's bytes are
 * put and read back as production's store does, and nothing leaves this machine. Test code only.
 *   vi.mock("../../server/storage", async (o) => (await import("./storageStandIn")).storageStandIn(await o()));
 */
export const stored = new Map<string, { bytes: Buffer; contentType: string }>();
let n = 0;
export function storageStandIn(real: Record<string, unknown>) {
  return {
    ...real,
    isStorageConfigured: () => true,
    storagePut: async (relKey: string, data: Buffer | Uint8Array | string, contentType = "application/octet-stream") => {
      const key = `${relKey}-${++n}`;
      stored.set(key, { bytes: Buffer.isBuffer(data) ? data : Buffer.from(data as never), contentType });
      return { key, url: `http://127.0.0.1/stand-in/${encodeURIComponent(key)}` };
    },
    storageGetBytes: async (key: string) => { const f = stored.get(key); if (!f) throw new Error(`not in the stand-in store: ${key}`); return f.bytes; },
    storageGetSignedUrl: async (key: string) => `http://127.0.0.1/stand-in/${encodeURIComponent(key)}`,
    storageRemove: async (key: string) => stored.delete(key),
  };
}
