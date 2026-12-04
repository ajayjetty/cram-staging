/**
 * AN UPLOAD'S WORKBOOK AS A SPREADSHEET TO SAVE (phase 9; shared/workbook.ts workbookHref): GET /api/upload-workbook/<upload>.
 *
 * Written on each request from the stored rows (uploadWorkbook.ts), so the file holds the rows the panel shows. Who asks is
 * known one of two ways: the web's sign-in cookie, or, for the phone (which opens the address in its browser, where its
 * sign-in does not travel), a key the phone asked for while signed in (workbookKey): signed with the app's own secret, for
 * that one upload and that person, good for 15 minutes. The upload is looked up among THIS account's uploads only.
 */
import type { Express, Request, Response } from "express";
import { SignJWT, jwtVerify } from "jose";
import { verifyToken } from "../../_core/auth";
import { COOKIE_NAME } from "../../../shared/const";
import { workbookFileName } from "../../../shared/workbook";
import { getBusinessByUserId } from "../../db";
import { optionalRead } from "../../notRead";
import { outsideScope, withBusinessScope } from "../../tenant";
import { UploadNotFound, uploadWorkbook, uploadWorkbookXlsx } from "./uploadWorkbook";

const KEY = new TextEncoder().encode(process.env.JWT_SECRET ?? "dev-secret-change-in-production");
const USE = "upload-workbook";
const KEY_LIFE = "15m";

/** A key for one person to save one upload's spreadsheet, good for 15 minutes. */
export async function workbookKey(userId: number, documentId: number): Promise<string> {
  return new SignJWT({ userId, doc: documentId, use: USE }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(KEY_LIFE).sign(KEY);
}
/** The person a key is for, when it is a workbook key for this upload and still good; null otherwise. */
async function keyHolder(key: string, documentId: number): Promise<number | null> {
  try {
    const { payload } = await jwtVerify(key, KEY);
    return payload.use === USE && payload.doc === documentId && typeof payload.userId === "number" ? payload.userId : null;
  } catch { return null; } // parse-only: a key that does not verify is not a key
}

export function registerUploadWorkbookRoute(app: Express): void {
  app.get("/api/upload-workbook/:id", async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).send("That link is not valid.");
    const key = typeof req.query.k === "string" ? req.query.k : "";
    const cookie = req.cookies?.[COOKIE_NAME];
    const userId = key ? await keyHolder(key, id)
      : cookie ? (await outsideScope(() => verifyToken(cookie)).catch((e) => optionalRead("the sign-in token (it is asked again)", e)))?.userId ?? null : null;
    if (userId == null) return key ? res.status(403).send("That link has run out. Open the table again and press Download.") : res.redirect(`/signin?return=${encodeURIComponent(req.originalUrl)}`);
    let biz: Awaited<ReturnType<typeof getBusinessByUserId>>;
    try { biz = await outsideScope(() => getBusinessByUserId(userId)); } catch (e) {
      console.error(`[upload-workbook] the account could not be read for ${id}:`, (e as Error)?.message);
      return res.status(502).send("The table could not be made right now, try again in a moment.");
    }
    if (!biz) return res.status(404).send("No business found.");
    try {
      const wb = await withBusinessScope(biz.id, () => uploadWorkbook(biz!.id, id));
      const file = await uploadWorkbookXlsx(wb);
      const name = workbookFileName(wb.fileName);
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="${name.split('"').join("")}"; filename*=UTF-8''${encodeURIComponent(name)}`);
      res.setHeader("Cache-Control", "no-store");
      return res.send(file);
    } catch (e) {
      if (e instanceof UploadNotFound) return res.status(404).send("That file is not on this account.");
      console.error(`[upload-workbook] biz=${biz.id} upload=${id} not made:`, (e as Error)?.message);
      return res.status(502).send("The table could not be made right now, try again in a moment.");
    }
  });
}
