/**
 * The registry: every kind of record a business has, and what may be done to each.
 *
 * Every registered entity contract is a kind (records/doors.ts), and every kind is a contract's (G3.15: the hand-written
 * kinds are gone): the horizontal ones belong to every business (contacts, tasks, appointments, campaigns, reviews, pages,
 * held messages, notes, photos, partners, documents), a trade's come from its module (its deals, its tenancies, its
 * repairs). A contract's own door rules are a thin entry on it (HORIZONTAL_DOORS, a module's `doors`); a trade's entry for a
 * horizontal contract takes the horizontal entry's place. Shared code reads the registry and never names a trade.
 */
import type { RecordKind } from "./types";
import { LINK_KINDS } from "./linkKinds";
import type { EntityContract } from "../entities/defineEntity";
import { entityRegistry } from "../entities/registry";
import { HORIZONTAL_DOORS } from "./horizontal";
import { doorsFor, type DoorOverlay } from "./doors";

type ModuleLike = {
  id?: string;
  doors?: DoorOverlay[];
  entities?: EntityContract[];
} | null | undefined;

const MADE = new WeakMap<object, RecordKind[]>();
let horizontalOnly: RecordKind[] | null = null;

/** Every registered contract, by name: the horizontal ones and the module's. */
export function contractsFor(module: ModuleLike): Map<string, EntityContract> {
  return entityRegistry(module ? [{ id: module.id ?? "module", entities: module.entities ?? [] }] : []);
}

/**
 * Every kind this business has: each registered contract's door. A trade's entry for a horizontal contract (a brokerage's
 * document door, with its replace) takes the horizontal entry's place. Made once per module.
 */
export function kindsFor(module: ModuleLike): RecordKind[] {
  const cached = module ? MADE.get(module) : horizontalOnly;
  if (cached) return cached;
  const trade = module?.doors ?? [];
  const taken = new Set(trade.flatMap((d) => d.entities));
  const made = doorsFor(contractsFor(module), [...HORIZONTAL_DOORS.filter((d) => !d.entities.some((e) => taken.has(e))), ...trade])
    // Each kind's link kinds, from the one table (linkKinds.ts, 2.10 B), on its door.
    .map((k) => (LINK_KINDS[k.kind] ? { ...k, links: LINK_KINDS[k.kind] } : k));
  if (module) MADE.set(module, made); else horizontalOnly = made;
  return made;
}
