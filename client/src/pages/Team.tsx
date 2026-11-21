import DashboardLayout from "@/components/DashboardLayout";
import { CrewAvatar } from "@/components/CrewAvatar";
import { CREW, type CrewMember } from "@shared/crew";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { ArrowRight, CheckCircle2, Circle } from "lucide-react";
import { namePossessive } from "../../../shared/possessive";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Feed item shape we rely on, kept loose, the feed is the source of truth. */
type FeedItem = {
  id: number;
  agentType?: string | null;
  content?: string | null;
  createdAt?: string | number | Date | null;
};

function itemTime(item: FeedItem): number {
  const v = item.createdAt;
  if (!v) return 0;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** First line of a feed entry, stripped of markdown noise, for a card row. */
function summarize(content: string | null | undefined): string {
  if (!content) return "";
  // parse-only: markdown marks stripped for display
  return content.split("\n")[0].replace(/[*_#`]/g, "").trim();
}

function MemberCard({
  member,
  items,
}: {
  member: CrewMember;
  items: FeedItem[];
}) {
  const [, navigate] = useLocation();
  const weekAgo = Date.now() - WEEK_MS;
  const seen = new Set<string>();
  const mine = items
    // parse-only: membership in a typed list of ids, keys or enum values
    .filter(i => member.agentTypes.includes(i.agentType ?? ""))
    .sort((a, b) => itemTime(b) - itemTime(a))
    .filter(i => {
      const key = summarize(i.content);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const thisWeek = mine.filter(i => itemTime(i) >= weekAgo);
  const recent = thisWeek.length > 0 ? thisWeek : mine;
  const primaryPath = member.paths[0] ?? "/assistant";
  const inTraining = member.status === "training";

  if (inTraining) {
    return (
      <div className="flex flex-col gap-4 rounded-2xl border border-dashed border-border bg-card/50 p-5">
        <div className="flex items-start gap-4">
          <div className="opacity-70">
            <CrewAvatar member={member} size={56} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <h2 className="text-lg font-semibold text-foreground">{member.name}</h2>
              <span className="text-sm text-muted-foreground">{member.role}</span>
              <span className="ml-auto rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                In training
              </span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground leading-snug">{member.tagline}</p>
          </div>
        </div>
        <p className="rounded-xl bg-muted/40 p-3 text-sm text-muted-foreground">
          {member.name} is joining your crew soon. You'll see it here the day the work starts.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex items-start gap-4">
        <CrewAvatar member={member} size={56} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <h2 className="text-lg font-semibold text-foreground">{member.name}</h2>
            <span className="text-sm text-muted-foreground">{member.role}</span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground leading-snug">{member.tagline}</p>
        </div>
      </div>

      <div className="rounded-xl bg-muted/40 p-3">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {thisWeek.length > 0
            ? `This week · ${thisWeek.length} update${thisWeek.length === 1 ? "" : "s"}`
            : "Recently"}
        </p>
        {recent.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Circle className="h-3 w-3" /> Quiet so far, give {member.name} a goal from the Assistant.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {recent.map(item => (
              <li key={item.id} className="flex items-start gap-2 text-sm text-foreground/90">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/70" />
                <span className="min-w-0">{summarize(item.content)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Button
        variant="ghost"
        className="justify-between px-2 text-sm text-primary hover:text-primary"
        onClick={() => navigate(primaryPath)}
      >
        {member.paths.length > 0 ? `Open ${namePossessive(member.name)} workroom` : `Talk to ${member.name}`}
        <ArrowRight className="h-4 w-4" />
      </Button>
    </div>
  );
}

const COUNT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const countWord = (n: number) => COUNT_WORDS[n] ?? String(n);

export default function Team() {
  const feed = trpc.dashboard.getFeed.useQuery(undefined, { refetchInterval: 30000 });
  const items: FeedItem[] = Array.isArray(feed.data) ? (feed.data as FeedItem[]) : [];
  const active = CREW.filter(m => m.status !== "training").length;
  const training = CREW.length - active;

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-5xl px-2 py-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-foreground">Your Team</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {countWord(active).charAt(0).toUpperCase() + countWord(active).slice(1)} AI employees
            {training > 0 ? ` on the job and ${countWord(training)} in training` : ""}, backed by real
            engineers. They do the work; you approve what goes out.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {CREW.map(member => (
            <MemberCard key={member.id} member={member} items={items} />
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}
