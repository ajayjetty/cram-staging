/**
 * "WHAT CAN YOU DO?" ANSWERED WITH HIS OWN FLOWS (Improvement 110, the model's part).
 *
 * The owner, 10-03: a user should know the features he has. The one list (server/featureTips.ts
 * and the trade's `flows`) is grouped by flow, each piece with the sentence to try. The model
 * words the answer from this and nothing else. Reads nothing of the business's records, changes
 * nothing, calls no other service.
 */
import type { FlowTip } from "../shared/flowTip";

/** The flows as the model reads them: each group, then each piece with a sentence to try. Pure. */
export function flowsText(flows: FlowTip[]): string {
  const groups = new Map<string, Array<{ part: string; say: string }>>();
  for (const f of flows) {
    const at = f.flow.indexOf(": ");
    const [group, part] = at >= 0 ? [f.flow.slice(0, at), f.flow.slice(at + 2)] : [f.flow, ""];
    const list = groups.get(group) ?? [];
    list.push({ part, say: f.say });
    groups.set(group, list);
  }
  const lines = ["What this business can do here, by flow, each with a sentence the owner can say as it is:"];
  for (const [group, parts] of Array.from(groups)) {
    lines.push(`${group}:`);
    for (const p of parts) lines.push(`  - ${p.part ? `${p.part}: ` : ""}"${p.say}"`);
  }
  lines.push("Answer with these flows and their sentences only; do not add a feature that is not here. To do one, he says its sentence.");
  return lines.join("\n");
}

export async function execWhatYouCanDo(biz: { id: number }): Promise<string> {
  const { flowsOfBusiness } = await import("./verticalModule");
  return flowsText(await flowsOfBusiness(biz.id));
}
