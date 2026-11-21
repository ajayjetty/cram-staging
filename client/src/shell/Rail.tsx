import { useModulesOn } from "./modulesOn";
import { Fragment, useEffect, useState } from "react";
/**
 * The rail: threads, and the places that are not chat. Customers is horizontal (every business); Deals only with the real-estate module.
 *
 * Four, not forty-eight. Every other route still works and still resolves, so deep links
 * and anything already linked keep going; they simply stop being navigation. A menu with
 * forty-eight entries is not a menu, it is a filing cabinet with the drawers left open.
 *
 * The crew is deliberately absent. Maya, Theo, Rio and the rest are how the work is
 * organised internally and how we reason about ownership, and a business owner wants to
 * know the campaign went out, not which named agent wrote it. Asking them to learn a cast
 * of characters is the same tax as asking them to learn a menu.
 */
import { Link, useLocation } from "wouter";
import { MessageSquare, Library, BookOpen, Settings, PanelLeftClose, Plus, Users, Briefcase, Lightbulb, Building2, KeyRound, ListChecks, MessagesSquare, LifeBuoy, UsersRound, UserSearch } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { TRADE_SCREENS_NOT_READ, tradeForRail, type TradeAnswer } from "./railParts";

/**
 * Library is one place with a type switcher inside it, not three. It spans the book (deals,
 * customers), the paper (documents), what went out (campaigns, emails, texts, social,
 * blogs) and what came back (reviews, enquiries). Knowledge is separate on purpose:
 * Knowledge is what the product was GIVEN, Library is what the business HAS and SENT.
 */
const PLACES = [
  { href: "/app", label: "Chat", icon: MessageSquare },
  // Today: what needs a yes, the owner's list, what the crew did. The phone's first tab.
  { href: "/app/today", label: "Today", icon: ListChecks },
  // Customers writing to the business, on its website or by email (New feature 36): every business has one.
  { href: "/app/chats", label: "Customer chats", icon: MessagesSquare, module: "inbox" },
  { href: "/app/library", label: "Library", icon: Library },
  { href: "/app/knowledge", label: "Knowledge", icon: BookOpen },
  /**
   * Customers is horizontal: every business has it. Deals is a real-estate tool and is
   * only listed when the account has that module, a vertical is everything horizontal
   * PLUS its own, and a drum school must never see a Deals tab. `vertical` marks the row;
   * the render below asks `dashboard.getVerticalModule` and filters.
   */
  { href: "/app/customers", label: "Customers", icon: Users },
  /**
   * Team (New feature 83): who has which deal and client, and what each person did. Listed
   * only when more than one person signs in to the account.
   */
  { href: "/app/team", label: "Team", icon: UsersRound, onlyWhen: "team" },
  { href: "/app/deals", label: "Deals", icon: Briefcase, vertical: "realestate" },
  // Every client he is finding space for (New feature 89).
  { href: "/app/clients", label: "Clients", icon: UserSearch, vertical: "realestate" },
  { href: "/app/properties", label: "Properties", icon: Building2, vertical: "realestate" },
  { href: "/app/management", label: "Property Management", icon: KeyRound, vertical: "realestate" },
  /**
   * Asked for: what this account asked for that the product could not do yet, with a
   * vote. Listed only once there is something in it, so a new account never sees an
   * empty tab, and a competitor's account sees only what it typed itself.
   */
  { href: "/app/asked", label: "Asked for", icon: Lightbulb, onlyWhen: "asked" },
  /**
   * Inside the shell, not the old page. Every control is the same procedure it always
   * called; what went is the second sidebar, the trial banner and the blue button. A
   * settings screen that looks like a different product undoes the whole shell in one
   * click, which is exactly what it did.
   */
  // Set up in one sitting (R3): reports, forms, contacts, profile, email and social, each shown done or not (Setup.tsx).
  { href: "/app/setup", label: "Set up", icon: ListChecks },
  { href: "/app/settings", label: "Settings", icon: Settings },
  // Writing to our team (New feature 35), beside Settings. The phone has it under More.
  { href: "/app/support", label: "Support", icon: LifeBuoy },
] as const;

export function Rail({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const [here, go] = useLocation();
  const module = trpc.dashboard.getVerticalModule.useQuery(undefined, { staleTime: 60_000 });
  // The trade's screens, or that the trade could not be read just now (railParts.ts): never another trade's.
  const { mod, notRead: tradeNotRead } = tradeForRail(module.data as TradeAnswer, module.isError);
  // Where a trade's screens sit in the list: the line that they could not be read goes there.
  const tradeAt = PLACES.findIndex((p) => "vertical" in p);
  const asked = trpc.asked.count.useQuery(undefined, { staleTime: 60_000 });
  const people = trpc.people.names.useQuery(undefined, { staleTime: 60_000, retry: false });
  const threads = trpc.dashboard.listThreads.useQuery(undefined, { refetchOnWindowFocus: false, staleTime: 5_000 });
  // Search his past chats (New feature 90): the conversations where the words were said.
  const [q, setQ] = useState("");
  const [asking, setAsking] = useState("");
  useEffect(() => { const t = setTimeout(() => setAsking(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const found = trpc.dashboard.searchChats.useQuery({ q: asking }, { enabled: asking.length >= 2, staleTime: 10_000 });
  const modulesOn = useModulesOn();
  const places = PLACES.filter((p) =>
    (!("vertical" in p) || p.vertical === mod)
    // A screen of a module that is switched off on this server is not listed.
    && (!("module" in p) || modulesOn == null || modulesOn.includes(p.module)) // parse-only: a module's name in the server's own list
    && (!("onlyWhen" in p)
      || (p.onlyWhen === "asked" && (asked.data?.count ?? 0) > 0)
      || (p.onlyWhen === "team" && (people.data?.length ?? 0) > 1)));
  if (!open) return null;

  return (
    <>
      {/*
        Same rule as the panel: a column when there is room, a sheet when there is not.
        A 240px rail and a 480px panel either side of a 720px measure needs 1440px, and
        below that the conversation is the thing that loses. Under `lg` the rail slides
        over instead of taking space, and the scrim only exists in that mode.
      */}
      <div
        onClick={onToggle}
        aria-hidden="true"
        className="fixed inset-0 z-40 bg-black/40 lg:hidden"
      />
      <aside className="fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-[var(--shell-line)] bg-[var(--shell-rail)] shadow-2xl lg:static lg:z-auto lg:h-full lg:shrink-0 lg:shadow-none">
      <div className="flex items-center justify-between px-3 py-3">
        <span className="text-[13px] font-medium tracking-tight opacity-70">Cram</span>
        <button
          onClick={onToggle}
          aria-label="Hide sidebar"
          className="rounded-md p-1.5 opacity-50 transition hover:bg-[var(--shell-hover)] hover:opacity-100"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>

      {/*
        NEW CHAT STARTS ONE (Bug 5). It used to take you to the one conversation and say
        threads were coming. It opens an empty conversation; nothing is created until the
        first message, so pressing it and changing your mind leaves no blank row behind.
      */}
      <div className="px-2">
        <button
          onClick={() => go("/app/new")}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[14px] transition hover:bg-[var(--shell-hover)]"
        >
          <Plus className="h-4 w-4 opacity-60" />
          New chat
        </button>
      </div>

      <nav className="mt-3 space-y-0.5 px-2">
        {places.map((place) => {
          const { href, label, icon: Icon } = place;
          const firstAfterTrade = tradeNotRead && tradeAt >= 0 && place === places.find((p) => (PLACES as readonly unknown[]).indexOf(p) > tradeAt);
          const active = href === "/app"
            ? here === "/app" || here === "/app/new" || here.startsWith("/app/t/")
            : here === href || here.startsWith(href);
          return (
            <Fragment key={href}>
              {firstAfterTrade && <div role="status" className="px-2.5 py-2 text-[12px] leading-snug opacity-60">{TRADE_SCREENS_NOT_READ}</div>}
              <Link
                href={href}
                className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[14px] transition ${
                  active ? "bg-[var(--shell-active)] font-medium" : "hover:bg-[var(--shell-hover)]"
                }`}
              >
                <Icon className="h-4 w-4 opacity-60" />
                {label}
              </Link>
            </Fragment>
          );
        })}
        {tradeNotRead && tradeAt >= 0 && !places.some((p) => (PLACES as readonly unknown[]).indexOf(p) > tradeAt) && (
          <div role="status" className="px-2.5 py-2 text-[12px] leading-snug opacity-60">{TRADE_SCREENS_NOT_READ}</div>
        )}
      </nav>

      {/*
        Every conversation, newest first, each titled by the owner's first message in it
        (never a summary a model wrote). The newest is the one /app opens.
      */}
      <div className="mt-6 min-h-0 flex-1 overflow-y-auto px-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search chats"
          aria-label="Search chats"
          className="mb-2 w-full rounded-md border border-[var(--shell-line)] bg-[var(--shell-input)] px-2.5 py-1.5 text-[13px] outline-none placeholder:opacity-40 focus:border-[var(--shell-line-strong)]"
        />
        {asking.length >= 2 ? (
          <>
            <div className="px-2.5 pb-2 text-[11px] font-medium uppercase tracking-wide opacity-40">Found in</div>
            {found.isLoading && <div className="px-2.5 text-[13px] opacity-40">Searching…</div>}
            {found.data && !found.data.length && <div className="px-2.5 text-[13px] leading-relaxed opacity-40">No chat has "{asking}".</div>}
            {/* A search that failed is said, never left blank as if nothing had the words (piece 6 of the sweep, 10-10). */}
            {found.isError && !found.data && <div className="px-2.5 text-[13px] leading-relaxed opacity-50" role="status">Your chats could not be searched just now.</div>}
            {(found.data ?? []).map((f) => (
              <Link
                key={f.threadId}
                href={`/app/t/${f.threadId}`}
                title={f.title}
                className="block rounded-lg px-2.5 py-1.5 text-[13px] transition hover:bg-[var(--shell-hover)]"
              >
                <span className="block truncate">{f.title || "Conversation"}</span>
                <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-snug opacity-50">
                  {new Date(f.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} · {f.role === "user" ? "You" : "Reply"}: {f.line}
                </span>
              </Link>
            ))}
          </>
        ) : <>
        <div className="px-2.5 pb-2 text-[11px] font-medium uppercase tracking-wide opacity-40">
          Recent
        </div>
        {threads.data && !threads.data.length && (
          <div className="px-2.5 text-[13px] leading-relaxed opacity-40">No conversations yet.</div>
        )}
        {/* A list that could not be read says so: a blank under "Recent" reads as no chats. */}
        {threads.isError && !threads.data && (
          <div className="px-2.5 text-[13px] leading-relaxed opacity-50" role="status">Your chats could not be read just now.</div>
        )}
        {(threads.data ?? []).map((t, i) => {
          const active = here === `/app/t/${t.id}` || (here === "/app" && i === 0);
          return (
            <Link
              key={t.id}
              href={`/app/t/${t.id}`}
              title={t.title}
              className={`block truncate rounded-lg px-2.5 py-1.5 text-[13px] transition ${
                active ? "bg-[var(--shell-active)] font-medium" : "opacity-75 hover:bg-[var(--shell-hover)] hover:opacity-100"
              }`}
            >
              {t.title || "Conversation"}
            </Link>
          );
        })}
        </>}
      </div>
      </aside>
    </>
  );
}
