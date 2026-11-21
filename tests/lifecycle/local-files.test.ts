/**
 * FILES KEPT ON THIS MACHINE'S DISK (FILE_STORAGE=local) AND MODULES THAT ARE SWITCHED OFF, THROUGH THE REAL ROUTES.
 *
 * Storage: a file is written and read back; a name is never written over; a private file opens only by an address this
 * server signed, and not after it expires or with a changed signature; a public bucket's file opens by its address; a
 * private bucket's file never opens by the public address; a path that leaves the storage folder is refused.
 *
 * Modules: with the default settings, the addresses of the inbox, phone answering and front of house, and the procedures
 * a visitor could call with no login, answer "not found" before any handler runs, and a core address is let through.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

let server: Server, base = "", dir = "";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "cram-files-"));
  // Set before the settings module is first read: this test's server keeps its files in a folder of its own.
  process.env.FILE_STORAGE = "local";
  process.env.FILE_STORAGE_DIR = dir;
  process.env.JWT_SECRET = "a-test-secret-for-signing-file-addresses";
  delete process.env.CRAM_MODULES;
  const app = express();
  // Bound first, so the server's own address is what file addresses are built on.
  await new Promise<void>((ok) => { server = app.listen(0, "127.0.0.1", () => ok()); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  process.env.APP_URL = base;
  // The very gate the server mounts first (server/_core/index.ts).
  const { moduleGate } = await import("../../server/_core/modules");
  app.use(moduleGate);
  const { registerLocalFiles } = await import("../../server/_core/localFiles");
  registerLocalFiles(app);
  app.all("*", (_req, res) => { res.status(200).json({ reached: true }); });
});
afterAll(async () => { await new Promise((ok) => server.close(ok)); rmSync(dir, { recursive: true, force: true }); });

describe("files on this machine's disk", () => {
  it("keeps a file, reads it back, and never writes over a name", async () => {
    const { ENV } = await import("../../server/_core/env");
    const { storagePut, storageGetBytes, storageRemove, isStorageConfigured, localPathOf } = await import("../../server/storage");
    expect(ENV.fileStorage).toBe("local");
    expect(isStorageConfigured()).toBe(true);
    const a = await storagePut("biz-1/lease #2.pdf", Buffer.from("the first file"), "application/pdf", { bucket: ENV.supabaseDocsBucket });
    const b = await storagePut("biz-1/lease #2.pdf", Buffer.from("the second file"), "application/pdf", { bucket: ENV.supabaseDocsBucket });
    // The same name twice is two files, each with its own bytes.
    expect(a.key).not.toBe(b.key);
    expect((await storageGetBytes(a.key)).toString()).toBe("the first file");
    expect((await storageGetBytes(b.key)).toString()).toBe("the second file");
    // A path that would leave the storage folder is refused.
    expect(() => localPathOf("../outside.txt")).toThrow();
    expect(() => localPathOf(`${ENV.supabaseDocsBucket}/../../outside.txt`)).toThrow();
    await expect(storageGetBytes("../../etc/hosts")).rejects.toThrow();
    // Removing: true for a file that was there, false for one already gone.
    expect(await storageRemove(b.key)).toBe(true);
    expect(await storageRemove(b.key)).toBe(false);
    await expect(storageGetBytes(b.key)).rejects.toThrow();
  });

  it("opens a private file only by a signed address that has not expired", async () => {
    const { ENV } = await import("../../server/_core/env");
    const { storagePut, storageGetSignedUrl } = await import("../../server/storage");
    const doc = await storagePut("biz-1/private notes.txt", "for the owner only", "text/plain", { bucket: ENV.supabaseDocsBucket });
    const signed = await storageGetSignedUrl(doc.key, 60);
    expect(signed.startsWith(base)).toBe(true);
    const ok = await fetch(signed);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("for the owner only");
    // A changed signature, a changed expiry, no signature, and the public address: none opens it.
    const url = new URL(signed);
    // One character of the signature changed, whatever it was.
    const token = url.searchParams.get("token")!;
    const tampered = new URL(signed); tampered.searchParams.set("token", `${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`);
    const later = new URL(signed); later.searchParams.set("expires", String(Number(url.searchParams.get("expires")) + 3600));
    const bare = `${url.origin}${url.pathname}`;
    expect((await fetch(tampered)).status).toBe(403);
    expect((await fetch(later)).status).toBe(403);
    expect((await fetch(bare)).status).toBe(403);
    expect((await fetch(doc.url)).status).toBe(404);
    // An address signed for a time already past is refused.
    const expired = await storageGetSignedUrl(doc.key, -10);
    expect((await fetch(expired)).status).toBe(403);
  });

  it("opens a public bucket's file by its address", async () => {
    const { ENV } = await import("../../server/_core/env");
    const { storagePut } = await import("../../server/storage");
    const img = await storagePut("biz-1/logo.txt", "a public picture", "text/plain", { bucket: ENV.supabaseImageBucket });
    const res = await fetch(img.url);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("a public picture");
    expect((await fetch(`${base}/files/storage/v1/object/public/${ENV.supabaseImageBucket}/no-such-file.txt`)).status).toBe(404);
  });
});

describe("a module that is switched off has no address", () => {
  it("answers not found for the inbox, phone answering and front of house, and lets the core through", async () => {
    const off: Array<[string, string]> = [
      ["/api/twilio/voice", "Phone answering"], ["/api/twilio/voice/turn", "Phone answering"],
      ["/api/twilio/sms/inbound", "The inbox"], ["/api/email/inbound", "The inbox"], ["/api/sam/12/chat", "The inbox"],
      ["/api/social/webhook", "Front of house"],
      // The procedures a visitor could call with no login, alone and inside a batch of several.
      ["/api/trpc/reviewAssist.wall", "Front of house"], ["/api/trpc/auto.publicInspection", "Front of house"],
      ["/api/trpc/coMarketing.getInvite", "Front of house"], ["/api/trpc/geo.publicAudit", "Front of house"],
      ["/api/trpc/supportChat.startSession", "The inbox"], ["/api/trpc/auth.me,supportChat.sendMessage", "The inbox"],
    ];
    for (const [path, words] of off) {
      const res = await fetch(`${base}${path}`, { method: "POST" });
      expect(res.status, path).toBe(404);
      expect(((await res.json()) as { error: string }).error, path).toBe(`${words} is switched off on this server.`);
    }
    const core = await fetch(`${base}/api/trpc/dashboard.today`);
    expect(core.status).toBe(200);
    // A signed-in owner's procedure of the same group is not a public address, and is let through to its own login check.
    expect((await fetch(`${base}/api/trpc/supportChat.listActiveSessions`)).status).toBe(200);
    // Switched on by the builder's own setting, the same address is let through.
    process.env.CRAM_MODULES = "file-reading,form-filling,real-estate,inbox";
    try { expect((await fetch(`${base}/api/email/inbound`, { method: "POST" })).status).toBe(200); }
    finally { delete process.env.CRAM_MODULES; }
    expect((await fetch(`${base}/api/email/inbound`, { method: "POST" })).status).toBe(404);
  });
});
