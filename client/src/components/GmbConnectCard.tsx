/**
 * Connect Google Business Profile, the one place this lives.
 *
 * It used to sit inside the Reviews tab of the Reputation page, which is where you land
 * only once you already care about reviews. Connecting a listing is account setup: it
 * belongs with the other things the owner sets once, so it is the first card in Settings.
 *
 * Self-contained on purpose, its own status query, its own sync mutation, its own
 * handling of the ?gmb= flag the OAuth callback comes back with. Dropping it on another
 * page is one import, and there is no second copy to drift.
 */
import { useEffect } from "react";
import { Loader2, RefreshCw, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";

/** Google's own mark, this button is a Google connect action, so it wears the G. */
function GoogleG({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#4285F4" d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z" />
      <path fill="#34A853" d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z" />
      <path fill="#FBBC05" d="M11.69 28.18C11.25 26.86 11 25.45 11 24s.25-2.86.69-4.18v-5.7H4.34A21.99 21.99 0 0 0 2 24c0 3.55.85 6.91 2.34 9.88l7.35-5.7z" />
      <path fill="#EA4335" d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31-6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73-5.2 6.58-9.07 12.31-9.07z" />
    </svg>
  );
}

export function GmbConnectCard() {
  const utils = trpc.useUtils();
  const status = trpc.reputation.getGmbStatus.useQuery();
  const gmb = status.data;

  // The OAuth callback returns here with ?gmb=connected|error. Say which, then clear the
  // flag so a refresh doesn't re-announce a connection that happened ten minutes ago.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const flag = params.get("gmb");
    if (!flag) return;
    if (flag === "connected") {
      toast.success("Google Business Profile connected, your reviews sync from here on.");
      void utils.reputation.getGmbStatus.invalidate();
    } else if (flag === "error") {
      toast.error("Could not connect that listing. Google turned the request down, if it keeps happening, the listing may not be verified yet.");
    } else if (flag === "unconfigured") {
      toast.error("The Google connection isn't switched on for this workspace yet, the Cram team has to enable it first.");
    }
    params.delete("gmb");
    const qs = params.toString();
    window.history.replaceState({}, "", window.location.pathname + (qs ? `?${qs}` : ""));
  }, [utils]);

  const sync = trpc.reputation.syncGmbReviews.useMutation({
    onSuccess: (r: { synced?: number } | undefined) => {
      toast.success(r?.synced ? `${r.synced} review${r.synced === 1 ? "" : "s"} pulled from Google.` : "Already up to date.");
      void utils.reputation.getGmbStatus.invalidate();
    },
    onError: (e: { message?: string }) => toast.error(e?.message ?? "Google refused the sync request."),
  });

  const connected = !!gmb?.connected;
  // The platform's Google OAuth keys are not set: the Connect link would build a sign-in URL
  // with an empty client_id and land the owner on Google's "Access blocked" page (seen live
  // 2026-09-11). Say so here and keep the button inert until the team enables it.
  const unconfigured = !!gmb && gmb.configured === false;

  return (
    <div className="rounded-xl border border-border bg-card p-4 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
          <GoogleG className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            Google Business Profile
            {connected && <CheckCircle2 className="w-3.5 h-3.5 text-green-400 shrink-0" />}
          </p>
          <p className="text-xs text-muted-foreground truncate">
            {status.isLoading
              ? "Checking…"
              : connected
                ? [
                    gmb?.locationId ? `Location ${gmb.locationId}` : "Syncing reviews",
                    gmb?.connectedAt ? `connected ${new Date(gmb.connectedAt).toLocaleDateString()}` : "",
                  ].filter(Boolean).join(" · ")
                : unconfigured
                  ? "Not available on this workspace yet, the Cram team hasn't switched the Google connection on. Your reviews and replies still work here."
                  : "Sync your Google reviews, reply from here, and post to your listing."}
          </p>
        </div>
      </div>
      <div className="shrink-0">
        {connected ? (
          <Button size="sm" variant="outline" onClick={() => sync.mutate()} disabled={sync.isPending}>
            {sync.isPending ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5 mr-1.5" />}
            Sync reviews
          </Button>
        ) : unconfigured ? (
          <Button size="sm" variant="outline" disabled title="The Google connection isn't switched on for this workspace yet">
            <GoogleG className="w-3.5 h-3.5 mr-1.5" />
            Connect
          </Button>
        ) : (
          <Button size="sm" asChild disabled={status.isLoading}>
            <a href="/api/auth/google/start">
              <GoogleG className="w-3.5 h-3.5 mr-1.5" />
              Connect
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}
