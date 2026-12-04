/**
 * A FILE'S LINK OPENS FOR THE ACCOUNT THAT HOLDS IT, AND FOR NO OTHER. Over HTTP, behind the gate the server mounts first. The routes are
 * not on the list of those that start outside every account, so each reads inside the signed-in account's own scope.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import express from "express";
import type { Server } from "node:http";
import { newBusiness, one, rawSql, rows } from "./helpers";

let server: Server, base = "";
const WORD = "made-up-pass";
beforeAll(async () => {
  process.env.FILE_STORAGE = "local";
  process.env.JWT_SECRET = "a-test-secret-for-signing-file-addresses";
  const { entryPointGate } = await import("../../server/_core/entryPoints");
  const { registerAuthRoutes } = await import("../../server/_core/auth");
  const { registerReviewFileRoute } = await import("../../server/reviewFileRoute");
  const { registerUploadWorkbookRoute } = await import("../../server/verticals/realestate/uploadWorkbookRoute");
  const app = express();
  app.use(entryPointGate, express.json(), cookieParser());
  registerAuthRoutes(app); registerReviewFileRoute(app); registerUploadWorkbookRoute(app);
  (await import("../../server/verticals/realestate/public")).registerDeliverableRoutes(app);
  (await import("../../server/verticals/realestate/owners")).registerOwnerPageRoutes(app);
  // What a read with no account named finds on a shared link: the accounts whose contacts it can see.
  app.get("/d/:slug/seen", async (_req, res) => {
    const { getSql } = await import("../../server/db");
    const seen = await ((await getSql()) as unknown as { unsafe: (q: string) => Promise<Array<{ businessId: number }>> }).unsafe(`select distinct "businessId" from customers`);
    res.json(seen.map((r) => r.businessId));
  });
  await new Promise<void>((ok) => { server = app.listen(0, "127.0.0.1", () => ok()); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => { await new Promise((ok) => server.close(ok)); await rawSql().end({ timeout: 2 }); });

async function signedIn(userId: number) {
  const { email } = (await rows<{ email: string }>(`update users set "passwordHash" = $1 where id = $2 returning email`, [await bcrypt.hash(WORD, 4), userId]))[0];
  const r = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: WORD }) });
  const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
  return (path: string) => fetch(`${base}${path}`, { headers: { cookie }, redirect: "manual" });
}

it("a file's link opens for its own account and not for another", async () => {
  const { declaredEntryPoint } = await import("../../server/_core/entryPoints");
  const a = await newBusiness("files-a"), b = await newBusiness("files-b");
  const doc = await one<{ id: number }>(`insert into "businessDocuments" ("businessId", "fileName", "extractedText", "fileKey") values ($1, 'lease.pdf', 'made up', 'docs/lease.pdf') returning id`, [a.bizId]);
  const review = await one<{ id: number }>(`insert into "reviewItems" ("businessId", kind, title, "fileKey") values ($1, 'fill_contract', 'A lease', 'docs/lease.pdf') returning id`, [a.bizId]);
  const own = await signedIn(a.userId), other = await signedIn(b.userId);
  for (const path of [`/api/business-file/${doc.id}`, `/api/review-file/${review.id}`]) {
    expect(declaredEntryPoint(path), path).toBe(false);
    const opened = await own(path);
    expect(opened.status, path).toBe(302);
    expect(opened.headers.get("location"), path).toContain("lease.pdf");
    expect((await other(path)).status, path).toBe(404);
    expect((await fetch(`${base}${path}`, { redirect: "manual" })).headers.get("location"), path).toContain("/signin");
  }
  expect((await own(`/api/upload-workbook/${doc.id}`)).status).toBe(200);
  expect((await other(`/api/upload-workbook/${doc.id}`)).status).toBe(404);
});

it("a shared document opens by its link, reads only its own account, and a held one opens for its owner alone", async () => {
  const a = await newBusiness("shared-a"), b = await newBusiness("shared-b");
  for (const x of [a, b]) await rows(`insert into customers ("businessId", name) values ($1, 'Made Up')`, [x.bizId]);
  const share = async (status: string) => {
    const slug = `compare-${status.slice(0, 5).replace("_", "")}-${a.bizId}-made-up`;
    await rows(`insert into deliverables ("businessId", kind, title, status, slug, sections) values ($1, 'om_comparison', 'Two buildings', $2, $3, $4)`,
      [a.bizId, status, slug, { title: "Two buildings", aName: "1 Larch", bName: "2 Larch", aSource: "a.pdf", bSource: "b.pdf", rows: [], preparedOn: null }]);
    return `/d/${slug}`;
  };
  const ready = await share("ready"), held = await share("needs_owner");
  const own = await signedIn(a.userId), other = await signedIn(b.userId);
  const anyone = (path: string) => fetch(`${base}${path}`, { redirect: "manual" });

  for (const open of [anyone, own, other]) {
    const page = await open(ready);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("2 Larch");
    expect(await (await open(`${ready}/seen`)).json()).toEqual([a.bizId]);
  }
  expect((await own(held)).status).toBe(200);
  expect((await other(held)).status).toBe(404);
  expect((await anyone(held)).headers.get("location")).toContain("/signin");
  expect((await anyone("/d/no-such-link-here")).status).toBe(404);
});

it("a building owner's page opens by its link with their name on it", async () => {
  const a = await newBusiness("owner-page");
  const owner = await one<{ id: number }>(`insert into customers ("businessId", name) values ($1, 'Orla Whitcombe') returning id`, [a.bizId]);
  const slug = `owner-whitcombe-${a.bizId}`;
  await rows(`insert into "ownerPages" ("businessId", "contactId", slug) values ($1, $2, $3)`, [a.bizId, owner.id, slug]);
  const page = await fetch(`${base}/o/${slug}`);
  expect(page.status).toBe(200);
  expect(await page.text()).toContain("Orla Whitcombe");
  expect((await fetch(`${base}/o/owner-nobody-here`)).status).toBe(404);
});
