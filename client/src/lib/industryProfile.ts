// Per-industry personalization for the dashboard: the command-bar greeting + icon +
// placeholder AND the analytics card labels/icons all read from one profile, so the
// whole home surface speaks the owner's language (a music studio sees "sessions" &
// "students", a dental practice sees "appointments" & "patients"). The match is
// defensive, it inspects the free-form `vertical`, the normalized `industry`, AND the
// business name, so a shop whose type collapsed to "other" still lands on the right
// profile. Analytics values come from `dashboard.getSnapshot`; only labels/icons vary.
import type { LucideIcon } from "lucide-react";
import {
  Music, Stethoscope, HeartPulse, Scale, Home, UtensilsCrossed, ShoppingBag, Sparkles, Cannabis,
  UserPlus, Star, Megaphone, Phone, MessageSquare, CalendarCheck, Mic2, Briefcase,
} from "lucide-react";

// The metric keys the analytics card renders, each maps to a field on getSnapshot.
export type SnapshotKey = "newContacts" | "avgRating" | "appointments" | "calls" | "reviewsReplied" | "campaigns";

export type StatDef = { key: SnapshotKey; label: string; icon: LucideIcon; rate?: boolean };

// An accent = the industry's hue, as static Tailwind classes (so JIT keeps them).
export type Accent = { text: string; bg: string; solid: string; border: string };

const ACCENTS: Record<string, Accent> = {
  violet: { text: "text-violet-500", bg: "bg-violet-500/10", solid: "bg-violet-600", border: "border-violet-500/40" },
  teal:   { text: "text-teal-500",   bg: "bg-teal-500/10",   solid: "bg-teal-600",   border: "border-teal-500/40" },
  blue:   { text: "text-blue-500",   bg: "bg-blue-500/10",   solid: "bg-blue-600",   border: "border-blue-500/40" },
  green:  { text: "text-green-500",  bg: "bg-green-500/10",  solid: "bg-green-600",  border: "border-green-500/40" },
  amber:  { text: "text-amber-500",  bg: "bg-amber-500/10",  solid: "bg-amber-600",  border: "border-amber-500/40" },
};

// Per-metric colors, applied by index across the analytics card so each stat pops in
// its own hue (blue / amber / violet / teal / rose / green). Static classes on purpose.
export const METRIC_COLORS: { text: string; bg: string }[] = [
  { text: "text-blue-500",   bg: "bg-blue-500/10" },
  { text: "text-amber-500",  bg: "bg-amber-500/10" },
  { text: "text-violet-500", bg: "bg-violet-500/10" },
  { text: "text-teal-500",   bg: "bg-teal-500/10" },
  { text: "text-rose-500",   bg: "bg-rose-500/10" },
  { text: "text-green-500",  bg: "bg-green-500/10" },
];

export type IndustryProfile = {
  id: string;
  label: string;        // shown in the "This week" badge
  icon: LucideIcon;     // the industry mark (greeting + command bar + badge)
  accent: Accent;
  greetingSub: string;  // the line under "Good afternoon, …"
  placeholder: string;  // command-bar placeholder
  stats: StatDef[];     // 6 metrics, in display order
};

// Six stats in a consistent order; only the "new contacts" + "appointments" + promo
// labels/icons change per industry (the rest are universal), so the card stays honest.
function makeStats(newLabel: string, apptLabel: string, ApptIcon: LucideIcon, promoLabel = "Campaigns sent"): StatDef[] {
  return [
    { key: "newContacts", label: newLabel, icon: UserPlus },
    { key: "avgRating", label: "Avg rating", icon: Star, rate: true },
    { key: "appointments", label: apptLabel, icon: ApptIcon },
    { key: "calls", label: "Calls handled", icon: Phone },
    { key: "reviewsReplied", label: "Reviews replied", icon: MessageSquare },
    { key: "campaigns", label: promoLabel, icon: Megaphone },
  ];
}

const PROFILES = {
  music: {
    id: "music", label: "Music studio", icon: Music, accent: ACCENTS.violet,
    greetingSub: "Let's fill more sessions this week.",
    placeholder: "Ask your music crew, book sessions, fill lessons, grow the fanbase…",
    stats: makeStats("New students", "Sessions booked", Mic2, "Promos sent"),
  },
  coworking: {
    id: "coworking", label: "Coworking space", icon: Briefcase, accent: ACCENTS.blue,
    greetingSub: "Let's fill more seats this week.",
    placeholder: "Ask your crew, book tours, fill desks, grow the community…",
    stats: makeStats("New members", "Tours booked", CalendarCheck, "Promos sent"),
  },
  dental: {
    id: "dental", label: "Dental practice", icon: Stethoscope, accent: ACCENTS.teal,
    greetingSub: "Let's book more patients this week.",
    placeholder: "Ask your crew, send recalls, book patients, reply to reviews…",
    stats: makeStats("New patients", "Appointments", CalendarCheck),
  },
  medical: {
    id: "medical", label: "Medical practice", icon: HeartPulse, accent: ACCENTS.teal,
    greetingSub: "Let's care for more patients this week.",
    placeholder: "Ask your crew, send reminders, book patients, reply to reviews…",
    stats: makeStats("New patients", "Appointments", CalendarCheck),
  },
  legal: {
    id: "legal", label: "Law firm", icon: Scale, accent: ACCENTS.blue,
    greetingSub: "Let's convert more leads this week.",
    placeholder: "Ask your crew, follow up leads, book consults, reply to reviews…",
    stats: makeStats("New leads", "Consults booked", CalendarCheck),
  },
  realestate: {
    id: "realestate", label: "Real estate", icon: Home, accent: ACCENTS.green,
    greetingSub: "Let's move more listings this week.",
    placeholder: "Ask your crew, follow up leads, book viewings, reply to reviews…",
    stats: makeStats("New leads", "Viewings booked", CalendarCheck),
  },
  restaurant: {
    id: "restaurant", label: "Restaurant", icon: UtensilsCrossed, accent: ACCENTS.amber,
    greetingSub: "Let's fill more tables this week.",
    placeholder: "Ask your crew, run a promo, take reservations, reply to reviews…",
    stats: makeStats("New guests", "Reservations", UtensilsCrossed, "Promos sent"),
  },
  dispensary: {
    id: "dispensary", label: "Dispensary", icon: Cannabis, accent: ACCENTS.green,
    greetingSub: "Let's bring more regulars back this week.",
    placeholder: "Ask your crew, run a promo, text regulars, reply to reviews…",
    stats: makeStats("New members", "Visits", ShoppingBag, "Promos sent"),
  },
  retail: {
    id: "retail", label: "Retail store", icon: ShoppingBag, accent: ACCENTS.violet,
    greetingSub: "Let's bring more regulars back this week.",
    placeholder: "Ask your crew, run a promo, text regulars, reply to reviews…",
    stats: makeStats("New members", "Visits", ShoppingBag, "Promos sent"),
  },
  generic: {
    id: "generic", label: "Business", icon: Sparkles, accent: ACCENTS.blue,
    greetingSub: "Let's grow your business this week.",
    placeholder: "Ask your crew, send a campaign, get reviews, handle calls…",
    stats: makeStats("New contacts", "Bookings", CalendarCheck),
  },
} satisfies Record<string, IndustryProfile>;

type BizLike = { industry?: string | null; vertical?: string | null; name?: string | null } | null | undefined;

// Title-cased specific business type from the free-form (Google Places) `vertical`,
// used as the badge label so a business reads as its real trade ("Dispensary",
// "Cannabis Store") instead of the generic bucket ("Retail store"). Guards against
// empty / junk / overly-long strings.
function specificLabel(vertical?: string | null): string | null {
  // parse-only: collapses whitespace in a badge label
  const t = (vertical ?? "").trim().replace(/\s+/g, " ");
  if (t.length < 2 || t.length > 28) return null;
  // parse-only: title-cases a badge label
  return t.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Pick the profile for a business, music-first, dispensary, then normalized industry,
 *  then a keyword sweep for verticals that collapsed to "other", else generic. The
 *  badge label prefers the specific Maps `vertical` when we have one. */
export function industryProfile(biz: BizLike): IndustryProfile {
  // What he chose comes before what the name sounds like (Bug 271): the kind of business he
  // typed, then the industry he picked, then the name. Mirrors resolveVertical on the server.
  const detect = (hay: string): IndustryProfile | null => {
    if (!hay.trim()) return null;
    // owner-held: the client mirror of verticals.ts resolveVertical/detect; switching it changes what live accounts are shown
    const has = (re: RegExp) => re.test(hay);
    // Coworking must be checked BEFORE music, otherwise "Sound Urrow Work" (whose
    // name contains "sound") wrongly lands on the music profile.
    if (has(/cowork|co-work|shared (office|workspace)|flex(ible)? (office|workspace)|coworking/)) return PROFILES.coworking;
    if (has(/music|sound|studio|record|instrument|guitar|drums|piano|violin|vinyl|\bband\b|\bdj\b|karaoke|rehears|audio/)) return PROFILES.music;
    // Dispensary must beat the "retail" words, so check it first.
    if (has(/dispensary|cannabis|weed|marijuana|budtender|\bthc\b|\bcbd\b/)) return PROFILES.dispensary;
    if (has(/dental|dentist|orthodon/)) return PROFILES.dental;
    if (has(/clinic|medical|doctor|physician|health|therapy|chiro/)) return PROFILES.medical;
    if (has(/\blaw\b|legal|attorney|solicitor/)) return PROFILES.legal;
    if (has(/real estate|realtor|realty|property|mortgage/)) return PROFILES.realestate;
    if (has(/restaurant|cafe|coffee|bistro|eatery|kitchen|grill|pizz/)) return PROFILES.restaurant;
    if (has(/retail|store|shop|boutique|salon|spa|gym|fitness/)) return PROFILES.retail;
    return null;
  };

  const pick = (): IndustryProfile => {
    const chosen = detect(String(biz?.vertical ?? "").toLowerCase());
    if (chosen) return chosen;
    const byIndustry: Record<string, IndustryProfile> = {
      dental: PROFILES.dental, medical: PROFILES.medical, legal: PROFILES.legal,
      realestate: PROFILES.realestate, restaurant: PROFILES.restaurant, retail: PROFILES.retail,
    };
    if (biz?.industry && byIndustry[biz.industry]) return byIndustry[biz.industry];
    return detect(String(biz?.name ?? "").toLowerCase()) ?? PROFILES.generic;
  };

  const base = pick();
  const specific = specificLabel(biz?.vertical);
  return specific ? { ...base, label: specific } : base;
}
