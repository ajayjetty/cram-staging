/**
 * Where /signup goes now. The owner, 2026-09-27: "there's no sign up, businesses talk to sales
 * and we give them secure access." The server refuses /api/auth/signup too; this page is what
 * a person who followed an old link sees instead of a form that would fail.
 */
import { useLocation } from "wouter";

export default function AccessByInvitation() {
  const [, navigate] = useLocation();
  return (
    <div data-shell className="flex min-h-dvh items-center justify-center bg-[var(--shell-bg)] px-6 text-[var(--shell-fg)]">
      <div className="w-full max-w-[400px] text-center">
        <h1 className="text-[22px] font-medium tracking-tight">Access is set up by our team</h1>
        <p className="mt-3 text-[14px] leading-relaxed opacity-70">
          Cram accounts are created for each business by us, with a secure login. Write to{" "}
          <span className="font-medium">support@example.com</span> and we will get you set up.
        </p>
        <p className="mt-6 text-[13px] opacity-75">
          Already have a login?{" "}
          <button onClick={() => navigate("/signin")} className="underline underline-offset-2 opacity-80 hover:opacity-100">
            Sign in
          </button>
        </p>
      </div>
    </div>
  );
}
