import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { useFocusParam } from "@/hooks/useFocusParam";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";
import {
  Handshake, Sparkles, Loader2, Check, X, Building2, Megaphone,
  Send, Mail, Phone, UserPlus, Tag, Image as ImageIcon, Gift, CalendarDays,
  Pencil, Trash2, Save, MapPin, Star, Plus, Wand2, Copy, Clock, MessageSquare,
} from "lucide-react";

const TYPES = [
  { key: "cross_offer", label: "Cross-offer to each other's customers", icon: Gift },
  { key: "poster", label: "Co-branded poster", icon: ImageIcon },
  { key: "event", label: "Joint event / bundle", icon: CalendarDays },
] as const;
const TYPE_LABEL: Record<string, string> = { cross_offer: "Cross-offer", poster: "Poster", event: "Joint event" };

// The whole app runs on the business timezone (server DEFAULT_TZ =
// America/Los_Angeles), so a launch time means PST/PDT, NOT whatever zone the
// owner's laptop happens to be in. Two partners in different places must read
// the same clock time for the same launch.
const BUSINESS_TZ = "America/Los_Angeles";

/** Minutes Pacific is offset from UTC at that instant (DST-aware). */
function ptOffsetMinutes(at: Date): number {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: BUSINESS_TZ, hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at).reduce<Record<string, string>>((a, x) => (a[x.type] = x.value, a), {});
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return (asUTC - at.getTime()) / 60000;
}

/** UTC instant → the wall-clock string a <input type="datetime-local"> shows, in PACIFIC. */
function toLocalInput(d: string | Date | null | undefined): string {
  if (!d) return "";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "";
  return new Date(dt.getTime() + ptOffsetMinutes(dt) * 60000).toISOString().slice(0, 16);
}

/** A Pacific wall-clock string from the picker → the true UTC instant.
 *  Resolved twice so a time that straddles a DST switch lands correctly. */
function fromLocalInput(s: string): Date {
  const guess = new Date(`${s}:00Z`);
  let utc = new Date(guess.getTime() - ptOffsetMinutes(guess) * 60000);
  const refined = new Date(guess.getTime() - ptOffsetMinutes(utc) * 60000);
  if (refined.getTime() !== utc.getTime()) utc = refined;
  return utc;
}
// Always show the zone, a joint launch time is meaningless if each partner
// reads it as their own local clock without knowing whose clock it is.
// NOTE: dateStyle/timeStyle may NOT be combined with timeZoneName, that throws
// "Invalid option". Spell the components out instead.
const fmtLaunch = (d: string | Date) =>
  new Date(d).toLocaleString("en-US", {
    timeZone: BUSINESS_TZ, // always PST/PDT, never the viewer's zone
    month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });

/** The launch date, right on the campaign card, it's the ONE thing both
 *  businesses have to agree on, so it must not be buried behind Edit mode.
 *  Saving it messages the partner and syncs the date onto their half. */
function LaunchDateControl({ c }: { c: any }) {
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState(() => toLocalInput(c.launchAt));
  const save = trpc.coMarketing.updateCampaign.useMutation({
    onSuccess: () => {
      utils.coMarketing.listCampaigns.invalidate();
      setOpen(false);
      toast.success(c.partnerBusinessId
        ? `Date sent to ${c.partnerName ?? "your partner"}. Any email already queued for this has moved to match.`
        : "Launch date set");
    },
    onError: (e) => toast.error(e.message),
  });
  const commit = (iso: string | null) =>
    save.mutate({ id: c.id, launchAt: iso, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });

  if (open) {
    return (
      <div className="mt-2 rounded-lg border border-border bg-background p-2">
        <span className="text-[11px] text-muted-foreground">
          Launch date, when you BOTH promote it{c.partnerBusinessId ? `; we'll tell ${c.partnerName ?? "your partner"}` : ""}
        </span>
        <div className="flex flex-wrap items-center gap-2 mt-1">
          <input
            type="datetime-local"
            value={val}
            /* A past launch date can never schedule a send, don't let it be picked. */
            min={toLocalInput(new Date())}
            onChange={(e) => setVal(e.target.value)}
            className="h-9 flex-1 min-w-[13rem] rounded-lg border border-border bg-card px-2 text-sm"
          />
          {val && fromLocalInput(val).getTime() <= Date.now() && (
            <span className="text-[11px] text-amber-400 w-full">That time has already passed, pick a future one or the send won't be scheduled.</span>
          )}
          <Button size="sm" variant="ghost" onClick={() => { setVal(toLocalInput(c.launchAt)); setOpen(false); }}>Cancel</Button>
          {c.launchAt && (
            <Button size="sm" variant="ghost" className="text-red-400 hover:text-red-400" disabled={save.isPending} onClick={() => commit(null)}>Clear</Button>
          )}
          <Button size="sm" disabled={!val || save.isPending} onClick={() => commit(fromLocalInput(val).toISOString())}>
            {save.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <>{c.partnerBusinessId ? "Propose date" : "Save date"}</>}
          </Button>
        </div>
      </div>
    );
  }

  return c.launchAt ? (
    <div className="mt-2 flex items-center gap-2 flex-wrap">
      <span className="text-xs inline-flex items-center gap-1 text-primary">
        <CalendarDays className="w-3.5 h-3.5" /> Launches {fmtLaunch(c.launchAt)}
      </span>
      {new Date(c.launchAt).getTime() > Date.now() ? (
        <span className="text-[11px] text-muted-foreground">approving will schedule the send</span>
      ) : (
        // Silently producing an unscheduled draft is how you end up wondering
        // why "approve" didn't schedule anything.
        <span className="text-[11px] text-amber-400">this date has passed, approving won't schedule; pick a future date</span>
      )}
      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setOpen(true)}>
        <Pencil className="w-3.5 h-3.5 mr-1" /> Change date
      </Button>
    </div>
  ) : (
    <Button size="sm" variant="outline" className="mt-2 h-7 text-xs" onClick={() => setOpen(true)}>
      <CalendarDays className="w-3.5 h-3.5 mr-1.5" /> {c.partnerBusinessId ? "Propose a launch date" : "Set launch date"}
    </Button>
  );
}

/** The two-sided negotiation thread between two ON-PLATFORM businesses. The
 *  proposal is message #1; either side can reply until they agree. */
function ProposalThread({ partnershipId, partnerName }: { partnershipId: number; partnerName: string }) {
  const utils = trpc.useUtils();
  const msgs = trpc.coMarketing.listMessages.useQuery({ partnershipId }, { refetchInterval: 20000 });
  const [body, setBody] = useState("");
  const send = trpc.coMarketing.sendMessage.useMutation({
    onSuccess: () => { setBody(""); utils.coMarketing.listMessages.invalidate({ partnershipId }); },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="mt-3 rounded-lg border border-border bg-background p-3">
      <div className="text-[11px] text-muted-foreground mb-2 flex items-center gap-1">
        <MessageSquare className="w-3 h-3" /> Conversation with {partnerName}
      </div>
      {msgs.isLoading ? (
        <div className="py-3 text-center"><Loader2 className="w-4 h-4 animate-spin mx-auto text-muted-foreground" /></div>
      ) : (msgs.data?.length ?? 0) === 0 ? (
        <p className="text-xs text-muted-foreground">No messages yet.</p>
      ) : (
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {msgs.data!.map((m: any) => (
            <div key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${m.mine ? "bg-primary/15 text-foreground" : "bg-card border border-border"}`}>
                <div className="text-[10px] text-muted-foreground mb-0.5">{m.mine ? "You" : partnerName}</div>
                {m.body}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2 mt-3">
        <Input
          placeholder={`Reply to ${partnerName}…`}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && body.trim() && !send.isPending) send.mutate({ partnershipId, body: body.trim() }); }}
        />
        <Button size="sm" disabled={!body.trim() || send.isPending} onClick={() => send.mutate({ partnershipId, body: body.trim() })}>
          {send.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
        </Button>
      </div>
    </div>
  );
}

/** One partnership, used in BOTH buckets. In "Outreach" it shows the pitch,
 *  the thread and the confirm button; in "Your partners" it shows the Campaign
 *  action (a customer-facing campaign is only appropriate once you're partners). */
function PartnershipCard({ p, onCampaign }: { p: any; onCampaign: (partnership: any) => void }) {
  const utils = trpc.useUtils();
  const refreshP = () => utils.coMarketing.listPartnerships.invalidate();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [openThread, setOpenThread] = useState(false);

  const updateProposal = trpc.coMarketing.updateProposal.useMutation({
    onSuccess: () => { setEditing(false); refreshP(); toast.success("Proposal saved"); },
    onError: (e) => toast.error(e.message),
  });
  const sendProposal = trpc.coMarketing.sendProposal.useMutation({
    onSuccess: (r: any) => {
      refreshP();
      toast.success(r?.to
        ? `Pitch emailed to ${r.to}, replies come to you`
        : r?.emailed
          ? "Proposal sent, it's on their dashboard and in their inbox"
          : "Proposal sent, it's on their dashboard (no email address on file)");
    },
    onError: (e) => toast.error(e.message),
  });
  const confirm = trpc.coMarketing.confirmPartnership.useMutation({
    onSuccess: (r: any) => {
      refreshP();
      toast.success(r?.active
        ? `You're now partners, they've moved to "Your partners", and you can draft a joint campaign`
        : "Your side is confirmed, waiting for them to confirm too");
    },
    onError: (e) => toast.error(e.message),
  });
  const markThreadRead = trpc.coMarketing.markThreadRead.useMutation({ onSuccess: refreshP });
  const setStatus = trpc.coMarketing.setStatus.useMutation({ onSuccess: refreshP });
  // Two-step confirm so a real partner is never removed by a stray click.
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  // Same, for the cold email to an off-platform partner, irreversible once it lands.
  const [confirmingSend, setConfirmingSend] = useState(false);
  const endPartnership = trpc.coMarketing.endPartnership.useMutation({
    onSuccess: (r: any) => {
      setConfirmingEnd(false);
      refreshP();
      toast.success(r?.wasActive ? "Partnership ended for both sides" : "Proposal withdrawn");
    },
    onError: (e) => { setConfirmingEnd(false); toast.error(e.message); },
  });
  const invite = trpc.coMarketing.invitePartner.useMutation({
    onSuccess: (r: any) => { refreshP(); r.emailed ? toast.success("Invite sent!") : toast("Invite recorded. The email did not go: email cannot be sent just now, for a reason on our side."); },
    onError: (e) => toast.error(e.message),
  });

  const name = p.partner?.name ?? "Partner";
  // On-platform proposals can only be confirmed once actually sent; off-platform
  // is confirmed by the owner whenever the other business agrees offline.
  const canConfirm = !p.isPartner && !p.iConfirmed && (p.onPlatform ? p.sent : true);

  return (
    <div data-focus-id={String(p.partner?.id ?? p.id)} className="scroll-mt-24 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-3 flex-wrap">
        <Building2 className="w-4 h-4 text-primary shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="font-medium text-sm">{name}{p.partner?.offPlatform && <span className="text-[11px] text-muted-foreground ml-2">off-platform</span>}</div>
          <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3">
            {p.partner?.email && <span className="inline-flex items-center gap-1"><Mail className="w-3 h-3" />{p.partner.email}</span>}
            {p.partner?.phone && <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3" />{p.partner.phone}</span>}
            {!p.partner?.email && !p.partner?.phone && <span>{p.partner?.vertical || ""}</span>}
          </div>
        </div>

        {p.isPartner ? (
          <span className="text-[11px] rounded-full px-2 py-0.5 bg-emerald-500/15 text-emerald-400">working together</span>
        ) : p.status === "declined" ? (
          <span className="text-[11px] rounded-full px-2 py-0.5 bg-red-500/15 text-red-400">declined</span>
        ) : (
          <span className="text-[11px] rounded-full px-2 py-0.5 bg-amber-500/15 text-amber-400">
            {p.onPlatform ? (p.sent ? "awaiting reply" : "draft") : "not contacted"}
          </span>
        )}

        {p.onPlatform && p.sent && (
          <Button
            size="sm"
            variant={p.unreadCount > 0 ? "default" : "ghost"}
            onClick={() => {
              const next = !openThread;
              setOpenThread(next);
              if (next && p.unreadCount > 0) markThreadRead.mutate({ partnershipId: p.id });
            }}
          >
            <MessageSquare className="w-3.5 h-3.5 mr-1" /> {openThread ? "Hide" : "Messages"}
            {p.unreadCount > 0 && (
              <span className="ml-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold inline-flex items-center justify-center">
                {p.unreadCount > 9 ? "9+" : p.unreadCount}
              </span>
            )}
          </Button>
        )}
        {p.partner?.offPlatform && p.partner?.email && (
          p.inviteSentAt
            ? <span className="text-[11px] text-emerald-400 inline-flex items-center gap-1"><Check className="w-3 h-3" /> invited</span>
            : <Button size="sm" variant="ghost" disabled={invite.isPending} onClick={() => invite.mutate({ partnershipId: p.id })} title="Invite them to Cram to co-market together">
                {invite.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Send className="w-3.5 h-3.5 mr-1" /> Invite</>}
              </Button>
        )}
        {/* End / withdraw, a partnership must be endable. It's one shared row, so
            this ends it for BOTH sides (and archives the offer + stands down any
            scheduled send). Two-step confirm guards a stray click. */}
        {p.status !== "declined" && (p.isPartner || (p.outgoing && p.sent)) && (
          confirmingEnd ? (
            <span className="inline-flex items-center gap-1">
              <span className="text-[11px] text-muted-foreground">{p.isPartner ? "End for both?" : "Withdraw?"}</span>
              <Button size="sm" variant="ghost" onClick={() => setConfirmingEnd(false)}>Cancel</Button>
              <Button size="sm" className="bg-red-500 hover:bg-red-600 text-white" disabled={endPartnership.isPending} onClick={() => endPartnership.mutate({ id: p.id })}>
                {endPartnership.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : (p.isPartner ? "End it" : "Withdraw")}
              </Button>
            </span>
          ) : (
            <Button size="sm" variant="ghost" className="text-red-400 hover:text-red-400" onClick={() => setConfirmingEnd(true)} title={p.isPartner ? "End this partnership for both businesses" : "Withdraw your proposal"}>
              <X className="w-3.5 h-3.5 mr-1" /> {p.isPartner ? "End" : "Withdraw"}
            </Button>
          )
        )}
        {p.isPartner && (
          <Button size="sm" variant="ghost" onClick={() => onCampaign(p)} title="Now that you're partners, draft a cross-offer to send YOUR customers">
            <Tag className="w-3.5 h-3.5 mr-1" /> Campaign
          </Button>
        )}
      </div>

      {/* The pitch, you reach out to the COMPANY first; a customer campaign
          only makes sense once they've actually agreed. */}
      {p.proposalMessage && !p.isPartner && (
        <div className="mt-3 rounded-lg border border-border bg-background p-3">
          {p.outgoing ? (
            editing ? (
              <div className="space-y-2">
                <span className="text-xs text-muted-foreground">Your proposal to {name}</span>
                <textarea value={text} onChange={(e) => setText(e.target.value)} className="w-full h-28 rounded-lg border border-border bg-card p-2 text-sm" />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
                  <Button size="sm" disabled={updateProposal.isPending || !text.trim()} onClick={() => updateProposal.mutate({ id: p.id, proposalMessage: text })}>
                    {updateProposal.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Save className="w-3.5 h-3.5 mr-1" /> Save</>}
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className="text-[11px] text-muted-foreground mb-1 flex items-center gap-1">
                  {p.onPlatform
                    ? (p.sent
                        ? <><Check className="w-3 h-3 text-emerald-400" /> Proposal sent to {name}</>
                        : <><Clock className="w-3 h-3" /> Your proposal to {name}, review it, then send</>)
                    : (p.sent
                        ? <><Check className="w-3 h-3 text-emerald-400" /> Pitch emailed to {name}</>
                        : <>Your pitch to {name}, {p.partner?.email ? "review it, then email it to them" : p.partner?.phone ? "call or text them directly" : "copy & send it to them directly"}</>)}
                </div>
                <p className="text-sm whitespace-pre-wrap">{p.proposalMessage}</p>
                <div className="flex items-center gap-2 mt-2 justify-end">
                  {!p.sent && (
                    <Button size="sm" variant="ghost" onClick={() => { setEditing(true); setText(p.proposalMessage); }}><Pencil className="w-3.5 h-3.5 mr-1" /> Edit</Button>
                  )}
                  {p.onPlatform ? (
                    !p.sent && (
                      <Button size="sm" disabled={sendProposal.isPending} onClick={() => sendProposal.mutate({ id: p.id })} title="Notify them on their dashboard and email them">
                        {sendProposal.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Send className="w-3.5 h-3.5 mr-1.5" /> Send proposal</>}
                      </Button>
                    )
                  ) : (
                    <>
                      <Button size="sm" variant="outline" onClick={() => { navigator.clipboard?.writeText(p.proposalMessage); toast.success("Proposal copied"); }}><Copy className="w-3.5 h-3.5 mr-1" /> Copy</Button>
                      {/* We only offer to send when we actually found an address on their
                          site. Confirm first: this is a cold email to a real local business
                          from the owner's name, and a mis-click can't be taken back. */}
                      {!p.sent && p.partner?.email && (
                        <Button size="sm" disabled={sendProposal.isPending} onClick={() => setConfirmingSend(true)}>
                          <Send className="w-3.5 h-3.5 mr-1.5" /> Email it to them
                        </Button>
                      )}
                    </>
                  )}
                </div>
                {!p.onPlatform && !p.sent && p.partner?.email && confirmingSend && (
                  <div className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs">
                    <div className="font-medium text-sm mb-1">Email this pitch to {name}?</div>
                    <p className="text-muted-foreground">
                      Goes to <span className="font-mono text-foreground">{p.partner.email}</span>
                      {p.partner?.website ? <>, found on their website</> : null}. It's sent from your business name, and replies come to you.
                    </p>
                    <div className="flex items-center gap-2 mt-2 justify-end">
                      <Button size="sm" variant="ghost" onClick={() => setConfirmingSend(false)}>Cancel</Button>
                      <Button size="sm" disabled={sendProposal.isPending} onClick={() => { setConfirmingSend(false); sendProposal.mutate({ id: p.id }); }}>
                        {sendProposal.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <>Yes, send it</>}
                      </Button>
                    </div>
                  </div>
                )}
                {/* No address found, say what we tried, so "why is there no Send button?"
                    has an answer other than the feature looking broken. */}
                {!p.onPlatform && !p.sent && !p.partner?.email && (
                  <p className="text-[11px] text-muted-foreground mt-2">
                    No published email on their website, copy the pitch and use their contact form{p.partner?.phone ? ` or call ${p.partner.phone}` : ""}.
                  </p>
                )}
              </>
            )
          ) : (
            <>
              <div className="text-[11px] text-muted-foreground mb-1">{name} proposed a co-marketing partnership:</div>
              <p className="text-sm whitespace-pre-wrap">{p.proposalMessage}</p>
            </>
          )}
        </div>
      )}

      {p.onPlatform && p.sent && openThread && <ProposalThread partnershipId={p.id} partnerName={name} />}

      {/* Mutual confirmation, it only becomes a real partnership when both agree. */}
      {!p.isPartner && p.status !== "declined" && (p.onPlatform ? p.sent : true) && (
        <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px] text-muted-foreground">
            {p.iConfirmed && !p.theyConfirmed && <>You're in, waiting on {name} to confirm.</>}
            {!p.iConfirmed && p.theyConfirmed && <>{name} is in. Want changes? Reply in Messages first, or confirm to make it official.</>}
            {!p.iConfirmed && !p.theyConfirmed && (p.onPlatform
              ? <>Want to change the plan? Discuss it in Messages, then you both confirm.</>
              : <>Once they say yes, mark it here.</>)}
          </span>
          <div className="flex items-center gap-2">
            {p.incoming && (
              <Button size="sm" variant="ghost" className="text-red-400 hover:text-red-400" onClick={() => setStatus.mutate({ id: p.id, status: "declined" })}>
                <X className="w-3.5 h-3.5 mr-1" /> Decline
              </Button>
            )}
            {canConfirm && (
              <Button size="sm" disabled={confirm.isPending} onClick={() => confirm.mutate({ id: p.id })}>
                {confirm.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Handshake className="w-3.5 h-3.5 mr-1.5" /> {p.onPlatform ? "We're working together" : "They agreed, working together"}</>}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The hand-off from "What's happening near you".
 *
 * Pressing "Offer a perk" on a market card used to send a chat message that created an
 * offer somewhere, which told the owner nothing about WHO it was for. Partnering with a
 * business two streets away belongs here, next to the partner list and the proposal flow.
 *
 * ⚠️ EVERY CONTACT DETAIL SHOWN HERE IS FETCHED FROM GOOGLE FOR THAT EXACT place_id.
 * The owner is about to ring this number. A plausible-looking wrong one costs them a call,
 * and costs us the only thing this feature runs on. So nothing is inferred and nothing is
 * model-written: where Google has no phone or no website, this says "not listed" rather
 * than showing an empty box, and if the lookup itself fails it says that too, a stated
 * gap can be worked around, a confident invention cannot.
 */
function MarketHandoff({ onAdded }: { onAdded: () => void }) {
  const [location, navigate] = useLocation();
  const params = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  const placeId = params.get("place") ?? "";
  // The name the market feed card carried (the server's own record of this place), shown
  // only until Google's lookup answers with its name.
  const feedName = params.get("name") ?? "";

  // ⚠️ Land ON the panel, not wherever the page happened to be scrolled.
  //
  // Arriving from the market feed keeps the previous scroll position, so the owner pressed
  // "Offer a perk" and was dropped into the middle of the partner list, the one thing they
  // came here to see was above the fold they were on, and nothing said to scroll up.
  useEffect(() => {
    if (placeId) window.scrollTo({ top: 0, behavior: "auto" });
  }, [placeId]);

  const details = trpc.coMarketing.lookupPlace.useQuery({ placeId }, { enabled: !!placeId });
  const add = trpc.coMarketing.addPartnerAndDraft.useMutation({
    onSuccess: () => {
      toast.success("Added, outreach drafted for you to review");
      navigate(location.split("?")[0]!);
      onAdded();
    },
    onError: (e) => toast.error(e.message),
  });

  if (!placeId) return null;
  const d = details.data;
  // No made-up name: with neither Google's nor the feed's, there is no heading and Add
  // waits, and a failed lookup shows the server's own error below.
  const name = d?.name || feedName;

  return (
    <div className="rounded-xl border border-primary/40 bg-primary/5 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] text-primary font-medium mb-0.5">From what's happening near you</p>
          {name && <h2 className="font-semibold text-base truncate">{name}</h2>}
          {details.isLoading ? (
            <p className="text-xs text-muted-foreground mt-1 inline-flex items-center gap-1.5">
              <Loader2 className="w-3 h-3 animate-spin" /> Checking their details…
            </p>
          ) : details.error ? (
            <p className="text-xs text-destructive mt-1">{details.error.message}</p>
          ) : (
            <div className="mt-1.5 space-y-1 text-xs text-muted-foreground">
              {d?.address && (
                <p className="inline-flex items-center gap-1.5"><MapPin className="w-3 h-3 shrink-0" />{d.address}</p>
              )}
              <p className="inline-flex items-center gap-1.5">
                <Phone className="w-3 h-3 shrink-0" />
                {d?.phone
                  ? <a href={`tel:${d.phone}`} className="hover:text-foreground">{d.phone}</a>
                  : <span className="italic">{d?.verified ? "No phone listed on Google" : "Couldn't check just now"}</span>}
              </p>
              {d?.website
                ? <p className="inline-flex items-center gap-1.5"><Building2 className="w-3 h-3 shrink-0" />
                    <a href={d.website} target="_blank" rel="noreferrer" className="hover:text-foreground truncate">{d.website}</a>
                  </p>
                : d?.verified && <p className="inline-flex items-center gap-1.5 italic"><Building2 className="w-3 h-3 shrink-0" />No website listed</p>}
              {d?.mapsUrl && (
                <p><a href={d.mapsUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">See the listing on Google</a></p>
              )}
            </div>
          )}
        </div>
        <button
          type="button" aria-label="Dismiss"
          onClick={() => navigate(location.split("?")[0]!)}
          className="text-muted-foreground hover:text-foreground shrink-0"
        ><X className="w-4 h-4" /></button>
      </div>

      <Button
        size="sm" className="mt-3"
        disabled={add.isPending || details.isLoading || !name}
        onClick={() => add.mutate({
          partnerName: name,
          placeId,
          partnerAddress: d?.address || undefined,
        })}
      >
        {add.isPending
          ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Adding…</>
          : <><UserPlus className="w-3.5 h-3.5 mr-1.5" />Add as partner & draft the approach</>}
      </Button>
    </div>
  );
}

export default function CoMarketingPage() {
  const { isAuthenticated } = useAuth();
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const business = trpc.business.getMine.useQuery(undefined, { enabled: isAuthenticated });
  const partners = trpc.coMarketing.discoverPartners.useQuery(undefined, { enabled: isAuthenticated });
  // Poll so a partner's action on THEIR side (accepting, confirming, replying,
  // drafting your mirrored campaign) appears here on its own, no manual refresh.
  // This is "polling"; the interval is a near-real-time refetch. (True realtime
  // would need WebSockets/SSE, overkill for this low-frequency, two-owner flow.)
  const partnerships = trpc.coMarketing.listPartnerships.useQuery(undefined, { enabled: isAuthenticated, refetchInterval: 15000, refetchOnWindowFocus: true });
  useFocusParam(!partnerships.isLoading); // ?focus=<businessId> from a shortlist receipt -> scroll to & flash
  const campaigns = trpc.coMarketing.listCampaigns.useQuery(undefined, { enabled: isAuthenticated, refetchInterval: 15000, refetchOnWindowFocus: true });

  const refreshP = () => utils.coMarketing.listPartnerships.invalidate();

  const [newPartner, setNewPartner] = useState({ name: "", email: "", phone: "" });
  const propose = trpc.coMarketing.propose.useMutation({
    onSuccess: () => { setNewPartner({ name: "", email: "", phone: "" }); refreshP(); toast.success("Partner added"); },
    onError: (e) => toast.error(e.message),
  });

  // Concierge: AI finds real complementary businesses nearby to partner with.
  const [suggested, setSuggested] = useState<any[] | null>(null);
  // Which suggestion is on screen. Kept as an index into the ORIGINAL list rather
  // than shifting items off it, so "1 of 15" stays honest and Skip is reversible.
  const [cursor, setCursor] = useState(0);
  const current = suggested && cursor < suggested.length ? suggested[cursor] : null;
  // True while we're buying ONE more business, so the "another" button can show it
  // without the whole card flashing back to a loading state.
  const [hasMore, setHasMore] = useState(false);
  const suggest = trpc.coMarketing.suggestPartners.useMutation({
    onSuccess: (r: any, vars: any) => {
      setSuggested(r.businesses ?? []);
      setHasMore(!!r.hasMore);
      // Topping up: land on the newly-bought business rather than resetting to the top.
      if ((vars?.limit ?? 5) > 5) setCursor(Math.max(0, (r.businesses?.length ?? 1) - 1));
      else setCursor(0);
      if (!r.businesses?.length && r.categories?.length) toast("Found partner types to look for, add their name below.");
      else if (!r.businesses?.length) toast("Couldn't find partners automatically, add one manually below.");
    },
    onError: (e) => toast.error(e.message),
  });
  // One click on a discovered partner → create the partnership AND draft the
  // PITCH we send to that company first (you reach out to them before doing
  // anything customer-facing). It lands in "Outreach" to review/send.
  const [draftingKey, setDraftingKey] = useState<string | null>(null);
  const addAndDraft = trpc.coMarketing.addPartnerAndDraft.useMutation({
    onSuccess: (r: any, vars) => {
      // Advance rather than splicing this one out of the list: removing an item would
      // slide the NEXT suggestion under the cursor and renumber "n of 15" mid-flow.
      if (draftingKey?.startsWith("s:")) setCursor((c) => c + 1);
      setDraftingKey(null);
      refreshP();
      setTab("deals"); // the new proposal lands in Outreach, on the Deals tab
      toast.success(vars.partnerBusinessId != null
        ? "Proposal drafted, review it in Deals, then send it to them"
        : r?.phone
          ? `Added with their phone (${r.phone}), proposal drafted in Deals`
          : "Added with a proposal drafted, see Deals");
    },
    onError: (e) => { setDraftingKey(null); toast.error(e.message); },
  });

  // partnerBusinessId is bound when you start from a partner card. Matching by
  // NAME alone is unsafe, several businesses can share a name, and picking the
  // wrong id silently detaches the campaign from the real partnership.
  // The partner is picked from his partners by the partnership's #id (G3.15): never a name typed and matched.
  const [newCampaign, setNewCampaign] = useState<{ partnershipId: number | null; focus: string; type: string }>(
    { partnershipId: null, focus: "", type: "cross_offer" },
  );
  const genCampaign = trpc.coMarketing.generateJointCampaign.useMutation({
    onSuccess: (_r, vars) => {
      setNewCampaign({ partnershipId: null, focus: "", type: "cross_offer" });
      utils.coMarketing.listCampaigns.invalidate();
      // Say that the partner got their own version, otherwise it looks like
      // nothing happened on their side and people draft it twice.
      toast.success((all.find((p: any) => p.id === vars.partnershipId) as any)?.partner?.id != null
        ? "Campaign drafted, your partner got their own version, written for their customers"
        : "Campaign drafted, review it below");
    },
    onError: (e) => toast.error(e.message),
  });
  const sendOffer = trpc.coMarketing.sendOfferToCustomers.useMutation({
    onSuccess: (r: any) => {
      utils.coMarketing.listCampaigns.invalidate();
      const again = r?.updated ? "Updated the same email" : "Sent to your Marketer";
      if (r?.scheduledFor) {
        toast.success(`${again}, it'll go out on ${fmtLaunch(r.scheduledFor)}`);
      } else if (r?.notScheduled === "date_passed") {
        // The single most confusing outcome: "I approved it and nothing got scheduled."
        toast.warning(`${again}, but it won't go out on its own, the launch date has already passed. Pick a future date to schedule it.`);
      } else {
        toast.success(`${again}, no launch date yet, so send it whenever you're ready`);
      }
      navigate("/marketer");
    },
    onError: (e) => toast.error(e.message),
  });
  const refreshC = () => utils.coMarketing.listCampaigns.invalidate();
  const [editing, setEditing] = useState<number | null>(null);
  const [edit, setEdit] = useState({ offer: "", sharedMessage: "" });
  // One page, three tabs (find → agree → promote) instead of a long scroll where
  // it's unclear what you're looking at, and "Find near me" piles more onto it.
  const [tab, setTab] = useState<"find" | "deals" | "campaigns">("deals");
  const updateCampaign = trpc.coMarketing.updateCampaign.useMutation({
    onSuccess: () => { setEditing(null); refreshC(); toast.success("Saved"); }, onError: (e) => toast.error(e.message),
  });
  const deleteCampaign = trpc.coMarketing.deleteCampaign.useMutation({
    onSuccess: () => { refreshC(); toast.success("Campaign removed"); }, onError: (e) => toast.error(e.message),
  });

  function draftNew() {
    if (newCampaign.partnershipId == null) return;
    genCampaign.mutate({ partnershipId: newCampaign.partnershipId, type: newCampaign.type as any, focus: newCampaign.focus });
  }

  function startCampaignWith(p: any) {
    setNewCampaign({ partnershipId: p.id, focus: "", type: "cross_offer" });
    setTab("campaigns"); // the form lives on the Campaigns tab now
    setTimeout(() => document.getElementById("oj-new-campaign")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  const all = partnerships.data ?? [];
  const linked = new Set(all.map((p: any) => p.partner?.id).filter(Boolean));
  // Only businesses you've BOTH confirmed count as partners; everything else is
  // still outreach (drafted, sent, awaiting a reply, or not contacted yet).
  const realPartners = all.filter((p: any) => p.isPartner);
  const outreach = all.filter((p: any) => !p.isPartner && p.status !== "declined");

  // Red badge on Deals: things waiting on YOU, unread partner messages + an
  // incoming proposal you haven't answered.
  const dealsAttention = all
    .filter((p: any) => p.status !== "declined")
    .reduce((n: number, p: any) => n + (p.unreadCount || 0) + (p.incoming && !p.isPartner && p.sent && !p.iConfirmed ? 1 : 0), 0);
  const tabs = [
    { key: "find", label: "Find partners", icon: Wand2, badge: 0 },
    { key: "deals", label: "Deals", icon: Handshake, badge: dealsAttention },
    { key: "campaigns", label: "Campaigns", icon: Megaphone, badge: 0 },
  ] as const;

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2"><Handshake className="w-6 h-6 text-primary" /> Co-Marketing</h1>
          <p className="text-muted-foreground text-sm mt-1">Team up with complementary local businesses, cross-promote to each other's customers and grow together.</p>
        </div>

        {/* Arrived from "What's happening near you" → show WHO, with real contact details. */}
        <MarketHandoff onAdded={() => { refreshP(); setTab("deals"); }} />

        {/* Tabs: find → agree → promote. One job per screen. */}
        <div className="flex gap-1 rounded-lg border border-border bg-card p-1 w-fit max-w-full overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${tab === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-muted"}`}
            >
              <t.icon className="w-4 h-4" /> {t.label}
              {t.badge > 0 && (
                <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold inline-flex items-center justify-center">
                  {t.badge > 9 ? "9+" : t.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* ══════════ FIND PARTNERS ══════════ */}
        {tab === "find" && (
        <div className="space-y-8">

        {/* 1, Concierge: find partners for me */}
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h2 className="font-semibold flex items-center gap-2"><Wand2 className="w-4 h-4 text-primary" /> Find partners for me</h2>
              <p className="text-xs text-muted-foreground mt-1 max-w-xl">Don't know who to team up with? Cram finds real complementary businesses near you, ones that share your customers but aren't competitors, and suggests a joint offer for each.</p>
            </div>
            <Button onClick={() => suggest.mutate({ limit: 5, refresh: true })} disabled={suggest.isPending}>
              {suggest.isPending ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Finding…</> : <><Wand2 className="w-4 h-4 mr-1.5" /> Find partners near me</>}
            </Button>
          </div>

          {/* One partner at a time, not a wall of fifteen.
              A grid of options is a research task; a single card is a decision, and the
              decision here ("do I want to work with THIS business?") is one you make per
              business anyway. Skip is free and keeps the position, so the owner works
              through the list at their own pace instead of scanning and abandoning. */}
          {suggested && suggested.length > 0 && current && (
            <div className="mt-4 rounded-xl border border-border bg-card overflow-hidden">
              {current.photoUrl && (
                <img src={current.photoUrl} alt="" className="w-full h-40 object-cover" loading="lazy" />
              )}
              <div className="p-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="font-semibold">{current.name}</div>
                    <div className="text-[11px] text-muted-foreground flex items-center gap-2 flex-wrap mt-1">
                      <span className="rounded-full bg-primary/10 text-primary px-1.5 py-0.5">{current.category}</span>
                      {current.rating > 0 && <span className="inline-flex items-center gap-0.5"><Star className="w-3 h-3 fill-amber-400 text-amber-400" />{current.rating}{current.reviewCount ? ` (${current.reviewCount})` : ""}</span>}
                      {/* Distance is the strongest signal for a LOCAL partnership, you can
                          walk a flyer over to somewhere 0.2 miles away. */}
                      {current.distanceMiles != null && <span className="inline-flex items-center gap-0.5"><MapPin className="w-3 h-3" />{current.distanceMiles} mi away</span>}
                    </div>
                  </div>
                  <span className="text-[11px] text-muted-foreground shrink-0">{cursor + 1} of {suggested.length}</span>
                </div>

                {current.address && <div className="text-[11px] text-muted-foreground mt-2 flex items-center gap-1"><MapPin className="w-3 h-3 shrink-0" /><span className="truncate">{current.address}</span></div>}
                {current.whyFit && <p className="text-sm text-muted-foreground mt-3">{current.whyFit}</p>}
                {current.suggestedOffer && (
                  <p className="text-sm mt-2 rounded-lg bg-muted/50 p-2.5"><span className="text-muted-foreground">Joint offer idea: </span>{current.suggestedOffer}</p>
                )}

                <div className="flex items-center gap-2 mt-4">
                  <Button
                    className="flex-1"
                    disabled={draftingKey !== null}
                    onClick={() => { setDraftingKey("s:" + current.name); addAndDraft.mutate({ partnerName: current.name, partnerContact: current.category || undefined, seedIdea: current.suggestedOffer || current.whyFit || undefined, placeId: current.placeId || undefined, partnerAddress: current.address || undefined }); }}
                  >
                    {draftingKey === "s:" + current.name ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Writing the pitch…</> : <><Plus className="w-4 h-4 mr-1.5" /> Write a pitch to them</>}
                  </Button>
                  <Button variant="ghost" disabled={draftingKey !== null} onClick={() => setCursor((c) => c + 1)}>
                    Skip
                  </Button>
                </div>
              </div>
            </div>
          )}
          {/* End of the list. We deliberately DON'T pre-load more: each additional
              business is a paid Places lookup, so we buy one only when asked. */}
          {suggested && suggested.length > 0 && !current && (
            <div className="mt-4 rounded-xl border border-dashed border-border p-4 text-center">
              <p className="text-sm text-muted-foreground">
                That's the {suggested.length} closest matches we looked up.
              </p>
              <div className="flex items-center justify-center gap-2 mt-3">
                {hasMore && (
                  <Button variant="outline" size="sm" disabled={suggest.isPending} onClick={() => suggest.mutate({ limit: suggested.length + 1 })}>
                    {suggest.isPending ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Looking up one more…</> : <><Plus className="w-3.5 h-3.5 mr-1.5" /> Show me another</>}
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setCursor(0)}>Start over</Button>
              </div>
            </div>
          )}
          {suggested && suggested.length === 0 && (
            <p className="text-xs text-muted-foreground mt-3">No businesses found automatically, add a partner by name below and we'll take it from there.</p>
          )}
        </div>

        {/* 2, Discover Cram partners */}
        <div>
          <h2 className="font-semibold mb-3">Find partners on Cram</h2>
          {partners.isLoading ? (
            <div className="p-8 text-center text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></div>
          ) : (partners.data?.filter((b: any) => !linked.has(b.id)).length ?? 0) === 0 ? (
            <div className="rounded-xl border border-border bg-card p-6 text-center text-muted-foreground text-sm">No other businesses on Cram yet, add partners below, or invite the ones you want to team up with.</div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3 max-h-[32rem] overflow-y-auto rounded-xl border border-border/50 p-2">
              {partners.data!.filter((b: any) => !linked.has(b.id)).map((b: any) => (
                <div key={b.id} className="rounded-xl border border-border bg-card p-4">
                  <div className="flex items-start gap-3">
                    {b.photoUrl
                      ? <img src={b.photoUrl} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0" loading="lazy" />
                      : <Building2 className="w-4 h-4 text-primary shrink-0 mt-1" />}
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm truncate">{b.name}</div>
                      <div className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                        <span className="truncate">{b.vertical || b.industry}</span>
                        {/* Several accounts share a name, the city is what tells them apart. */}
                        {b.city && <span className="inline-flex items-center gap-0.5"><MapPin className="w-3 h-3" />{b.city}</span>}
                      </div>
                    </div>
                    <Button size="sm" variant="outline" className="shrink-0" disabled={draftingKey !== null} onClick={() => { setDraftingKey("b:" + b.id); addAndDraft.mutate({ partnerBusinessId: b.id }); }}>
                      {draftingKey === "b:" + b.id ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Drafting…</> : <><Handshake className="w-3.5 h-3.5 mr-1.5" /> Propose &amp; draft</>}
                    </Button>
                  </div>
                  {b.blurb && <p className="text-xs text-muted-foreground mt-2 line-clamp-2">{b.blurb}</p>}
                  {b.address && <div className="text-[11px] text-muted-foreground mt-1 truncate">{b.address}</div>}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 3, Add a partner (off-platform, capture contact) */}
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold flex items-center gap-2 mb-1"><UserPlus className="w-4 h-4 text-primary" /> Add a partner</h2>
          <p className="text-xs text-muted-foreground mb-3">Not on Cram yet? Add them with a contact, we'll help you reach out and set up the partnership.</p>
          <div className="grid sm:grid-cols-3 gap-2 mb-2">
            <Input placeholder="Business name" value={newPartner.name} onChange={(e) => setNewPartner({ ...newPartner, name: e.target.value })} />
            <Input placeholder="Email (optional)" value={newPartner.email} onChange={(e) => setNewPartner({ ...newPartner, email: e.target.value })} />
            <Input placeholder="Phone (optional)" value={newPartner.phone} onChange={(e) => setNewPartner({ ...newPartner, phone: e.target.value })} />
          </div>
          <div className="flex justify-end">
            <Button variant="outline" disabled={!newPartner.name.trim() || propose.isPending} onClick={() => propose.mutate({ partnerName: newPartner.name.trim(), partnerEmail: newPartner.email || undefined, partnerPhone: newPartner.phone || undefined })}>
              {propose.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <><UserPlus className="w-3.5 h-3.5 mr-1.5" /> Add partner</>}
            </Button>
          </div>
        </div>

        </div>
        )}

        {/* ══════════ DEALS ══════════ */}
        {tab === "deals" && (
        <div className="space-y-8">

        {/* Still loading. Rendering the empty states here told the owner "No confirmed
            partners yet" and hid Outreach entirely, a definite answer to a question we
            hadn't finished asking, and then both flipped seconds later. */}
        {partnerships.isLoading && (
          <div className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mx-auto" />
          </div>
        )}

        {/* Outreach: proposals in flight (NOT partners yet) */}
        {!partnerships.isLoading && outreach.length > 0 && (
          <div id="oj-outreach" className="scroll-mt-6">
            <h2 className="font-semibold mb-1">Outreach</h2>
            <p className="text-xs text-muted-foreground mb-3">Businesses you're reaching out to. They become partners once you've both agreed.</p>
            <div className="space-y-2 max-h-[34rem] overflow-y-auto rounded-xl border border-border/50 p-2">
              {outreach.map((p: any) => <PartnershipCard key={p.id} p={p} onCampaign={startCampaignWith} />)}
            </div>
          </div>
        )}

        {/* 5, Your partners: both sides confirmed */}
        {!partnerships.isLoading && (
        <div id="oj-partners" className="scroll-mt-6">
          <h2 className="font-semibold mb-1">Your partners</h2>
          <p className="text-xs text-muted-foreground mb-3">Businesses you're actually working with, ready to run joint campaigns.</p>
          {realPartners.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-6 text-center text-sm">
              <p className="text-muted-foreground">No confirmed partners yet, once you both agree, they'll show up here.</p>
              <Button size="sm" variant="outline" className="mt-3" onClick={() => setTab("find")}><Wand2 className="w-3.5 h-3.5 mr-1.5" /> Find partners</Button>
            </div>
          ) : (
            <div className="space-y-2 max-h-[34rem] overflow-y-auto rounded-xl border border-border/50 p-2">
              {realPartners.map((p: any) => <PartnershipCard key={p.id} p={p} onCampaign={startCampaignWith} />)}
            </div>
          )}
        </div>
        )}

        </div>
        )}

        {/* ══════════ CAMPAIGNS ══════════ */}
        {tab === "campaigns" && (
        <div className="space-y-8">

        {/* New co-marketing campaign (only makes sense once you have a partner) */}
        <div id="oj-new-campaign" className="rounded-xl border border-border bg-card p-4 scroll-mt-6">
          <h2 className="font-semibold flex items-center gap-2 mb-1"><Sparkles className="w-4 h-4 text-primary" /> New co-marketing campaign</h2>
          <p className="text-xs text-muted-foreground mb-3">Draft the joint offer + a message to send YOUR customers. Best used once a partner has agreed.</p>
          <div className="grid sm:grid-cols-2 gap-2 mb-2">
            {/* The campaign is always YOU × partner, name both halves so it's not
                a mystery which second business the offer is with. */}
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm text-muted-foreground shrink-0 max-w-[45%] truncate" title={business.data?.name ?? "Your business"}>
                {business.data?.name ?? "Your business"} <span className="text-muted-foreground/60">×</span>
              </span>
              <select className="h-9 flex-1 min-w-0 rounded-md border border-border bg-background px-3 text-sm" value={newCampaign.partnershipId ?? ""} onChange={(e) => setNewCampaign({ ...newCampaign, partnershipId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Pick a partner</option>
                {all.filter((p: any) => p.status !== "declined").map((p: any) => <option key={p.id} value={p.id}>{p.partner?.name ?? p.partnerName ?? `Partner ${p.id}`}</option>)}
              </select>
            </div>
            <select value={newCampaign.type} onChange={(e) => setNewCampaign({ ...newCampaign, type: e.target.value })} className="h-9 rounded-md border border-border bg-background px-3 text-sm">
              {TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </div>
          <Input placeholder="Focus (e.g. game-night combo, summer bundle)" value={newCampaign.focus} onChange={(e) => setNewCampaign({ ...newCampaign, focus: e.target.value })} className="mb-2" />
          <div className="flex justify-end">
            <Button disabled={newCampaign.partnershipId == null || !newCampaign.focus.trim() || genCampaign.isPending} onClick={draftNew}>
              {genCampaign.isPending ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Drafting…</> : <><Sparkles className="w-4 h-4 mr-1.5" /> Draft campaign</>}
            </Button>
          </div>
        </div>

        {/* Joint campaigns */}
        {(campaigns.data?.length ?? 0) > 0 && (
          <div id="oj-campaigns" className="scroll-mt-6">
            <div className="flex items-center gap-2 font-semibold mb-3">
              Your campaigns
              <span className="text-[11px] rounded-full bg-muted text-muted-foreground px-2 py-0.5">{campaigns.data!.length}</span>
            </div>
              <div className="space-y-2 max-h-[38rem] overflow-y-auto rounded-xl border border-border/50 p-2">
                {campaigns.data!.map((c: any) => {
                  const launchPassed = !!c.launchAt && new Date(c.launchAt).getTime() <= Date.now();
                  return (
                  <div key={c.id} className="rounded-xl border border-border bg-card p-4">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <Megaphone className="w-4 h-4 text-primary" /><span className="font-medium">{c.title}</span>
                      <span className="text-[11px] rounded-full bg-primary/10 text-primary px-2 py-0.5">{TYPE_LABEL[c.type] ?? "Campaign"}</span>
                      <span className="text-[11px] rounded-full bg-amber-500/15 text-amber-400 px-2 py-0.5">draft</span>
                      {c.partnerName && <span className="text-[11px] text-muted-foreground">with {c.partnerName}</span>}
                      {c.pairKey && <span className="text-[11px] rounded-full bg-primary/10 text-primary px-2 py-0.5">joint, your copy, your customers</span>}
                    </div>

                    {editing === c.id ? (
                      <div className="space-y-2 mt-2">
                        <div>
                          <span className="text-xs text-muted-foreground">Offer</span>
                          <textarea value={edit.offer} onChange={(e) => setEdit({ ...edit, offer: e.target.value })} className="w-full h-16 rounded-lg border border-border bg-background p-2 text-sm" />
                        </div>
                        <div>
                          <span className="text-xs text-muted-foreground">Message to your customers</span>
                          <textarea value={edit.sharedMessage} onChange={(e) => setEdit({ ...edit, sharedMessage: e.target.value })} className="w-full h-24 rounded-lg border border-border bg-background p-2 text-sm" />
                        </div>
                        <div className="flex justify-end gap-2">
                          <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                          <Button size="sm" disabled={updateCampaign.isPending} onClick={() => updateCampaign.mutate({ id: c.id, offer: edit.offer, sharedMessage: edit.sharedMessage })}>
                            {updateCampaign.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Save className="w-3.5 h-3.5 mr-1" /> Save</>}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {c.offer && <p className="text-sm mb-1"><span className="text-muted-foreground">Offer: </span>{c.offer}</p>}
                        {c.sharedMessage && <p className="text-sm text-muted-foreground bg-background rounded-lg p-2 mt-2">{c.sharedMessage}</p>}
                        {/* The address/phone/site are appended at send time, so the
                            draft alone looks like it's missing them. Say so. */}
                        {c.sharedMessage && (c.partnerBusinessId || c.partnerName) && (
                          <p className="text-[11px] text-muted-foreground mt-1 inline-flex items-start gap-1">
                            <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                            {c.partnerName ?? "Your partner"}'s address, phone and website are added automatically at the bottom of the email, you don't need to write them here.
                          </p>
                        )}
                        <div><LaunchDateControl c={c} /></div>
                        <div className="flex items-center justify-between gap-2 mt-3">
                          <div className="flex items-center gap-1">
                            <Button size="sm" variant="ghost" onClick={() => { setEditing(c.id); setEdit({ offer: c.offer ?? "", sharedMessage: c.sharedMessage ?? "" }); }}><Pencil className="w-3.5 h-3.5 mr-1" /> Edit</Button>
                            <Button size="sm" variant="ghost" className="text-red-400 hover:text-red-400" onClick={() => deleteCampaign.mutate({ id: c.id })}><Trash2 className="w-3.5 h-3.5 mr-1" /> Reject</Button>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap justify-end">
                            {/* Once approved, say so, and make clear a later date change
                                moves the existing send, so nobody re-approves and ends up
                                with two emails to the same customers. */}
                            {launchPassed && (
                              <span className="text-[11px] text-amber-400">Pick a future launch date to enable this</span>
                            )}
                            {c.sentCampaignId && !launchPassed && (
                              <span className="text-[11px] text-emerald-400 inline-flex items-center gap-1">
                                <Check className="w-3 h-3" /> In your Marketer{c.launchAt ? ", date changes move it automatically" : ""}
                              </span>
                            )}
                            {/* A past launch date can never schedule, block the click
                                outright rather than letting it "succeed" into a draft
                                that silently never sends. */}
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={sendOffer.isPending || launchPassed}
                              onClick={() => sendOffer.mutate({ campaignId: c.id })}
                              title={launchPassed
                                ? "The launch date has already passed, pick a future date first"
                                : c.sentCampaignId
                                  ? "Updates the send you already created, never creates a second one"
                                  : "Creates a draft in the Marketer, you approve before it sends"}
                            >
                              <Send className="w-3.5 h-3.5 mr-1.5" /> {c.sentCampaignId ? "Update the send" : "Approve & send to customers"}
                            </Button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                  );
                })}
              </div>
          </div>
        )}

        </div>
        )}
      </div>
    </DashboardLayout>
  );
}
