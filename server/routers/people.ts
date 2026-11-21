/**
 * People on an account and the Team view (New feature 83), for the web and the phone.
 *
 *   me         this login's role and what it may do, so a screen shows only what is allowed
 *   list       everyone on the account and the links not yet used        (people.manage)
 *   add        a person by name and email: the sign-up link comes back   (people.manage)
 *   cancelLink a link not yet used stops working                          (people.manage)
 *   remove     a person's login ends; their work goes back to the owner   (people.manage)
 *   names      the names on the account, for a "who has it" picker       (anyone on it)
 *   team       each person, the work they have and what they did         (anyone on it)
 *
 * Who may do what is asked of server/access.ts, never decided here.
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { forgetLogin, protectedProcedure, router } from "../_core/trpc";
import { getBusinessByUserId } from "../db";
import { allowedActions, can, ROLE_LABEL, type Action } from "../access";
import { addPerson, cancelLink, listPeople, removePerson, roleOnAccount } from "../people";
import { teamView } from "../teamActivity";
import { windowFrom } from "../entities/horizontal/businessViews";
import { modulePersonRemoved } from "../verticalModule";
import { namePossessive } from "../../shared/possessive";

/** The account and this login's role on it; refused when the role may not do `action`. */
async function accountFor(userId: number, action?: Action) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No account found." });
  const role = await roleOnAccount(userId, biz);
  if (action && !can(role, action)) throw new TRPCError({ code: "FORBIDDEN", message: "Only the account's owner can add or remove people." });
  return { biz, role };
}

export const peopleRouter = router({
  me: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { role: "owner" as const, roleLabel: ROLE_LABEL.owner, allowed: allowedActions("owner"), holder: true };
    const role = await roleOnAccount(ctx.user.id, biz);
    return { role, roleLabel: ROLE_LABEL[role], allowed: allowedActions(role), holder: biz.userId === ctx.user.id };
  }),

  list: protectedProcedure.query(async ({ ctx }) => {
    const { biz } = await accountFor(ctx.user.id, "people.manage");
    const out = await listPeople(biz.id);
    return { ...out, people: out.people.map((p) => ({ ...p, you: p.userId === ctx.user.id })) };
  }),

  add: protectedProcedure
    .input(z.object({ name: z.string().max(255), email: z.string().max(320) }))
    .mutation(async ({ ctx, input }) => {
      const { biz } = await accountFor(ctx.user.id, "people.manage");
      return addPerson(biz.id, ctx.user.id, input);
    }),

  cancelLink: protectedProcedure
    .input(z.object({ linkId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const { biz } = await accountFor(ctx.user.id, "people.manage");
      return { ok: await cancelLink(biz.id, input.linkId) };
    }),

  remove: protectedProcedure
    .input(z.object({ memberId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const { biz } = await accountFor(ctx.user.id, "people.manage");
      const out = await removePerson(biz.id, ctx.user.id, input.memberId);
      if (!out.ok) return out;
      forgetLogin(out.userId);
      // Their open work goes back to the owner, so nothing sits with someone who cannot sign in.
      const moved = await modulePersonRemoved(biz.id, out.userId, biz.userId).catch((e) => {
        console.warn(`[people] biz=${biz.id} could not give ${namePossessive(out.name)} work back: ${(e as Error)?.message}`);
        return -1;
      });
      console.log(`[people] biz=${biz.id} removed user ${out.userId}; ${moved} piece(s) of work back to the owner`);
      return { ok: true as const, name: out.name, moved: Math.max(0, moved), movedFailed: moved < 0 };
    }),

  names: protectedProcedure.query(async ({ ctx }) => {
    const { biz } = await accountFor(ctx.user.id);
    const { people } = await listPeople(biz.id);
    return people.map((p) => ({ userId: p.userId, name: p.name, you: p.userId === ctx.user.id }));
  }),

  team: protectedProcedure
    // The window as days back (the screen sends 1, 7 or 30).
    .input(z.object({ days: z.number().int().positive().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const { biz } = await accountFor(ctx.user.id);
      const { days, label } = windowFrom(/* rule4-ok: the page size or window when none is asked, not a record's value */ input?.days ?? 7);
      return teamView(biz.id, ctx.user.id, days, label);
    }),
});
