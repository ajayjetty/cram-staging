/**
 * The sign-up link a person was given by the account's owner (New feature 83).
 *
 * It says whose account it is and the name and email the owner put in, the person picks a
 * password, and they land in the same account. A link used or out of date says so and changes
 * nothing. The server keeps the rules (server/people.ts): one use, 7 days, an email that
 * already has its own login cannot join.
 */
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import "@/shell/shell.css";

type Look = { ok: true; name: string; email: string; account: string } | { ok: false; why: string };

export default function Join({ code }: { code: string }) {
  const [, navigate] = useLocation();
  const { refetch } = useAuth();
  const [look, setLook] = useState<Look | null>(null);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch(`/api/join/${encodeURIComponent(code)}`, { credentials: "include" })
      .then((r) => r.json())
      .then((d: Look) => setLook(d))
      .catch(() => setLook({ ok: false, why: "Could not read this link just now. Try again in a moment." }));
  }, [code]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) { toast.error("Pick a password of at least 8 characters."); return; }
    if (password !== again) { toast.error("The two passwords are not the same."); return; }
    setLoading(true);
    try {
      const res = await fetch("/api/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ code, password }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "That did not go through."); return; }
      refetch();
      navigate("/app");
    } catch {
      toast.error("Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  const input = "w-full rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-2.5 text-[14px] outline-none transition focus:border-[var(--shell-line-strong)]";

  return (
    <div data-shell className="flex min-h-dvh items-center justify-center bg-[var(--shell-bg)] px-6 text-[var(--shell-fg)]">
      <div className="w-full max-w-[360px]">
        <h1 className="text-center text-[22px] font-medium tracking-tight">Cram</h1>
        {!look ? (
          <p className="mt-6 text-center text-[13px] opacity-50">Reading the link…</p>
        ) : !look.ok ? (
          <>
            <p className="mt-6 text-center text-[14px]">{look.why}</p>
            <p className="mt-4 text-center text-[13px] opacity-50">
              Already have a login? <a href="/signin" className="underline">Sign in</a>
            </p>
          </>
        ) : (
          <>
            <p className="mt-1.5 text-center text-[13px] opacity-60">Join {look.account}</p>
            <p className="mt-6 text-[13px]">{look.name}, you are signing in as <span className="font-medium">{look.email}</span>. Pick your password.</p>
            <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium">Password</span>
                <span className="relative block">
                  <input type={show ? "text" : "password"} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${input} pr-10`} />
                  <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 opacity-45 transition hover:opacity-90">
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </span>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium">The same password again</span>
                <input type={show ? "text" : "password"} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={input} />
              </label>
              <button type="submit" disabled={loading || !password || !again}
                className="mt-2 w-full rounded-lg py-2.5 text-[14px] font-medium transition disabled:opacity-40"
                style={{ background: "var(--shell-send)", color: "var(--shell-send-fg)" }}>
                {loading ? "Signing in…" : "Join and sign in"}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
