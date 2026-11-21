/**
 * A PASSWORD CHANGE SIGNS OUT EVERY OTHER SESSION.
 *
 * One login signs in twice (two devices). One of them changes the password. The other device's session stops working at
 * once, the old cookie of the device that made the change stops working too, and the new cookie it was handed works.
 * A change with the wrong current password is refused and changes nothing.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import express from "express";
import type { Server } from "node:http";
import { one, rawSql } from "./helpers";

let server: Server, base = "", email = "";
const OLD = "the-first-password", NEW = "a-second-password";

const post = (path: string, body: unknown, cookie?: string) => fetch(`${base}${path}`, {
  method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body),
});
/** The session cookie a response set, as "name=value". */
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0];
const tokenOf = (cookie: string) => decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1));

beforeAll(async () => {
  email = `sessions-${process.pid}-${Date.now().toString(36)}@lifecycle.test`;
  await one(`insert into users (email, "passwordHash", name, role) values ($1, $2, 'Session Owner', 'user') returning id`, [email, await bcrypt.hash(OLD, 4)]);
  const { registerAuthRoutes } = await import("../../server/_core/auth");
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  registerAuthRoutes(app);
  await new Promise<void>((ok) => { server = app.listen(0, "127.0.0.1", () => ok()); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => { await new Promise((ok) => server.close(ok)); await rawSql().end({ timeout: 2 }); });

describe("a password change ends every other session", () => {
  it("signs out the other device and keeps this one signed in", async () => {
    const { verifyToken } = await import("../../server/_core/auth");
    const laptop = await post("/api/auth/login", { email, password: OLD });
    const phone = await post("/api/auth/login", { email, password: OLD });
    expect(laptop.status).toBe(200);
    expect(phone.status).toBe(200);
    const laptopCookie = cookieOf(laptop), phoneCookie = cookieOf(phone);
    expect(await verifyToken(tokenOf(laptopCookie))).not.toBeNull();
    expect(await verifyToken(tokenOf(phoneCookie))).not.toBeNull();

    // The wrong current password: refused, and both sessions still stand.
    const wrong = await post("/api/auth/change-password", { currentPassword: "not-it", newPassword: NEW }, laptopCookie);
    expect(wrong.status).toBe(403);
    expect(await verifyToken(tokenOf(phoneCookie))).not.toBeNull();
    // Not signed in at all: refused.
    expect((await post("/api/auth/change-password", { currentPassword: OLD, newPassword: NEW })).status).toBe(401);

    const changed = await post("/api/auth/change-password", { currentPassword: OLD, newPassword: NEW }, laptopCookie);
    expect(changed.status).toBe(200);
    const fresh = cookieOf(changed);
    // The phone is signed out, the laptop's old cookie is dead, and the cookie handed back works.
    expect(await verifyToken(tokenOf(phoneCookie))).toBeNull();
    expect(await verifyToken(tokenOf(laptopCookie))).toBeNull();
    expect(await verifyToken(tokenOf(fresh))).not.toBeNull();

    // The old password no longer signs in; the new one does.
    expect((await post("/api/auth/login", { email, password: OLD })).status).toBe(401);
    expect((await post("/api/auth/login", { email, password: NEW })).status).toBe(200);
  });
});
