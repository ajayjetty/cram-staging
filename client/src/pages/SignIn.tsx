import { useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import "@/shell/shell.css";

export default function SignIn() {
  const [, navigate] = useLocation();
  const { refetch } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email || !password) return;
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Login failed");
        return;
      }
      refetch();
      // Redirect to return path, or super-admin for super admins, or dashboard
      const params = new URLSearchParams(window.location.search);
      const returnPath = params.get("return");
      if (returnPath && returnPath.startsWith("/mcp/") && !returnPath.startsWith("//")) {
        // An assistant asking to connect (New feature 87): the consent page is the server's, a full load.
        window.location.assign(returnPath);
      } else if (returnPath) {
        navigate(returnPath);
      } else if (data?.isSuperAdmin) {
        navigate("/super-admin");
      } else {
        navigate("/app");
      }
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  /**
   * THE FIRST SCREEN ANYBODY SEES, and it was still the old product.
   *
   * A blue disc with a lightning bolt, a bold 2xl heading, a card under a heavy shadow,
   * and a line that said "Sign in to your AI Crew dashboard", the one word the whole
   * design is built to stop being. Somebody signing in met a different product to the one
   * they were about to use.
   *
   * Same tokens as the shell (`data-shell`), so this screen and the one behind it are the
   * same colour in both light and dark without a second palette to keep in step.
   */
  return (
    <div
      data-shell
      className="flex min-h-dvh items-center justify-center bg-[var(--shell-bg)] px-6 text-[var(--shell-fg)]"
    >
      <div className="w-full max-w-[360px]">
        <h1 className="text-center text-[22px] font-medium tracking-tight">Cram</h1>
        <p className="mt-1.5 text-center text-[13px] opacity-75">Your crew worked. Come see.</p>

        <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Email</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-2.5 text-[14px] outline-none transition placeholder:opacity-35 focus:border-[var(--shell-line-strong)]"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Password</span>
            <span className="relative block">
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] py-2.5 pl-3 pr-10 text-[14px] outline-none transition focus:border-[var(--shell-line-strong)]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 opacity-75 transition hover:opacity-90"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </span>
          </label>

          <button
            type="submit"
            disabled={loading || !email || !password}
            className="mt-2 w-full rounded-lg py-2.5 text-[14px] font-medium transition disabled:opacity-40"
            style={{ background: "var(--shell-send)", color: "var(--shell-send-fg)" }}
          >
            {loading ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-center text-[13px] opacity-75">
          No account yet? Accounts are set up by our team: support@example.com
        </p>
      </div>
    </div>
  );
}
