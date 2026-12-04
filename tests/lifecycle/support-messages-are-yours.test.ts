/** AN ACCOUNT READS ONLY ITS OWN SUPPORT MESSAGES. The view across accounts is for staff, and a staff login sees only the accounts given to it. */
import { afterAll, expect, it } from "vitest";
import { newBusiness, rawSql, rows } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

it("an account reads only its own support messages, and only staff given it see them too", async () => {
  const { appRouter } = await import("../../server/routers");
  const { getUserById } = await import("../../server/db");
  const a = await newBusiness("support-a"), b = await newBusiness("support-b"), staff = await newBusiness("support-staff"), other = await newBusiness("support-other");
  await rows(`update users set role = 'admin' where id = any($1)`, [[staff.userId, other.userId]]);
  await rows(`update businesses set "accountManagerId" = $1 where id = $2`, [staff.userId, a.bizId]);
  const as = async (userId: number) => appRouter.createCaller({ req: { headers: {}, cookies: {} } as never, res: { setHeader() {}, cookie() {} } as never, user: (await getUserById(userId)) as never }).support;

  const words = "My rent roll for 12 Larch Street will not open";
  await (await as(a.userId)).send({ message: words });
  expect((await (await as(a.userId)).list()).map((m) => m.message)).toEqual([words]);
  expect(await (await as(b.userId)).list()).toEqual([]);
  await expect((await as(b.userId)).opsThreads()).rejects.toThrow("This is for our team.");
  await expect((await as(b.userId)).reply({ businessId: a.bizId, message: "hello" })).rejects.toThrow("This is for our team.");

  expect(JSON.stringify(await (await as(staff.userId)).opsThreads())).toContain(words);
  expect(JSON.stringify(await (await as(other.userId)).opsThreads())).not.toContain(words);
  await expect((await as(other.userId)).reply({ businessId: a.bizId, message: "hello" })).rejects.toThrow("No such business");
});
