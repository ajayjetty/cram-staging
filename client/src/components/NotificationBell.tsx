import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import {
  Bell, ListTodo, Phone, Star, Megaphone, Globe, UserPlus, CheckCircle2, Trash2, Handshake,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

// Per-type presentation + where clicking the notification should take the owner.
// Only these feed types ring the bell. Conversational AI replies (assistant_message)
// and the daily briefing are intentionally excluded, they live in the feed, not here.
const TYPE_META: Record<string, { icon: React.ElementType; color: string; href: string; label: string }> = {
  task_update:   { icon: ListTodo,    color: "text-orange-500",   href: "/task-queue",     label: "Task" },
  am_resolution: { icon: CheckCircle2,color: "text-emerald-500",  href: "/task-queue",     label: "Resolved" },
  call_summary:  { icon: Phone,       color: "text-blue-500",     href: "/receptionist",   label: "Call" },
  review_draft:  { icon: Star,        color: "text-yellow-500",   href: "/reputation",     label: "Review" },
  campaign_draft:{ icon: Megaphone,   color: "text-purple-500",   href: "/marketer",       label: "Campaign" },
  geo_report:    { icon: Globe,       color: "text-green-500",    href: "/geo-seo",        label: "GEO" },
  lead_captured: { icon: UserPlus,    color: "text-cyan-500",     href: "/dashboard",      label: "Lead" },
  partner_message:{ icon: Handshake,  color: "text-pink-500",     href: "/co-marketing",   label: "Partner" },
};
const NOTIFY_TYPES = new Set(Object.keys(TYPE_META));

function timeAgo(date: string | number | Date): string {
  const d = new Date(date).getTime();
  const s = Math.max(0, Math.floor((Date.now() - d) / 1000));
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(date).toLocaleDateString([], { month: "short", day: "numeric" });
}

export function NotificationBell() {
  const [, navigate] = useLocation();
  const feed = trpc.dashboard.getFeed.useQuery(undefined, { refetchInterval: 15000 });
  const utils = trpc.useUtils();
  const markAllRead = trpc.dashboard.markAllRead.useMutation({
    onSuccess: () => utils.dashboard.getFeed.invalidate(),
  });
  const [open, setOpen] = useState(false);
  const [ringing, setRinging] = useState(false);
  const seenIds = useRef<Set<number>>(new Set());
  const initialized = useRef(false);
  const ringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // "Clear all" hides everything up to this moment (per-device; never deletes the
  // dashboard feed). Persisted so cleared notifications stay cleared across reloads.
  const [clearedAt, setClearedAt] = useState<number>(() => {
    const v = typeof localStorage !== "undefined" ? localStorage.getItem("nb_cleared_at") : null;
    return v ? Number(v) : 0;
  });

  const items = (feed.data ?? []).filter(
    (f: any) => NOTIFY_TYPES.has(f.feedType) && new Date(f.createdAt).getTime() > clearedAt,
  );
  const unread = items.filter((f: any) => !f.isRead);
  const unreadCount = unread.length;

  // Ring the bell when genuinely NEW notifications arrive (skip the first load) -
  // replaces the old bottom-right toast.
  useEffect(() => {
    if (!feed.data) return;
    const fresh = unread.filter((f: any) => !seenIds.current.has(f.id));
    if (initialized.current && fresh.length > 0) {
      setRinging(false);
      requestAnimationFrame(() => setRinging(true));
      if (ringTimer.current) clearTimeout(ringTimer.current);
      ringTimer.current = setTimeout(() => setRinging(false), 950);
    }
    for (const f of unread) seenIds.current.add(f.id);
    initialized.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed.dataUpdatedAt]);

  useEffect(() => () => { if (ringTimer.current) clearTimeout(ringTimer.current); }, []);

  const goTo = (href: string) => { setOpen(false); navigate(href); };

  const clearAll = () => {
    const now = Date.now();
    setClearedAt(now);
    try { localStorage.setItem("nb_cleared_at", String(now)); } catch { /* storage unavailable */ }
    if (unreadCount > 0) markAllRead.mutate();
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o && unreadCount > 0) markAllRead.mutate();
      }}
    >
      <PopoverTrigger asChild>
        <button
          className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg hover:bg-muted transition-colors"
          aria-label="Notifications"
        >
          <Bell className={`w-5 h-5 ${ringing ? "animate-bell-ring " : ""}${unreadCount > 0 ? "text-foreground" : "text-muted-foreground"}`} />
          {unreadCount > 0 && (
            <span className="absolute top-0.5 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-background">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] p-0 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold">Notifications</span>
            {unreadCount > 0 && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-primary/15 text-primary">{unreadCount} new</span>
            )}
          </div>
          {items.length > 0 && (
            <button
              onClick={clearAll}
              className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear all
            </button>
          )}
        </div>
        <div className="max-h-[26rem] overflow-y-auto">
          {items.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mx-auto mb-3">
                <Bell className="w-5 h-5 text-muted-foreground/50" />
              </div>
              <p className="text-sm font-medium">You're all caught up</p>
              <p className="text-xs text-muted-foreground mt-1">Updates from your crew will show up here.</p>
            </div>
          ) : (
            items.map((f: any) => {
              const meta = TYPE_META[f.feedType] ?? TYPE_META.briefing;
              const Icon = meta.icon;
              return (
                <button
                  key={f.id}
                  onClick={() => goTo(meta.href)}
                  className={`w-full text-left flex gap-3 px-4 py-3 border-b border-border/40 hover:bg-muted/50 transition-colors relative ${
                    f.isRead ? "" : "bg-primary/[0.04]"
                  }`}
                >
                  {!f.isRead && <span className="absolute left-1.5 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-primary" />}
                  <div className={`w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0 ${meta.color}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm leading-snug line-clamp-2 ${f.isRead ? "text-muted-foreground" : "text-foreground"}`}>
                      {f.content}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[11px] font-medium text-muted-foreground/80">{meta.label}</span>
                      <span className="text-[11px] text-muted-foreground/50">· {timeAgo(f.createdAt)}</span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
