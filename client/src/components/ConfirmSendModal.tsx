import { useEffect, useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Send, Loader2, Sparkles, ChevronDown, ChevronUp } from "lucide-react";

// The risky-bulk-send confirmation the orchestrator holds for approval. Shared so the
// same modal works from any command bar (Cockpit home + the Assistant chat).
export type PendingConfirmation = {
  id: string;
  /** Which numbered plan step raised this, so the approval can render in context
   *  instead of as a second, disconnected card. */
  step?: number;
  /** Which turn produced it. Step numbers repeat between turns, so this is what stops a
   *  stale approval attaching itself to a same-numbered step in a newer plan. */
  runId?: string;
  kind: "send_campaign" | "send_review_requests" | "schedule_send" | "publish_live_page";
  title: string;
  description: string;
  campaignId?: number;
  platform?: string;
  recipients: Array<{ id: number; name: string; email: string }>;
  schedule?: { goal: string; campaignType: string; dueAtISO: string; title: string; whenLabel: string };
  /** publish_live_page only: the crew-composed block held for the owner's yes. Shown
   *  verbatim and sent back verbatim, what is read is what goes live. */
  livePage?: { kind: "offer" | "announcement" | "update"; title: string; body: string; expiresAt?: string | null };
};

const REVIEW_PLATFORMS = ["google", "yelp", "facebook", "healthgrades", "avvo", "tripadvisor"] as const;

// Quick-tweak chips; only the email's length picks between tighter and more detail.
function tweakChipsFor(content: string): string[] {
  // The same chips for every email: no word of the email decides which are offered (rule 14, 10-16).
  return [content.length > 700 ? "Make it tighter" : "Add more detail", "Make it warmer", "More professional", "Add a clear call to action", "Add urgency"];
}

/** One confirmation modal, driven by a single `pending`. Handles recipient/platform
 *  selection, an email preview with inline regenerate, and the confirm mutations. */
export function ConfirmSendModal({ pending, onDone, onCancel }: {
  pending: PendingConfirmation | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const utils = trpc.useUtils();
  const [selectedRecipientIds, setSelectedRecipientIds] = useState<number[]>([]);
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>(["google"]);
  const [sendNotes, setSendNotes] = useState("");
  const [showPreview, setShowPreview] = useState(true);
  const [tweaking, setTweaking] = useState(false);

  const isSchedule = pending?.kind === "schedule_send";
  const isCampaign = pending?.kind === "send_campaign";
  const isReview = pending?.kind === "send_review_requests";
  // A live-page publish has no recipients, it's copy going PUBLIC, so the modal
  // becomes a plain read-then-approve: the block, and a Publish button.
  const isLivePage = pending?.kind === "publish_live_page";

  // Campaign copy for the preview (send_campaign only).
  const campaignsQ = trpc.marketer.getCampaigns.useQuery(undefined, { enabled: !!isCampaign });
  const campaign = useMemo(
    () => (pending?.campaignId ? (campaignsQ.data ?? []).find((c: any) => c.id === pending.campaignId) : undefined),
    [campaignsQ.data, pending?.campaignId],
  );

  useEffect(() => {
    if (pending) {
      setSelectedRecipientIds(pending.recipients.map((r) => r.id));
      if (pending.kind === "send_review_requests") { setSelectedPlatforms([pending.platform ?? "google"]); setSendNotes(""); }
      setShowPreview(true);
    }
  }, [pending?.id]);

  const approveCampaign = trpc.marketer.approveCampaign.useMutation({
    onSuccess: (d: any) => { utils.dashboard.getFeed.invalidate(); utils.marketer.getCampaigns.invalidate(); toast.success(d.deliveryNote ? `Campaign ${d.deliveryNote}` : "Campaign sent"); onDone(); },
    onError: (e) => toast.error(e.message),
  });
  const sendReviewRequests = trpc.reviewRequests.sendReviewRequest.useMutation({
    onSuccess: (d: any) => {
      utils.dashboard.getFeed.invalidate();
      // The goal this send was the last step of. Saying so is the point: the owner pressed
      // one button and a plan finished, without this the run just went quiet.
      utils.dashboard.listGoals.invalidate();
      const g = d.goalFinished;
      if (g && g.done >= g.total) {
        toast.success(`Sent ${d.sent}, that finishes "${g.title}". All ${g.total} steps done.`);
      } else if (g) {
        toast.success(`Sent ${d.sent}, "${g.title}" is now ${g.done} of ${g.total}.`);
      } else {
        toast.success(`Sent ${d.sent} review request${d.sent !== 1 ? "s" : ""}${d.failed ? `, ${d.failed} failed` : ""}`);
      }
      onDone();
    },
    onError: (e) => toast.error(e.message),
  });
  const scheduleCampaignSend = trpc.marketer.scheduleCampaignSend.useMutation({
    onSuccess: (d: any) => { utils.dashboard.getFeed.invalidate(); (utils as any).taskQueue?.listMine?.invalidate?.(); toast.success(`Scheduled, will email ${d.count} customer${d.count !== 1 ? "s" : ""} at the set time`); onDone(); },
    onError: (e) => toast.error(e.message),
  });
  const regenerate = trpc.marketer.regenerateCampaign.useMutation({
    onSuccess: () => { utils.marketer.getCampaigns.invalidate(); },
    onError: (e) => toast.error(e.message),
    onSettled: () => setTweaking(false),
  });
  const publishLivePage = trpc.dashboard.approveLivePagePublish.useMutation({
    onSuccess: (d: any) => {
      utils.dashboard.getFeed.invalidate();
      utils.dashboard.livePage.invalidate();
      toast.success("Published to your Live Page");
      if (d?.url) window.open(d.url, "_blank", "noopener,noreferrer");
      onDone();
    },
    onError: (e) => toast.error(e.message),
  });

  const sending = approveCampaign.isPending || sendReviewRequests.isPending || scheduleCampaignSend.isPending || publishLivePage.isPending;

  const confirm = () => {
    if (!pending) return;
    if (pending.kind === "publish_live_page") {
      // No recipients to select, the approval IS the whole gesture. The block the
      // owner just read is sent back verbatim; the server publishes exactly it.
      if (!pending.livePage) { toast.error("Nothing to publish"); return; }
      publishLivePage.mutate({
        kind: pending.livePage.kind, title: pending.livePage.title,
        body: pending.livePage.body, expiresAt: pending.livePage.expiresAt ?? null,
      });
      return;
    }
    // parse-only: ids selected in the form
    const selected = pending.recipients.filter((r) => selectedRecipientIds.includes(r.id));
    if (selected.length === 0) { toast.error("Select at least one recipient"); return; }
    if (pending.kind === "send_campaign" && pending.campaignId) {
      approveCampaign.mutate({ campaignId: pending.campaignId, recipientEmails: selected.map((r) => r.email) });
    } else if (pending.kind === "send_review_requests") {
      if (selectedPlatforms.length === 0) { toast.error("Pick at least one platform"); return; }
      sendReviewRequests.mutate({
        customerIds: selected.map((r) => r.id),
        platforms: selectedPlatforms as any,
        customMessage: sendNotes.trim() || undefined,
        // The body on screen, sent verbatim. Without this the server would compose a
        // different letter and the preview would have been theatre.
        approvedBody: reviewBody || undefined,
      });
    } else if (pending.kind === "schedule_send" && pending.schedule) {
      scheduleCampaignSend.mutate({ goal: pending.schedule.goal, campaignType: pending.schedule.campaignType as any, dueAtISO: pending.schedule.dueAtISO, title: pending.schedule.title, whenLabel: pending.schedule.whenLabel, recipientEmails: selected.map((r) => r.email) });
    }
  };

  // ⚠️ The exact letter, fetched before the send.
  //
  // This modal listed eight real customers by name over a "Send 8 requests" button and
  // showed nothing about what those eight people would receive. Being asked to mail your
  // own regulars, in your own name, sight unseen is the moment a sensible owner presses
  // Cancel, and stops trusting the button afterwards. The server composes ONE body and
  // hands it here; the same text is sent back on confirm, so what is read is what goes.
  const previewQ = trpc.reviewRequests.previewEmail.useQuery(
    { platform: (selectedPlatforms[0] ?? "google") as any, customMessage: sendNotes.trim() || undefined },
    { enabled: !!isReview && !!pending, staleTime: 5 * 60 * 1000 },
  );
  const reviewBody = previewQ.data?.body ?? "";
  // Shown as the first recipient will read it, not with a token in it, {customer_name} on
  // screen is a mail-merge artefact, and it is exactly what owners fear receiving.
  const reviewBodyShown = reviewBody.replace(
    /\{customer_name\}/g,
    // parse-only: ids selected in the form
    (pending?.recipients.find((r) => selectedRecipientIds.includes(r.id))?.name ?? "there").split(" ")[0],
  );

  const tweak = (instruction: string) => {
    if (!pending?.campaignId || tweaking) return;
    setTweaking(true);
    regenerate.mutate({ campaignId: pending.campaignId, instruction });
  };

  const previewContent = (campaign as any)?.content ?? "";
  const chips = tweakChipsFor(previewContent);

  return (
    <Dialog open={!!pending} onOpenChange={(o) => { if (!o && !sending) onCancel(); }}>
      {/* ⚠️ A column with ONE scrolling region, capped below the viewport.
          Adding the email preview pushed this dialog past the bottom of the screen: the
          recipient list, the platforms, the note box and, fatally, the Send button all
          sat below the fold, on a dialog that does not scroll as a whole. The owner could
          read the letter and then had no way to reach the button that sends it.
          `sm:max-w-lg` per CLAUDE.md: an unprefixed max-w-* is silently clamped to 512px. */}
      <DialogContent className="sm:max-w-lg max-h-[85vh] flex flex-col gap-0 p-0">
        <DialogHeader className="px-6 pt-6 pb-3 shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <Send className="w-4 h-4 text-primary" /> {isLivePage ? "Publish to your Live Page" : isSchedule ? "Confirm scheduled send" : "Confirm send"}
          </DialogTitle>
        </DialogHeader>
        {pending && (
          <div className="space-y-3 overflow-y-auto px-6 pb-4 min-h-0 flex-1">
            <p className="text-sm text-muted-foreground">
              {pending.description}{!isLivePage && <>, <span className="font-medium text-foreground">{selectedRecipientIds.length} of {pending.recipients.length}</span> selected</>}.
            </p>

            {/* The block going public, open and verbatim, the same trust rule as the
                review-request letter: what is read here is exactly what goes live. */}
            {isLivePage && pending.livePage && (
              <div className="rounded-lg border border-border overflow-hidden">
                <div className="px-3 py-2 bg-muted/40 text-xs font-medium text-muted-foreground flex items-center justify-between">
                  <span>What goes on your public page</span>
                  <span className="uppercase tracking-wide text-[10px] text-primary font-semibold">{pending.livePage.kind}</span>
                </div>
                <div className="p-3 space-y-1.5">
                  <p className="text-sm font-semibold">{pending.livePage.title}</p>
                  <p className="text-xs whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">{pending.livePage.body}</p>
                  {pending.livePage.expiresAt && (
                    <p className="text-[11px] text-muted-foreground">Comes down automatically on {new Date(pending.livePage.expiresAt).toLocaleDateString()}.</p>
                  )}
                </div>
                <p className="px-3 pb-2 text-[11px] text-muted-foreground">Nothing is public yet. To change the wording, just tell the Assistant what to say instead.</p>
              </div>
            )}

            {isSchedule && pending.schedule && (
              <p className="text-xs rounded-md bg-muted/50 px-3 py-2 text-muted-foreground">
                Nothing sends now. At <span className="font-medium text-foreground">{pending.schedule.whenLabel}</span> I'll generate the campaign and email the selected recipients automatically.
              </p>
            )}

            {/* Email preview + inline regenerate (send_campaign) */}
            {isCampaign && (
              <div className="rounded-lg border border-border overflow-hidden">
                <button type="button" onClick={() => setShowPreview((s) => !s)} className="w-full flex items-center justify-between px-3 py-2 bg-muted/40 text-xs font-medium text-muted-foreground">
                  <span>Preview email</span>
                  {showPreview ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {showPreview && (
                  <div className="p-3 space-y-2.5">
                    <div className={`relative max-h-52 overflow-y-auto rounded-md bg-background border border-border p-3 text-xs whitespace-pre-wrap leading-relaxed transition-opacity ${tweaking ? "opacity-40" : ""}`}>
                      {previewContent || (campaignsQ.isLoading ? "Loading…" : "-")}
                      {tweaking && <div className="absolute inset-0 flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] text-muted-foreground flex items-center gap-1"><Sparkles className="w-3 h-3 text-primary" /> Tweak:</span>
                      {chips.map((c) => (
                        <button key={c} type="button" disabled={tweaking} onClick={() => tweak(c)}
                          className="px-2 py-1 rounded-full text-[11px] border border-border bg-background hover:border-primary/50 text-foreground disabled:opacity-50 transition-colors">
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* The letter itself, open by default and above the recipient list.
                Not behind a "preview" toggle: on the one screen where trust is decided,
                seeing what goes out should not cost an extra click. */}
            {isReview && (
              <div className="rounded-lg border border-border overflow-hidden">
                <div className="px-3 py-2 bg-muted/40 text-xs font-medium text-muted-foreground">
                  What each person gets
                </div>
                <div className="p-3 text-xs whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto">
                  {previewQ.isLoading
                    ? "Writing it…"
                    : reviewBodyShown || "Couldn't write a preview just now, nothing will send until you press the button."}
                </div>
                <p className="px-3 pb-2 text-[11px] text-muted-foreground">
                  Each person gets this with their own first name. Nothing has gone out yet.
                </p>
              </div>
            )}

            {/* Recipients (not a concept a live-page publish has) */}
            {!isLivePage && (<>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Recipients</span>
              <button type="button" className="text-xs text-primary hover:underline"
                onClick={() => setSelectedRecipientIds(selectedRecipientIds.length === pending.recipients.length ? [] : pending.recipients.map((r) => r.id))}>
                {selectedRecipientIds.length === pending.recipients.length ? "Clear all" : "Select all"}
              </button>
            </div>
            <div className="max-h-44 overflow-y-auto rounded-md border border-border divide-y divide-border/50">
              {pending.recipients.map((r) => {
                // parse-only: ids selected in the form
                const checked = selectedRecipientIds.includes(r.id);
                return (
                  <label key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-muted/40">
                    <input type="checkbox" checked={checked} onChange={() => setSelectedRecipientIds((prev) => checked ? prev.filter((i) => i !== r.id) : [...prev, r.id])} className="accent-primary w-3.5 h-3.5" />
                    <span className="flex-1 min-w-0 truncate">{r.name} <span className="text-muted-foreground">· {r.email}</span></span>
                  </label>
                );
              })}
            </div>

            {/* Review requests: platforms + notes */}
            {pending.kind === "send_review_requests" && (
              <>
                <div>
                  <span className="text-xs font-medium text-muted-foreground">Platforms</span>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {REVIEW_PLATFORMS.map((p) => {
                      // parse-only: ids selected in the form
                      const on = selectedPlatforms.includes(p);
                      return (
                        <button key={p} type="button" onClick={() => setSelectedPlatforms((prev) => on ? prev.filter((x) => x !== p) : [...prev, p])}
                          className={`px-2.5 py-1 rounded-full text-xs border capitalize transition-colors ${on ? "bg-primary text-primary-foreground border-primary" : "bg-background border-border hover:border-primary/50 text-foreground"}`}>
                          {p}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <span className="text-xs font-medium text-muted-foreground">Note (optional)</span>
                  <Textarea value={sendNotes} onChange={(e) => setSendNotes(e.target.value)} rows={2} placeholder="Add a personal line to the request email…" className="mt-1.5 text-sm" />
                </div>
              </>
            )}
            </>)}
          </div>
        )}
        {/* Pinned. The one control that must never be hunted for. */}
        <DialogFooter className="px-6 py-4 border-t border-border shrink-0 bg-background">
          <Button variant="outline" onClick={onCancel} disabled={sending}>Cancel</Button>
          <Button onClick={confirm} disabled={sending || tweaking || (!isLivePage && selectedRecipientIds.length === 0) || (pending?.kind === "send_review_requests" && selectedPlatforms.length === 0)}>
            {sending ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" />{isLivePage ? "Publishing…" : isSchedule ? "Scheduling…" : "Sending…"}</>
              : isLivePage ? <>Publish</>
              : isSchedule ? <>Schedule for {selectedRecipientIds.length}</>
              : pending?.kind === "send_review_requests" ? <>Send {selectedRecipientIds.length * selectedPlatforms.length} request{selectedRecipientIds.length * selectedPlatforms.length !== 1 ? "s" : ""}</>
              : <>Send to {selectedRecipientIds.length}</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
