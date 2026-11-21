import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Clock, Zap, X } from "lucide-react";
import { useLocation } from "wouter";
import { useState } from "react";
import { trpc } from "@/lib/trpc";

const DISMISS_KEY = "trialBannerDismissedOn";
// Separate key from the reminder above: dismissing "3 days left" should not also
// silence "your trial has ended".
const ENDED_DISMISS_KEY = "trialEndedBannerDismissedOn";

/**
 * TrialBanner, dismissible banner shown while the user is on a free trial.
 * Dismissal is remembered for the day (localStorage), so it reappears the next
 * day as the trial winds down. The "trial ended" state is NOT dismissible (it's a
 * payment-critical block). Renders nothing for non-trialing users.
 */
export function TrialBanner() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  // The plan is the account owner's (New feature 83): a person added to the account is told who
  // to ask, with no button to pay. Unknown (an older server) shows the button, as before.
  const me = trpc.people.me.useQuery(undefined, { enabled: !!user, staleTime: 60_000, retry: false });
  // parse-only: membership in a typed list of ids, keys or enum values
  const mayPay = !me.data || me.data.allowed.includes("billing.manage");
  // Remember dismissal for the current day.
  const today = new Date().toDateString();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === today);
  const [endedDismissed, setEndedDismissed] = useState(() => localStorage.getItem(ENDED_DISMISS_KEY) === today);

  if (!user || user.subscriptionStatus !== "trialing") return null;

  const trialEndsAt = user.trialEndsAt;
  if (!trialEndsAt) return null;

  const msLeft = trialEndsAt - Date.now();
  const daysLeft = Math.max(0, Math.ceil(msLeft / (1000 * 60 * 60 * 24)));

  const dismiss = () => { localStorage.setItem(DISMISS_KEY, today); setDismissed(true); };

  // The ended state is dismissible too, but only for the DAY, it comes back
  // tomorrow. A red bar pinned to the top of every screen forever is its own kind
  // of broken: it eats a row of vertical space on every page and stops being read
  // after the first hour. Billing is still enforced server-side regardless of what
  // this banner shows, so hiding it for a day costs nothing.
  if (daysLeft <= 0) {
    if (endedDismissed) return null;
    return (
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-destructive/10 border-b border-destructive/20 text-sm">
        <div className="flex items-center gap-2 text-destructive font-medium min-w-0">
          <Clock className="h-4 w-4 shrink-0" />
          <span className="min-w-0">{mayPay ? "Your free trial has ended. Subscribe to keep your AI Crew running." : "The free trial has ended. The account's owner can subscribe to keep it running."}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {mayPay && <Button
            size="sm"
            className="h-7 text-xs"
            onClick={() => setLocation("/pricing")}
          >
            Subscribe Now
          </Button>}
          <button
            onClick={() => { localStorage.setItem(ENDED_DISMISS_KEY, today); setEndedDismissed(true); }}
            aria-label="Dismiss for today"
            title="Hide until tomorrow"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  // Trial still active → dismissible reminder.
  if (dismissed) return null;

  const urgency = daysLeft <= 3;

  return (
    <div
      className={`flex items-center justify-between gap-3 px-4 py-2.5 border-b text-sm ${
        urgency
          ? "bg-amber-500/10 border-amber-500/20"
          : "bg-primary/5 border-primary/10"
      }`}
    >
      <div
        className={`flex items-center gap-2 font-medium ${
          urgency ? "text-amber-400" : "text-primary"
        }`}
      >
        <Zap className="h-4 w-4 shrink-0" />
        <span>
          {daysLeft === 1
            ? "Last day of your free trial!"
            : `${daysLeft} days left in your free trial.`}{" "}
          <span className="text-muted-foreground font-normal">
            {mayPay ? "Upgrade to keep everything running." : "The account's owner can upgrade to keep everything running."}
          </span>
        </span>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {mayPay && <Button
          size="sm"
          variant={urgency ? "default" : "outline"}
          className="h-7 text-xs"
          onClick={() => setLocation("/pricing")}
        >
          Upgrade
        </Button>}
        <button
          onClick={dismiss}
          aria-label="Dismiss"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
