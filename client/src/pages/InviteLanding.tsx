import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { Handshake, Loader2, Gift, ImageIcon, CalendarDays, Check, ArrowRight, Sparkles } from "lucide-react";

const TYPE_META: Record<string, { label: string; icon: any }> = {
  cross_offer: { label: "Cross-offer to each other's customers", icon: Gift },
  poster: { label: "Co-branded poster", icon: ImageIcon },
  event: { label: "Joint event / bundle", icon: CalendarDays },
};

// PUBLIC branded landing an invited partner lands on: "<Business> wants to
// co-market with you, here's the deal. Accept →". Converts far better than a
// generic signup because they see the real, specific offer before signing up.
export default function InviteLanding({ token }: { token: string }) {
  const [, navigate] = useLocation();
  const invite = trpc.coMarketing.getInvite.useQuery({ token }, { retry: false });

  const accept = () => {
    localStorage.setItem("oj_invite", token);
    navigate(`/signup?invite=${token}`);
  };

  if (invite.isLoading) {
    return <div className="min-h-screen flex items-center justify-center bg-background"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  }
  if (!invite.data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-6">
        <div className="max-w-md text-center">
          <h1 className="font-display text-2xl font-bold mb-2">Invite not found</h1>
          <p className="text-muted-foreground text-sm mb-6">This co-marketing invite link is invalid or has expired.</p>
          <button onClick={() => navigate("/signup")} className="rounded-lg bg-primary text-primary-foreground px-5 py-2.5 text-sm font-medium">Get started with Cram</button>
        </div>
      </div>
    );
  }

  const { inviter, campaign, alreadyJoined } = invite.data;
  const t = campaign?.type ? TYPE_META[campaign.type] : null;
  const TypeIcon = t?.icon ?? Handshake;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-2xl mx-auto px-6 py-12">
        {/* Inviter */}
        <div className="flex items-center gap-3 mb-8">
          {inviter.logoUrl || inviter.photoUrl ? (
            <img src={(inviter.logoUrl || inviter.photoUrl)!} alt={inviter.name} className="w-12 h-12 rounded-xl object-cover border border-border" />
          ) : (
            <div className="w-12 h-12 rounded-xl bg-primary/15 text-primary flex items-center justify-center font-bold text-lg">{inviter.name[0]}</div>
          )}
          <div>
            <div className="font-semibold">{inviter.name}</div>
            <div className="text-xs text-muted-foreground">{[inviter.type, inviter.city].filter(Boolean).join(" · ")}</div>
          </div>
        </div>

        <h1 className="font-display text-3xl sm:text-4xl font-bold leading-tight">
          {inviter.name} wants to <span className="text-primary">co-market</span> with you.
        </h1>
        <p className="text-muted-foreground mt-3 text-lg">
          You each promote one shared offer to your own customers, you both bring each other new business. No ad spend. Cram sets it up for both of you.
        </p>

        {/* The actual deal */}
        {campaign && (
          <div className="mt-8 rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center gap-2 mb-3">
              <span className="inline-flex items-center gap-1.5 text-[11px] rounded-full bg-primary/10 text-primary px-2.5 py-1"><TypeIcon className="w-3.5 h-3.5" /> {t?.label ?? "Joint campaign"}</span>
            </div>
            <div className="font-semibold text-lg mb-1">{campaign.title}</div>
            {campaign.offer && <p className="text-sm"><span className="text-muted-foreground">The deal: </span>{campaign.offer}</p>}
            {campaign.sharedMessage && (
              <p className="text-sm text-muted-foreground bg-background rounded-lg p-3 mt-3 border border-border">{campaign.sharedMessage}</p>
            )}
            <div className="text-[11px] text-muted-foreground mt-3">Already drafted by Cram, you can edit it before anything sends.</div>
          </div>
        )}

        {/* How it works */}
        <div className="mt-8 grid sm:grid-cols-3 gap-3">
          {[
            ["Join free", "Create your account in a minute, it becomes your own AI marketing crew too."],
            ["Approve the deal", `Review the joint offer with ${inviter.name} and tweak it if you like.`],
            ["Both of you win", "Each of you sends it to your own list. New customers, zero ad spend."],
          ].map(([h, b], i) => (
            <div key={i} className="rounded-xl border border-border bg-card p-4">
              <div className="w-6 h-6 rounded-full bg-primary/15 text-primary text-xs font-bold flex items-center justify-center mb-2">{i + 1}</div>
              <div className="font-medium text-sm mb-1">{h}</div>
              <div className="text-xs text-muted-foreground leading-snug">{b}</div>
            </div>
          ))}
        </div>

        {/* CTA */}
        <div className="mt-8">
          {alreadyJoined ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 px-4 py-3 text-sm inline-flex items-center gap-2"><Check className="w-4 h-4" /> You're already connected, open Cram to run the campaign.</div>
          ) : (
            <button onClick={accept} className="inline-flex items-center gap-2 rounded-xl bg-primary text-primary-foreground px-6 py-3 font-semibold hover:opacity-90">
              <Sparkles className="w-4 h-4" /> Create your free account & accept <ArrowRight className="w-4 h-4" />
            </button>
          )}
          <p className="text-xs text-muted-foreground mt-3">Free to start. Your AI crew also answers calls, wins reviews, and runs your marketing, co-marketing is just where most owners begin.</p>
        </div>
      </div>
    </div>
  );
}
