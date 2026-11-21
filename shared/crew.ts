/**
 * The crew roster, the single source of truth for AI-employee identity.
 *
 * Everything person-shaped in the UI (sidebar groups, the Team page, feed
 * avatars, approval cards) resolves through this file, so renaming an employee
 * or reassigning a workroom is a one-line change here, never a UI hunt.
 */

export type CrewMemberId =
  | "jett"
  | "maya"
  | "cleo"
  | "theo"
  | "piper"
  | "ana"
  | "rio"
  | "ivy"
  | "vic"
  | "sam"
  | "reed"
  | "wren";

export interface CrewMember {
  id: CrewMemberId;
  /** First name, what the owner calls them. */
  name: string;
  /** Job title as a business owner would say it. */
  role: string;
  /** One line of "what I do for you", shown on the Team page. */
  tagline: string;
  /** Two-stop CSS gradient for the avatar disc. */
  gradient: [string, string];
  /** Feed/task agentType values this member signs their work with. */
  agentTypes: string[];
  /** The workrooms (routes) this member owns in the sidebar. */
  paths: string[];
  /** "training" members are announced on the Team page but not yet doing work.
   *  Absent means active. */
  status?: "active" | "training";
}

export const CREW: CrewMember[] = [
  {
    id: "jett",
    name: "Jett",
    role: "Account Manager",
    tagline: "Runs the crew. Plans your growth, briefs you daily, and only interrupts when something needs your yes.",
    gradient: ["#6366f1", "#8b5cf6"],
    agentTypes: ["system", "account_manager"],
    paths: [],
  },
  {
    id: "maya",
    name: "Maya",
    role: "Marketing",
    tagline: "Writes your emails and texts, plans your ads and offers, and never sends a word without your approval.",
    gradient: ["#ec4899", "#f97316"],
    agentTypes: ["marketer", "paid_ads"],
    paths: ["/marketer", "/paid-ads", "/offers"],
  },
  {
    id: "cleo",
    name: "Cleo",
    role: "Content Studio",
    tagline: "Turns your photos and footage into posts people stop for. Your feed, your voice, your calendar.",
    gradient: ["#a855f7", "#ec4899"],
    agentTypes: ["social", "design"],
    paths: ["/social-media", "/social-calendar", "/design", "/library"],
  },
  {
    id: "theo",
    name: "Theo",
    role: "Growth",
    tagline: "Gets you found, on Google, on ChatGPT, in AI search, and builds the pages that convert.",
    gradient: ["#10b981", "#14b8a6"],
    agentTypes: ["geo_seo", "microsites", "web_assistant"],
    paths: ["/geo-seo", "/microsites", "/web-assistant"],
  },
  {
    id: "piper",
    name: "Piper",
    role: "Partnerships",
    tagline: "Finds local partners, builds joint campaigns, and puts you in front of your neighbors' customers.",
    gradient: ["#14b8a6", "#84cc16"],
    agentTypes: ["co_marketing"],
    paths: ["/co-marketing", "/loyalty"],
  },
  {
    id: "ana",
    name: "Ana",
    role: "Front Desk",
    tagline: "Answers every call, books the appointments, and keeps your customer list clean and current.",
    gradient: ["#0ea5e9", "#6366f1"],
    agentTypes: ["receptionist"],
    paths: ["/receptionist", "/appointments", "/contacts", "/garage"],
  },
  {
    id: "rio",
    name: "Rio",
    role: "Reputation",
    tagline: "Wins you reviews, drafts every reply in your voice, and never lets a complaint sit unanswered.",
    gradient: ["#f59e0b", "#ef4444"],
    agentTypes: ["reputation"],
    paths: ["/reputation", "/review-requests"],
  },
  {
    id: "ivy",
    name: "Ivy",
    role: "Analyst",
    tagline: "Knows your numbers cold. Ask a plain question in the Assistant, get a straight answer.",
    gradient: ["#22c55e", "#0ea5e9"],
    agentTypes: ["analyst"],
    paths: [],
  },
  {
    id: "vic",
    name: "Vic",
    role: "Sales & Win-back",
    tagline: "Follows up on every lead and wins back the customers who drifted, through your contact list.",
    gradient: ["#f43f5e", "#d946ef"],
    agentTypes: ["sales"],
    paths: [],
  },
  {
    id: "reed",
    name: "Reed",
    role: "Contracts",
    tagline: "Fills your own forms from what was agreed, keeps the file, and never lets a blank through unseen.",
    gradient: ["#64748b", "#0ea5e9"],
    agentTypes: ["contracts"],
    paths: [],
  },
  {
    id: "wren",
    name: "Wren",
    role: "Research",
    tagline: "Finds the options that fit what your client asked for, ranked, with the reason for the order.",
    gradient: ["#8b5cf6", "#22c55e"],
    agentTypes: ["research"],
    paths: [],
  },
  {
    id: "sam",
    name: "Sam",
    role: "Customer Service",
    tagline: "Answers visitor questions on your public page, takes booking requests, and hands you anything sensitive.",
    gradient: ["#06b6d4", "#3b82f6"],
    agentTypes: ["customer_service"],
    paths: [],
  },
];

const byAgentType = new Map<string, CrewMember>();
for (const member of CREW) {
  for (const t of member.agentTypes) byAgentType.set(t, member);
}

const byPath = new Map<string, CrewMember>();
for (const member of CREW) {
  for (const p of member.paths) byPath.set(p, member);
}

/** The crew member who signs work as this agentType, if any. */
export function crewByAgentType(agentType: string | null | undefined): CrewMember | undefined {
  return agentType ? byAgentType.get(agentType) : undefined;
}

/** The crew member who owns this route, if any. */
export function crewByPath(path: string): CrewMember | undefined {
  return byPath.get(path);
}
