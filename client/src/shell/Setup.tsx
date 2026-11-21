/**
 * SET UP IN ONE SITTING (R3, the owner 11-04; server/brokerSetup.ts): five steps in order, each shown done, now or next, with what was
 * saved (counts and a few of his own, by name) and what is not on file. Each step's one action runs on the path that already exists:
 * the one upload (upload.ts), the forms library, the contact import (Customers.tsx ImportButton), the profile in Settings, and the
 * connections list. Nothing here imports, reads or sends by itself.
 */
import { useRef } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { btn } from "@/lib/looks";
import { useUploader } from "./upload";
import { ImportButton } from "./Customers";
import { ConnectionsList } from "./Connections";

export function Setup() {
  const [, go] = useLocation();
  const utils = trpc.useUtils();
  const setup = trpc.onboarding.brokerSetup.useQuery(undefined, { refetchInterval: 15000, refetchOnWindowFocus: true });
  const uploader = useUploader();
  const fileRef = useRef<HTMLInputElement>(null);
  const again = () => void utils.onboarding.brokerSetup.invalidate();
  const steps = setup.data?.steps ?? [];
  const now = setup.data?.now ?? null;

  const action = (key: string) => {
    if (key === "reports" || key === "forms") return (
      <>
        <input ref={fileRef} type="file" multiple className="hidden" onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) { await uploader.take(files); again(); }
        }} />
        <button disabled={uploader.busy} onClick={() => fileRef.current?.click()} className={btn("primary").className} style={btn("primary").style}>
          {uploader.busy ? "Adding…" : key === "reports" ? "Upload reports" : "Upload forms"}
        </button>
        {key === "forms" ? <button onClick={() => go("/app/library")} className={btn("quiet").className}>Open your forms</button> : null}
      </>
    );
    if (key === "contacts") return <ImportButton onDone={again} />;
    if (key === "profile") return <button onClick={() => go("/app/settings")} className={btn("primary").className} style={btn("primary").style}>Open your profile</button>;
    if (key === "connect") return <div className="w-full"><ConnectionsList /></div>;
    return null;
  };

  return (
    <div className="mx-auto w-full max-w-[720px] overflow-y-auto px-4 py-8">
      <h1 className="text-[20px] font-semibold">Set up</h1>
      <p className="mt-1 text-[13px] opacity-60">{steps.length ? `${steps.filter((s) => s.done).length} of ${steps.length} done` : ""}</p>
      {setup.isError ? <p className="mt-4 text-[13px] opacity-70">Your setup could not be read just now.</p> : null}
      <ol className="mt-6 space-y-3">
        {steps.map((s, i) => {
          const isNow = s.key === now;
          return (
            <li key={s.key} className={`rounded-xl border px-4 py-3 ${isNow ? "border-[var(--shell-line-strong)]" : "border-[var(--shell-line)]"}`}>
              <div className="flex items-center gap-3">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-medium ${s.done ? "border border-[var(--shell-line-strong)] opacity-60" : isNow ? "bg-[#C96442] text-white dark:bg-[#E08A6A]" : "border border-dashed border-[var(--shell-line-strong)] opacity-60"}`}>{s.done ? "✓" : i + 1}</span>
                <span className={`text-[14px] ${isNow ? "font-semibold" : "font-medium"}`}>{s.title}</span>
              </div>
              {s.counts.length || s.examples.length || s.missing.length ? (
                <div className="mt-2 pl-9 text-[12.5px] leading-relaxed">
                  {s.counts.length ? <div>{s.counts.join(" · ")}</div> : null}
                  {s.examples.length ? <div className="opacity-60">{s.examples.join(" · ")}</div> : null}
                  {s.missing.length ? <div className="opacity-70">Not on file yet: {s.missing.join(", ")}</div> : null}
                </div>
              ) : null}
              {isNow || !s.done ? <div className="mt-3 flex flex-wrap items-center gap-2 pl-9">{action(s.key)}</div> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
