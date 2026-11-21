/**
 * THE FIELDS HE ADDED, FOR SETTINGS (G3.12, typed custom fields, 10-17): every field on file, by the kind of record it is
 * on, each said as he reads it ("roll-up doors (count)"). Read only; a field is added from chat (op add_field) and taken off
 * with undo. The web and the phone read the same shape (rule 10).
 */
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getBusinessByUserId } from "../db";
import { fieldSaid, fieldsOf } from "../entities/customFields";

export const customFieldsRouter = router({
  list: protectedProcedure
    .input(z.object({ entity: z.string().trim().min(1).max(40).optional() }).optional())
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      const { allEntities } = await import("../entities/registry");
      const kinds = await allEntities();
      const defs = await fieldsOf(biz.id, input?.entity);
      return defs.map((d) => ({
        id: d.id,
        entity: d.entity,
        /** What he calls the kind of record ("listing", "building"). */
        recordKind: kinds.get(d.entity)?.label ?? d.entity,
        key: d.key,
        label: d.label,
        type: d.type,
        unit: d.unit,
        choices: d.choices,
        /** The field as he reads it: "roll-up doors (count)". */
        said: fieldSaid(d),
        createdAt: d.createdAt,
      }));
    }),
});
