/**
 * CONNECTIONS (New feature 84): what the app can bring in from what he already has, each with what
 * it brings, where it stands, and one thing to press. In Settings, and as the last step of sign-up.
 * The list and each state come from the server (server/connections.ts); nothing is guessed here.
 */
import { useState } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";
import { chooseFromDrive } from "./drivePicker";
import { useUploader } from "./upload";
import { trpc } from "@/lib/trpc";
import type { Connection } from "@shared/connections";

const STATE_WORD: Record<Connection["state"], string> = {
  connected: "Connected", some: "Some in", none: "Not yet", not_available: "Not available yet", coming: "Coming",
};

export function ConnectionsList({ onAsk, onPress }: {
  onAsk?: (s: string) => void;
  /** Sign-up's own handling: finish sign-up first, then go where the button leads. */
  onPress?: (a: NonNullable<Connection["action"]>) => void;
}) {
  const [, go] = useLocation();
  const list = trpc.dashboard.connections.useQuery(undefined, { staleTime: 15_000 });
  // Google Drive (New feature 85): the picker, then the same upload the chat uses.
  const drive = trpc.dashboard.driveConfig.useQuery(undefined, { staleTime: 60_000 });
  const uploader = useUploader();
  const [picking, setPicking] = useState(false);
  const fromDrive = async () => {
    const cfg = drive.data;
    if (!cfg?.ready) { toast.message("Google Drive is not available yet."); return; }
    setPicking(true);
    try {
      const { files, failed } = await chooseFromDrive(cfg);
      if (files.length) {
        const r = await uploader.take(files);
        toast.success(`${r.documents + r.pictures} file${r.documents + r.pictures === 1 ? "" : "s"} from Drive added. The chat says what each was read as.`);
      }
      if (failed.length) toast.error(failed.join(". "), { duration: Infinity, closeButton: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Google Drive could not be opened just now.");
    } finally {
      setPicking(false);
    }
  };
  const rows = (list.data ?? []) as Connection[];
  if (list.isLoading) return <div className="py-4 text-[13px] opacity-40">Checking what is connected…</div>;
  if (list.isError) return <div className="py-4 text-[13px] opacity-60">Could not check your connections just now.</div>;
  const press = (a: NonNullable<Connection["action"]>) => {
    if (a.go === "drive:pick") { void fromDrive(); return; }
    if (onPress) { onPress(a); return; }
    if (a.href) { window.location.href = a.href; return; }
    if (a.say) { if (onAsk) onAsk(a.say); else go(`/app?ask=${encodeURIComponent(a.say)}`); return; }
    if (a.go) go(a.go);
  };
  return (
    <div className="flex flex-col gap-2">
      {rows.map((c) => (
        <div key={c.key} className="flex items-center justify-between gap-4 rounded-xl border border-[var(--shell-line,rgba(127,127,127,0.3))] px-4 py-3.5">
          <div className="min-w-0">
            <p className="text-[13px]">{c.label} <span className="ml-1 rounded border border-[var(--shell-line,rgba(127,127,127,0.3))] px-1.5 py-px text-[11px] opacity-60">{STATE_WORD[c.state]}</span></p>
            <p className="mt-0.5 text-[12px] opacity-60">{c.brings}</p>
            <p className="mt-0.5 text-[12px] opacity-45">{c.detail}</p>
          </div>
          {c.action && (
            <button
              onClick={() => press(c.action!)}
              className="shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-medium"
              style={{ background: "var(--shell-send, #2563eb)", color: "var(--shell-send-fg, #fff)" }}
            >
              {c.action.go === "drive:pick" && picking ? "Reading…" : c.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * CRAM INSIDE CHATGPT, CLAUDE OR GEMINI (New feature 87): the address to add in the other
 * app, and each assistant he has let read the account, with Disconnect, which ends it at once.
 * Reading only: those apps cannot change, draft or send anything here.
 */
export function AssistantsList() {
  const utils = trpc.useUtils();
  const list = trpc.dashboard.assistants.useQuery(undefined, { staleTime: 15_000 });
  const end = trpc.dashboard.endAssistant.useMutation({
    onSuccess: (r) => { void utils.dashboard.assistants.invalidate(); toast.success(r.ended ? "Disconnected. It can no longer read your account." : "That was already disconnected."); },
    onError: () => toast.error("It could not be disconnected just now. Try again in a moment."),
  });
  if (list.isLoading) return null;
  if (list.isError || !list.data) return <div className="py-2 text-[13px] opacity-60">Could not check which assistants can read your account.</div>;
  const { address, grants } = list.data;
  return (
    <div className="mt-4 rounded-xl border border-[var(--shell-line,rgba(127,127,127,0.3))] px-4 py-3.5">
      <p className="text-[13px]">Use Cram inside ChatGPT, Claude or Gemini</p>
      <p className="mt-0.5 text-[12px] opacity-60">
        Add this address there as a connector. You sign in here and say Allow; then you can ask about your deals, clients and properties from that app. It can read only: it cannot change, draft or send anything.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded border border-[var(--shell-line,rgba(127,127,127,0.3))] px-2 py-1 text-[12px]">{address}</code>
        <button
          onClick={() => { void navigator.clipboard?.writeText(address).then(() => toast.success("Address copied.")).catch(() => toast.message(address)); }}
          className="shrink-0 rounded-lg border border-[var(--shell-line,rgba(127,127,127,0.3))] px-3 py-1 text-[12px]"
        >
          Copy
        </button>
      </div>
      {grants.length > 0 && (
        <div className="mt-3 flex flex-col">
          {grants.map((g) => (
            <div key={g.id} className="flex items-center justify-between gap-3 border-t border-[var(--shell-line,rgba(127,127,127,0.3))] py-2">
              <div className="min-w-0">
                <p className="truncate text-[13px]">{g.app}</p>
                <p className="text-[11px] opacity-50">
                  Allowed {new Date(g.since).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                  {g.lastUsed ? ` · last read ${new Date(g.lastUsed).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : " · not used yet"}
                </p>
              </div>
              <button
                disabled={end.isPending}
                onClick={() => end.mutate({ id: g.id })}
                className="shrink-0 rounded-lg border border-[var(--shell-line,rgba(127,127,127,0.3))] px-3 py-1 text-[12px]"
              >
                Disconnect
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
