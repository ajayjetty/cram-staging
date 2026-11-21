import { useAuth } from "@/_core/hooks/useAuth";
import SupportDesk from "@/components/staff/SupportDesk";
import { Loader2 } from "lucide-react";

/**
 * /support-ops: OUR side of the support channel, on a page of its own. The desk itself is
 * components/staff/SupportDesk.tsx, the same one /staff shows (New feature 59); a link
 * `/support-ops?business=12` opens that account's thread.
 *
 * The gate that matters is the server's (every desk procedure checks the DB-loaded user for a
 * superadmin or the admin role, then the account). What this page adds is courtesy: anyone
 * else gets a plain "Nothing here." and no query is ever mounted for them, so the page leaks
 * neither data nor its own purpose.
 */
export default function SupportOpsPage() {
  const { user, loading } = useAuth();
  const ours = user?.role === "admin" || (user as { isSuperAdmin?: boolean } | null)?.isSuperAdmin === true;

  // h-screen, NOT min-h-screen: index.css gives every `.flex` a `min-height: 0`
  // (a flexbox-overflow fix), which silently zeroes min-h-screen on the same node
  // and parks this text at the top of the viewport instead of the middle.
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!ours) {
    // Honest and plain, for signed-out visitors and everyone not on our team alike.
    return (
      <div className="flex h-screen items-center justify-center">
        <p className="text-sm text-muted-foreground">Nothing here.</p>
      </div>
    );
  }
  const asked = Number(new URLSearchParams(window.location.search).get("business") ?? 0) || null;
  return (
    <div className="h-screen bg-background p-3">
      <SupportDesk initialBusiness={asked} className="h-full" />
    </div>
  );
}
