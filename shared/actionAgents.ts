/**
 * Action → crew attribution, shared between server and client.
 *
 * Moved out of server/routers.ts so missions, the Goals UI and the Activity Log can
 * attribute work to a crew member without importing the 9k-line router. The values in
 * ACTION_AGENT are `feed_agent_type` enum values (drizzle/schema.ts) and resolve to a
 * crew member via crewByAgentType (shared/crew.ts).
 */

export const ACTION_AGENT: Record<string, string> = {
  update_knowledge_base: "system",
  draft_partner_pitch: "co_marketing",
};

// Where each action's output lives: a step drills through to it via this link. A capability's link is its declaration's
// `page` (server/capabilities/define.ts), put here by its name when it is declared; only a tool that is no capability keeps
// a row here.
export const ACTION_ROUTE: Record<string, string> = {
  draft_partner_pitch: "/co-marketing",
};

/** The agent whose artifacts these actions are. Majority wins; first action breaks ties. */
export function agentForActions(actions: string[] | null | undefined): string | null {
  if (!actions?.length) return null;
  const counts = new Map<string, number>();
  for (const a of actions) {
    const agent = ACTION_AGENT[a];
    if (agent) counts.set(agent, (counts.get(agent) ?? 0) + 1);
  }
  if (!counts.size) return null;
  let best: string | null = null;
  let bestN = 0;
  for (const a of actions) {
    const agent = ACTION_AGENT[a];
    if (!agent) continue;
    const n = counts.get(agent)!;
    if (n > bestN) {
      best = agent;
      bestN = n;
    }
  }
  return best;
}

/**
 * The crew member who owns one tool (an orchestrator action key). Null for a tool with no
 * face, or no tool at all, the screen then says "the crew". The tool decides; no word in a
 * move's title or detail is read (owner, 10-05).
 */
export function agentForTool(tool: string | null | undefined): string | null {
  return (tool && ACTION_AGENT[tool]) || null;
}

/**
 * A CAPABILITY'S AGENT IS ITS CREW'S (server/capabilities/define.ts, from shared/crew.ts), put here by its name when it is
 * declared: no hand row for it above.
 */
export function registerActionAgent(action: string, agentType: string): void {
  ACTION_AGENT[action] = agentType;
}


/** A CAPABILITY'S PAGE (its declaration's `page.link`), put here by its name when it is declared: no hand row for it above. */
export function registerActionRoute(action: string, link: string): void {
  ACTION_ROUTE[action] = link;
}
