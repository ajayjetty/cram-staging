// Real nearby businesses, rendered INSIDE the chat reply.
//
// When an owner asks "how do I win more local patients?", the answer should be named
// businesses down the road, not advice, and not a link to a tab they have to go find.
// So the crew's answer carries the businesses with it, and the whole loop (pick → decide
// how to approach → draft → send or deliver) happens in the conversation.
//
// Three things this screen has to get right, because they're where owners get stuck:
//
//  1. **Why this one.** A name and a photo isn't a decision. Every card says what they'd
//     get out of it and what to offer, phrased for the goal, since "why partner with
//     them" and "why they'd buy from you" are different questions.
//  2. **How to reach them.** Most local businesses publish NO email, or publish a
//     template's filler address. An email-only flow is a dead end for the majority of
//     good prospects, so we offer every channel we have real data for and write the
//     approach for whichever they pick.
//  3. **Arrows, not Skip.** Browsing is reversible; "skip" sounds like discarding.
//
// ⚠️ Email is the ONLY channel that sends. It goes to a real local business that never
// opted in, so it's gated behind a confirm naming the recipient and where the address
// came from. Every other channel produces a draft the owner delivers themselves.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import {
  Loader2, MapPin, Star, Send, ChevronLeft, ChevronRight, Handshake, Building2,
  Check, Mail, MessageSquare, Phone, Footprints, Globe, Copy, PenLine, ExternalLink,
  Bookmark, BookmarkCheck,
} from "lucide-react";

type Pick = {
  placeId: string;
  name: string;
  address: string;
  rating: string;
  reviewCount: number;
  category: string;
  whyFit: string;
  suggestedOffer: string;
  photoUrl: string;
  distanceMiles: number | null;
  fitScore?: number;
  fitReason?: string;
  /** Google Maps link. Always present, unlike a website. */
  mapsUrl?: string;
};

type Mode = "partner" | "customer";
type Channel = "email" | "sms" | "call" | "visit";

/** What we learned about the business once the owner committed to approaching it. */
type Drafted = {
  id: number;
  pitch: string;
  email: string | null;
  sourceLabel: string | null;
  phone: string | null;
  website: string | null;
  address: string | null;
};

export default function PartnerPicks({ partners, mode }: { partners: Pick[]; mode: Mode }) {
  const [cursor, setCursor] = useState(0);
  const [drafted, setDrafted] = useState<Drafted | null>(null);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [channelText, setChannelText] = useState<string>("");
  const [confirming, setConfirming] = useState(false);
  const [sentIds, setSentIds] = useState<number[]>([]);

  const current = partners[cursor];

  const addAndDraft = trpc.coMarketing.addPartnerAndDraft.useMutation({
    onSuccess: (r: any) => {
      setDrafted({
        id: r.partnership?.id,
        pitch: r.partnership?.proposalMessage ?? "",
        email: r.partnerEmail ?? null,
        sourceLabel: r.emailSource?.label ?? null,
        phone: r.partnership?.partnerPhone ?? r.phone ?? null,
        website: r.partnership?.partnerWebsite ?? null,
        address: r.partnership?.partnerAddress ?? null,
      });
    },
    onError: (e) => toast.error(e.message),
  });

  const draftChannel = trpc.coMarketing.draftOutreach.useMutation({
    onSuccess: (r: any) => setChannelText(r.text ?? ""),
    onError: (e) => toast.error(e.message),
  });

  const send = trpc.coMarketing.sendProposal.useMutation({
    onSuccess: (r: any, vars: any) => {
      setSentIds((s) => [...s, vars.id]);
      setConfirming(false);
      toast.success(r?.to ? `Sent to ${r.to}, replies come to you` : "Sent");
    },
    onError: (e) => { setConfirming(false); toast.error(e.message); },
  });

  /** Moving to another business resets everything about the previous one. */
  function go(delta: number) {
    const next = cursor + delta;
    if (next < 0 || next >= partners.length) return;
    setCursor(next);
    setDrafted(null);
    setChannel(null);
    setChannelText("");
    setConfirming(false);
  }

  function pickChannel(c: Channel) {
    setChannel(c);
    setChannelText("");
    if (c !== "email" && drafted) draftChannel.mutate({ id: drafted.id, channel: c, mode });
  }

  if (!current) return null;

  // parse-only: ids already sent
  const alreadySent = !!drafted && sentIds.includes(drafted.id);
  const noun = mode === "customer" ? "prospect" : "partner";

  // Only channels we have REAL data for. Offering "call them" with no number is worse
  // than not offering it, the owner clicks, finds nothing, and stops trusting the card.
  const channels: Array<{ key: Channel; label: string; icon: any; detail: string }> = [];
  if (drafted?.email) channels.push({ key: "email", label: "Email", icon: Mail, detail: drafted.email });
  if (drafted?.phone) {
    channels.push({ key: "sms", label: "Text", icon: MessageSquare, detail: drafted.phone });
    channels.push({ key: "call", label: "Call", icon: Phone, detail: drafted.phone });
  }
  if (drafted?.address) channels.push({ key: "visit", label: "Drop in", icon: Footprints, detail: drafted.address });

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden max-w-xl">
      {current.photoUrl && <img src={current.photoUrl} alt="" className="w-full h-32 object-cover" loading="lazy" />}

      <div className="p-3.5">
        {/* Header + arrow navigation */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-semibold text-sm truncate">{current.name}</div>
            <div className="text-[11px] text-muted-foreground flex items-center gap-2 flex-wrap mt-0.5">
              <span className="rounded-full bg-primary/10 text-primary px-1.5 py-0.5">{current.category}</span>
              {Number(current.rating) > 0 && (
                <span className="inline-flex items-center gap-0.5"><Star className="w-3 h-3 fill-amber-400 text-amber-400" />{current.rating}{current.reviewCount ? ` (${current.reviewCount})` : ""}</span>
              )}
              {current.distanceMiles != null && (
                <span className="inline-flex items-center gap-0.5"><MapPin className="w-3 h-3" />{current.distanceMiles} mi</span>
              )}
              {/* Say why this one is ranked where it is, including when the honest
                  answer is "this is a weak match". Ordering the owner can't see is
                  ordering they can't trust. */}
              {current.fitReason && (
                <span className={(current.fitScore ?? 0) >= 60 ? "text-emerald-400/80" : "text-muted-foreground"}>
                  {current.fitReason}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <Button size="icon" variant="ghost" className="h-7 w-7" disabled={cursor === 0} onClick={() => go(-1)} aria-label="Previous business">
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <span className="text-[11px] text-muted-foreground tabular-nums">{cursor + 1}/{partners.length}</span>
            <Button size="icon" variant="ghost" className="h-7 w-7" disabled={cursor >= partners.length - 1} onClick={() => go(1)} aria-label="Next business">
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {/* WHY THEM, the actual decision content.
            Deliberately quiet: a thin rule and a small caps label rather than a filled
            box, so two stacked reasons don't shout louder than the business itself. The
            labels change with the goal, because "why partner with them" and "why they'd
            buy from you" are different questions. */}
        <div className="mt-2.5 border-l-2 border-border pl-2.5 space-y-1.5">
          {current.whyFit && (
            <div>
              <div className="text-[10px] uppercase tracking-wide text-muted-foreground/70">
                {mode === "customer" ? "Why they'd buy" : "Why them"}
              </div>
              <p className="text-xs text-foreground/85 leading-relaxed">{current.whyFit}</p>
            </div>
          )}
          {current.suggestedOffer && (
            <div>
              <div className="text-[10px] uppercase tracking-wide text-muted-foreground/70">
                {mode === "customer" ? "What to offer" : "Joint offer idea"}
              </div>
              <p className="text-xs text-foreground/85 leading-relaxed">{current.suggestedOffer}</p>
            </div>
          )}
        </div>

        {/* Keep it for later.

            Every card used to offer exactly one thing: approach them NOW. An owner
            thinking "not today, but remember that one" had nowhere to put it, the card
            scrolled away, and asking again later spent another round of billed Google
            Places calls to surface a different five businesses.

            Deliberately shown BEFORE the approach button and always visible, because the
            owner asked for it to be explicit: they should be able to see that saving is
            possible without discovering it. */}
        <SaveRow pick={current} mode={mode} />

        {/* Stage 1, is this one worth approaching? */}
        {!drafted && (
          <div className="flex items-center gap-2 mt-3">
            <Button
              size="sm"
              className="flex-1"
              disabled={addAndDraft.isPending}
              onClick={() => addAndDraft.mutate({
                partnerName: current.name,
                partnerContact: current.category || undefined,
                seedIdea: current.suggestedOffer || current.whyFit || undefined,
                placeId: current.placeId || undefined,
                partnerAddress: current.address || undefined,
              })}
            >
              {addAndDraft.isPending
                ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Looking them up…</>
                : <><PenLine className="w-3.5 h-3.5 mr-1.5" /> Write the approach</>}
            </Button>
          </div>
        )}

        {/* Stage 2, how do they want to reach them? */}
        {drafted && !channel && !alreadySent && (
          <div className="mt-3">
            {channels.length > 0 ? (
              <>
                <div className="text-[11px] text-muted-foreground mb-1.5">How do you want to approach them?</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {channels.map((c) => (
                    <button
                      key={c.key}
                      onClick={() => pickChannel(c.key)}
                      className="text-left rounded-lg border border-border hover:border-primary/60 hover:bg-muted/40 transition-colors p-2"
                    >
                      <div className="text-xs font-medium inline-flex items-center gap-1.5"><c.icon className="w-3.5 h-3.5 text-primary" />{c.label}</div>
                      <div className="text-[10px] text-muted-foreground truncate mt-0.5">{c.detail}</div>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                No contact details published for this one, try the next.
              </p>
            )}
            {/* Look them up. Their own site when they have one, but many local
                businesses don't, so Maps is always offered too.
                Both open in a real browser tab: some sites refuse to load embedded, which
                is what produced a bare "the page could not be loaded" error. */}
            <div className="flex items-center gap-3 mt-2">
              {drafted.website && (
                <a href={drafted.website} target="_blank" rel="noreferrer noopener"
                   className="text-[11px] text-primary hover:underline inline-flex items-center gap-1">
                  <Globe className="w-3 h-3" /> Their website <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                </a>
              )}
              {current.mapsUrl && (
                <a href={current.mapsUrl} target="_blank" rel="noreferrer noopener"
                   className="text-[11px] text-muted-foreground hover:text-foreground hover:underline inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> On Google Maps <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                </a>
              )}
            </div>
          </div>
        )}

        {/* Stage 3, the draft for the chosen channel. */}
        {drafted && channel && !alreadySent && (
          <div className="mt-3 rounded-lg border border-border bg-muted/20 p-2.5">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[11px] text-muted-foreground">
                {channel === "email" ? "Email to send" : channel === "sms" ? "Text to send" : channel === "call" ? "What to say on the call" : "What to say when you walk in"}
              </span>
              <button className="text-[11px] text-muted-foreground hover:text-foreground" onClick={() => { setChannel(null); setChannelText(""); setConfirming(false); }}>
                Change
              </button>
            </div>

            {channel === "email" ? (
              <>
                <p className="text-xs whitespace-pre-wrap">{drafted.pitch}</p>
                {confirming ? (
                  <div className="mt-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-2">
                    <p className="text-[11px]">
                      Email this to <span className="font-mono text-foreground">{drafted.email}</span>
                      {drafted.sourceLabel ? `, found on ${drafted.sourceLabel}` : ""}. Sent from your business name; replies come to you.
                    </p>
                    <div className="flex justify-end gap-1.5 mt-1.5">
                      <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
                      <Button size="sm" disabled={send.isPending} onClick={() => send.mutate({ id: drafted.id })}>
                        {send.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Yes, send it"}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button size="sm" className="mt-2" onClick={() => setConfirming(true)}>
                    <Send className="w-3.5 h-3.5 mr-1.5" /> Send to {drafted.email}
                  </Button>
                )}
              </>
            ) : draftChannel.isPending ? (
              <p className="text-xs text-muted-foreground inline-flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Writing it…</p>
            ) : (
              <>
                <p className="text-xs whitespace-pre-wrap">{channelText}</p>
                {/* We can only SEND email, so for every other channel be explicit that
                    the owner is the one delivering it. No fake "sent" state. */}
                <div className="flex items-center gap-2 mt-2 flex-wrap">
                  <Button size="sm" variant="outline" onClick={() => { navigator.clipboard?.writeText(channelText); toast.success("Copied"); }}>
                    <Copy className="w-3.5 h-3.5 mr-1.5" /> Copy
                  </Button>
                  {channel === "call" && drafted.phone && (
                    <a href={/* parse-only: spaces out of a phone link */ `tel:${drafted.phone.replace(/\s/g, "")}`} className="text-xs text-primary hover:underline">Call {drafted.phone}</a>
                  )}
                  {channel === "sms" && drafted.phone && (
                    <a href={/* parse-only: spaces out of a phone link */ `sms:${drafted.phone.replace(/\s/g, "")}`} className="text-xs text-primary hover:underline">Open in Messages</a>
                  )}
                </div>
                <p className="text-[10px] text-muted-foreground mt-1.5">
                  {channel === "sms" ? "We can't text on your behalf yet, copy this and send it from your phone."
                    : channel === "call" ? "Give them a ring when you get a minute."
                      : "Pop in when you're passing."}
                </p>
              </>
            )}
          </div>
        )}

        {alreadySent && (
          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="text-[11px] text-emerald-400 inline-flex items-center gap-1">
              <Check className="w-3 h-3" /> Sent to {drafted?.email}
            </p>
            {cursor < partners.length - 1 && (
              <Button size="sm" variant="ghost" onClick={() => go(1)}>Next {noun}</Button>
            )}
          </div>
        )}
      </div>

      <div className="px-3.5 py-2 border-t border-border/60 text-[11px] text-muted-foreground flex items-center gap-1.5">
        {mode === "customer" ? <Building2 className="w-3 h-3" /> : <Handshake className="w-3 h-3" />}
        {mode === "customer" ? "Nearby businesses that could become customers" : "Nearby businesses worth partnering with"}
      </div>
    </div>
  );
}

/**
 * "Keep an eye on this one", the shortlist control.
 *
 * Two relationships, because they lead somewhere different: a LEAD might buy from you, a
 * PARTNER might team up with you. Which one a business is depends on the owner's intent,
 * not on its category, the same café is a lead for a coffee wholesaler and a partner for a
 * music venue, so it is always the owner's call.
 *
 * Saving is idempotent server-side, so pressing the other button re-files rather than
 * duplicating. That makes changing your mind a one-click action instead of an
 * unsave-then-resave dance.
 */
function SaveRow({ pick, mode }: { pick: Pick; mode: Mode }) {
  const utils = trpc.useUtils();
  const saved = trpc.dashboard.listSavedBusinesses.useQuery(undefined, { staleTime: 30_000 });
  const mine = saved.data?.find((s: { placeId: string }) => s.placeId === pick.placeId);

  const save = trpc.dashboard.saveBusiness.useMutation({
    onSuccess: (row: { name: string; relationship: string }) => {
      utils.dashboard.listSavedBusinesses.invalidate();
      utils.dashboard.getFeed.invalidate();
      toast.success(`Saved ${row.name} as a ${row.relationship === "lead" ? "potential lead" : "possible partner"}`);
    },
    onError: (e: { message: string }) => toast.error(e.message || "Couldn't save that one."),
  });
  const unsave = trpc.dashboard.unsaveBusiness.useMutation({
    onSuccess: () => {
      utils.dashboard.listSavedBusinesses.invalidate();
      toast.success("Removed from your shortlist");
    },
  });

  const put = (relationship: "lead" | "partner") =>
    save.mutate({
      placeId: pick.placeId,
      relationship,
      name: pick.name,
      address: pick.address || undefined,
      category: pick.category || undefined,
      // The rating as a figure (the card carries it as the map gave it).
      rating: Number(pick.rating) > 0 ? Number(pick.rating) : undefined,
      reviewCount: pick.reviewCount ?? undefined,
      photoUrl: pick.photoUrl || undefined,
      mapsUrl: pick.mapsUrl || undefined,
      distanceMiles: pick.distanceMiles ?? undefined,
      whyFit: pick.whyFit || undefined,
      suggestedOffer: pick.suggestedOffer || undefined,
    });

  const busy = save.isPending || unsave.isPending;

  if (mine) {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.07] px-2.5 py-2">
        <BookmarkCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
        <span className="min-w-0 flex-1 text-[12px] text-emerald-200/90">
          On your shortlist as a {mine.relationship === "lead" ? "potential lead" : "possible partner"}
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={() => put(mine.relationship === "lead" ? "partner" : "lead")}
          className="shrink-0 text-[11px] text-emerald-200/70 underline-offset-2 hover:text-emerald-100 hover:underline disabled:opacity-40"
        >
          Make it a {mine.relationship === "lead" ? "partner" : "lead"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => unsave.mutate({ placeId: pick.placeId })}
          className="shrink-0 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-40"
        >
          Remove
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <div className="mb-1.5 text-[10px] uppercase tracking-wide text-muted-foreground/70">
        Not ready yet? Keep them on your radar
      </div>
      <div className="flex items-center gap-1.5">
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          disabled={busy}
          onClick={() => put("lead")}
        >
          {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Bookmark className="mr-1.5 h-3.5 w-3.5" />}
          Save as lead
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          disabled={busy}
          onClick={() => put("partner")}
        >
          {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Handshake className="mr-1.5 h-3.5 w-3.5" />}
          Save as partner
        </Button>
      </div>
      {/* The default mirrors the card's own framing, so the obvious choice is the left one
          when these are prospects and the right one when they're partners. */}
      <p className="mt-1 text-[11px] text-muted-foreground/70">
        {mode === "customer"
          ? "Saved leads stay on your list and I'll remember them in chat."
          : "Saved partners stay on your list and I'll remember them in chat."}
      </p>
    </div>
  );
}
