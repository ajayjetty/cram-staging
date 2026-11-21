/**
 * FILES KEPT ON THIS MACHINE'S DISK, SERVED BY THIS SERVER (FILE_STORAGE=local, server/storage.ts).
 *
 *   GET /files/storage/v1/object/public/<bucket>/<path>            a file in a public bucket (generated images, media)
 *   GET /files/storage/v1/object/sign/<bucket>/<path>?expires&token a private file, only by an address this server signed
 *
 * The addresses have the hosted storage service's own shape on purpose, so the rest of the code builds and recognises
 * them the same way whichever place the files are kept. A path that leaves the storage folder is refused.
 */
import type { Express, Request, Response } from "express";
import { existsSync } from "node:fs";
import { ENV } from "./env";
import { isPublicBucket, localPathOf, localSignatureHolds } from "../storage";

const PREFIX = "/files/storage/v1/object";

function send(res: Response, key: string): void {
  let file: string;
  try { file = localPathOf(key); } catch { res.status(400).json({ error: "Not a file address." }); return; }
  if (!existsSync(file)) { res.status(404).json({ error: "Not found." }); return; }
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.sendFile(file, { dotfiles: "deny" }, (err) => { if (err && !res.headersSent) res.status(404).json({ error: "Not found." }); });
}

export function registerLocalFiles(app: Express): void {
  if (ENV.fileStorage !== "local") return;
  app.get(`${PREFIX}/public/*`, (req: Request, res: Response) => {
    const key = decodeURIComponent(req.path.slice(`${PREFIX}/public/`.length));
    const bucket = key.split("/")[0] ?? "";
    // Only the public buckets are served openly; a private bucket never is, whatever the address says.
    if (!isPublicBucket(bucket)) { res.status(404).json({ error: "Not found." }); return; }
    send(res, key);
  });
  app.get(`${PREFIX}/sign/*`, (req: Request, res: Response) => {
    const key = decodeURIComponent(req.path.slice(`${PREFIX}/sign/`.length));
    const expires = Number(req.query.expires);
    if (!localSignatureHolds(key, expires, String(req.query.token ?? ""))) { res.status(403).json({ error: "This link has expired or is not valid." }); return; }
    send(res, key);
  });
}
