/**
 * Every vertical module the product has.
 *
 * ADDING A TRADE IS ONE LINE IN THE ARRAY BELOW.
 *
 * That is the whole point of this file and the thing worth protecting. Before it, a new
 * trade had to be remembered in eleven places across shared code, seven of them inside
 * one very large file, and every one of those was a chance to half-register a module and
 * not find out until a customer did.
 *
 * A module appears here only when a real customer in that trade has described their work.
 * The list is short because exactly one such call has happened.
 */
import type { TradeHooks } from "./types";
import type { VerticalModule } from "./types";
import { REAL_ESTATE_MODULE, REAL_ESTATE_ROUTERS } from "./realestate";

const MODULES: VerticalModule[] = [
  REAL_ESTATE_MODULE,
];

/** By vertical key. Null for a trade with no module, which is every trade but one. */
export function moduleById(id: string | null | undefined): VerticalModule | null {
  if (!id) return null;
  return MODULES.find(m => m.id === id) ?? null;
}

export function allModules(): VerticalModule[] {
  return MODULES;
}

export function moduleIds(): string[] {
  return MODULES.map(m => m.id);
}

/**
 * Every module's routers, composed statically so the client keeps its types.
 *
 * Deliberately a literal rather than a reduce over MODULES: tRPC infers the client API
 * from this object's shape, and anything dynamic collapses it to a string index, which
 * takes `trpc.deals` away from every screen. Adding a trade adds one spread here.
 */
export const MODULE_ROUTERS = {
  ...REAL_ESTATE_ROUTERS,
};

/** One of the questions shared code puts to a trade. Throws when no trade answers it: that is never an empty answer. */
export function tradeHook<K extends keyof TradeHooks>(name: K): TradeHooks[K] {
  const hook = allModules().map((m) => m.hooks?.[name]).find(Boolean);
  if (!hook) throw new Error(`No module on this server answers ${name}.`);
  return hook as TradeHooks[K];
}
