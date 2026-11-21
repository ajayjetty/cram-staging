/**
 * THE SIDE LIST NEVER LOSES A TRADE'S SCREENS IN SILENCE (the desk, 10-10, from the build lane's sweep). Which
 * screens an account has follows its trade. When the trade could not be read the server answers "no trade", on
 * purpose: failing open would show another trade's screens. So Deals, Clients and Properties left the list for
 * up to a minute with nothing said. The caution stays; this says what the list shows instead. Pure.
 */
export type TradeAnswer = { module?: string | null; notRead?: boolean } | undefined;

/**
 * The account's trade for the side list, and whether it could not be read: the server said so (`notRead`), or
 * the request itself failed. While it is still loading, or when it was read and there is none, nothing is said.
 */
export function tradeForRail(data: TradeAnswer, failed: boolean): { mod: string | null; notRead: boolean } {
  if (failed || data?.notRead) return { mod: null, notRead: true };
  return { mod: data?.module ?? null, notRead: false };
}

/** What the list says where a trade's screens would be. */
export const TRADE_SCREENS_NOT_READ = "Some of your screens could not be read just now. Try again in a moment.";
