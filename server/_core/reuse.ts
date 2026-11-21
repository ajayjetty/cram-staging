/**
 * How long a reused prompt stays reusable. Claude's default is five minutes; "1h" keeps it
 * an hour, at twice the input price to set up instead of 1.25x (measured
 * 2026-09-26 on the brokerage's ability list: $0.29 to set up against $0.18, then under a
 * cent a turn either way). An owner who writes every ten or twenty minutes pays the setup
 * on nearly every turn at five minutes and once an hour at "1h". LLM_CACHE_TTL=1h switches.
 */
export function reuseMark(): { type: "ephemeral"; ttl?: "1h" } {
  return (process.env.LLM_CACHE_TTL ?? "").trim() === "1h" ? { type: "ephemeral", ttl: "1h" } : { type: "ephemeral" };
}

/**
 * THE CHAT TURN'S FIXED PART, KEPT AN HOUR (the owner, 10-25: "1-hour cache: A, tools-and-rules only"): the tools sent up front and
 * the rules with the index, the same on every turn, are kept for an hour; his conversation and the turn's own message stay five
 * minutes. Measured on 10-24 (e-cache-1024): 5 of the day's 8 full rewrites of the fixed part came after 7 to 21 minute gaps, which
 * an hour keeps; about 15 to 16% of that day's cost. CHAT_FIXED_CACHE_TTL=5m switches it back to five minutes.
 */
export function fixedPartMark(): { type: "ephemeral"; ttl?: "1h" } {
  return (process.env.CHAT_FIXED_CACHE_TTL ?? "").trim() === "5m" ? { type: "ephemeral" } : { type: "ephemeral", ttl: "1h" };
}

