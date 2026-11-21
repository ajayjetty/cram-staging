import { useAuth } from "@/_core/hooks/useAuth";
import { Avatar } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
} from "@/components/ui/sidebar";
import { CREW, type CrewMemberId } from "@shared/crew";
import { CrewAvatar } from "./CrewAvatar";
import { UsersRound, Building2
} from "lucide-react";
import { useIsMobile } from "@/hooks/useMobile";
import {
  Anchor,
  BarChart3,
  Bot,
  Globe,
  LayoutDashboard,
  LogOut,
  Users,
  Newspaper,
  Target,
  Handshake,
  Tag,
  Award,
  Car,
  Printer,
  CalendarClock,
  MessageSquare,
  Sparkles,
  Phone,
  PanelLeft,
  Shield,
  Star,
  Mail,
  ListTodo,
  Share2,
  CalendarDays,
  Zap,
  Clock,
  History,
  LifeBuoy,
  Settings,
  Plug,
  Images,
} from "lucide-react";
import { CSSProperties, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { DashboardLayoutSkeleton } from "./DashboardLayoutSkeleton";
import { TrialBanner } from "./TrialBanner";
import { Button } from "./ui/button";
import { NotificationBell } from "./NotificationBell";
import { SchedulerPanel } from "./SchedulerPanel";
import { WorkspaceBrand } from "./WorkspaceBrand";
import CrewOverlays from "./CrewOverlays";
import { trpc } from "@/lib/trpc";

type NavItem = {
  icon: typeof Zap;
  label: string;
  path: string;
  gated?: "loyalty" | "auto" | "realestate";
  adminOnly?: boolean;
};

// The sidebar reads like a team, not a toolbox: the owner's home surfaces on
// top, then each AI employee (from the shared crew roster) with the workrooms
// they own. Identity lives in shared/crew.ts, this file only lays it out.
const navGroups: { crew?: CrewMemberId; title?: string; items: NavItem[] }[] = [
  {
    // Four doors, not six. The Dashboard carries the briefing, goals, what needs your
    // yes, what's worth doing next, and the numbers. Opportunities and Your Team came
    // out of the sidebar (their routes still resolve, so deep links and "see all"
    // links keep working), they were competing with the Dashboard, not adding to it.
    items: [
      { icon: LayoutDashboard, label: "Dashboard", path: "/dashboard" },
      { icon: Sparkles, label: "Assistant", path: "/assistant" },
      // The brokerage's daily object. Sits with the four doors rather than in a crew
      // group because a deal is not one worker's business, it is the thing the whole
      // firm is organised around.
      { icon: Building2, label: "Deals", path: "/deals", gated: "realestate" },
      { icon: ListTodo, label: "Task Queue", path: "/task-queue" },
      { icon: History, label: "Activity", path: "/activity" },
      // The line to US, not to the crew: message the Cram team, replies by email.
      { icon: LifeBuoy, label: "Support", path: "/support" },
    ],
  },
  {
    crew: "maya",
    items: [
      { icon: BarChart3, label: "Marketer", path: "/marketer" },
      { icon: Target, label: "Paid Ads", path: "/paid-ads" },
      { icon: Tag, label: "Offers", path: "/offers" },
    ],
  },
  {
    crew: "cleo",
    items: [
      { icon: Share2, label: "Social Media", path: "/social-media" },
      { icon: CalendarDays, label: "Content Calendar", path: "/social-calendar" },
      { icon: Printer, label: "Design Studio", path: "/design" },
      { icon: Images, label: "Content Library", path: "/library" },
    ],
  },
  {
    crew: "theo",
    items: [
      { icon: Globe, label: "GEO / SEO", path: "/geo-seo" },
      { icon: Newspaper, label: "Microsites", path: "/microsites" },
      { icon: Bot, label: "Web Assistant", path: "/web-assistant" },
    ],
  },
  {
    crew: "piper",
    items: [
      { icon: Handshake, label: "Co-Marketing", path: "/co-marketing" },
      { icon: Award, label: "Loyalty", path: "/loyalty", gated: "loyalty" },
    ],
  },
  {
    crew: "ana",
    items: [
      { icon: Phone, label: "Receptionist", path: "/receptionist" },
      { icon: CalendarClock, label: "Appointments", path: "/appointments" },
      { icon: Users, label: "Contacts", path: "/contacts" },
      { icon: Car, label: "Garage", path: "/garage", gated: "auto" },
    ],
  },
  {
    crew: "rio",
    items: [
      { icon: Star, label: "Reputation", path: "/reputation" },
      { icon: Mail, label: "Review Requests", path: "/review-requests" },
    ],
  },
  {
    items: [
      { icon: Settings, label: "Settings", path: "/settings" },
      { icon: MessageSquare, label: "Admin Portal", path: "/admin", adminOnly: true },
    ],
  },
];

const crewById = new Map(CREW.map(m => [m.id, m]));

const SIDEBAR_WIDTH_KEY = "sidebar-width";
const DEFAULT_WIDTH = 260;
const MIN_WIDTH = 200;
const MAX_WIDTH = 480;

export default function DashboardLayout({
  children,
  fullHeight = false,
}: {
  children: React.ReactNode;
  /** When true, the content area is a bounded full-height flex column (app-shell
   *  layout for the Dashboard chat) instead of a normally-scrolling page. */
  fullHeight?: boolean;
}) {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    return saved ? parseInt(saved, 10) : DEFAULT_WIDTH;
  });
  const { loading, user } = useAuth();

  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, sidebarWidth.toString());
  }, [sidebarWidth]);

  if (loading) {
    return <DashboardLayoutSkeleton />;
  }

  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <div className="flex flex-col items-center gap-8 p-8 max-w-md w-full bg-card rounded-2xl shadow-xl border border-border">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-primary flex items-center justify-center">
              <Anchor className="h-5 w-5 text-primary-foreground" />
            </div>
            <span className="text-xl font-bold text-foreground">Cram</span>
          </div>
          <div className="flex flex-col items-center gap-3 text-center">
            <Shield className="h-12 w-12 text-primary" />
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Sign in to continue
            </h1>
            <p className="text-sm text-muted-foreground max-w-sm">
              Access your AI Crew dashboard. Your business operations are waiting.
            </p>
          </div>
          <Button
            onClick={() => {
              window.location.href = `/signin?return=${encodeURIComponent(window.location.pathname)}`;
            }}
            size="lg"
            className="w-full"
          >
            Sign In to Cram
          </Button>
          <p className="text-xs text-muted-foreground">
            No account?{" "}
            <a href="/signup" className="text-primary hover:underline font-medium">
              Start your free trial
            </a>
          </p>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider
      style={
        {
          "--sidebar-width": `${sidebarWidth}px`,
        } as CSSProperties
      }
    >
      <DashboardLayoutContent setSidebarWidth={setSidebarWidth} fullHeight={fullHeight}>
        {children}
      </DashboardLayoutContent>
    </SidebarProvider>
  );
}

type DashboardLayoutContentProps = {
  children: React.ReactNode;
  setSidebarWidth: (width: number) => void;
  fullHeight?: boolean;
};

function DashboardLayoutContent({
  children,
  setSidebarWidth,
  fullHeight = false,
}: DashboardLayoutContentProps) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const business = trpc.business.getMine.useQuery(undefined, { enabled: !!user });
  const bizName = business.data?.name;
  const { state, toggleSidebar } = useSidebar();
  const isCollapsed = state === "collapsed";
  const [isResizing, setIsResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();

  // Vertical gates: only show vertical features for business types where they fit.
  const loyaltyCfg = trpc.loyalty.get.useQuery(undefined, { staleTime: 5 * 60_000 });
  const autoCfg = trpc.auto.status.useQuery(undefined, { staleTime: 5 * 60_000 });
  // Vertical modules. A surface built for one trade is hidden from every other, because
  // a music venue shown a Deals tab full of tenant-rep stages learns the product was
  // built for somebody else. See server/verticalModule.ts.
  const vertical = trpc.dashboard.getVerticalModule.useQuery(undefined, { staleTime: 5 * 60_000 });
  const isVisible = (item: NavItem) =>
    (!item.adminOnly || user?.role === "admin") &&
    (item.gated !== "loyalty" || loyaltyCfg.data?.supported) &&
    (item.gated !== "auto" || autoCfg.data?.supported) &&
    (item.gated !== "realestate" || vertical.data?.module === "realestate");
  const visibleGroups = navGroups
    .map(group => ({ ...group, items: group.items.filter(isVisible) }))
    .filter(group => group.items.length > 0);
  const activeMenuItem = visibleGroups
    .flatMap(group => group.items)
    .find(item => item.path === location);

  useEffect(() => {
    if (isCollapsed) {
      setIsResizing(false);
    }
  }, [isCollapsed]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;
      const sidebarLeft = sidebarRef.current?.getBoundingClientRect().left ?? 0;
      const newWidth = e.clientX - sidebarLeft;
      if (newWidth >= MIN_WIDTH && newWidth <= MAX_WIDTH) {
        setSidebarWidth(newWidth);
      }
    };
    const handleMouseUp = () => setIsResizing(false);

    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing, setSidebarWidth]);

  return (
    <>
      <div className="relative" ref={sidebarRef}>
        <Sidebar collapsible="icon" className="border-r border-sidebar-border bg-sidebar" disableTransition={isResizing}>
          <SidebarHeader className="h-16 justify-center border-b border-sidebar-border">
            <div className="flex items-center gap-3 px-2 transition-all w-full">
              <button
                onClick={toggleSidebar}
                className="h-8 w-8 flex items-center justify-center hover:bg-sidebar-accent rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                aria-label="Toggle navigation"
              >
                <PanelLeft className="h-4 w-4 text-sidebar-foreground/60" />
              </button>
              {!isCollapsed && <WorkspaceBrand />}
            </div>
          </SidebarHeader>

          <SidebarContent className="gap-0 py-2">
            {visibleGroups.map((group, gi) => {
              const member = group.crew ? crewById.get(group.crew) : undefined;
              return (
              <SidebarGroup key={group.crew ?? group.title ?? `group-${gi}`} className="shrink-0 py-1">
                {member ? (
                  <SidebarGroupLabel className="h-9 gap-2 px-2">
                    <CrewAvatar member={member} size={20} />
                    <span className="truncate text-[13px] font-medium text-sidebar-foreground/80">
                      {member.name}
                      <span className="ml-1.5 text-[11px] font-normal text-sidebar-foreground/40">
                        {member.role}
                      </span>
                    </span>
                  </SidebarGroupLabel>
                ) : group.title ? (
                  <SidebarGroupLabel className="px-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/40">
                    {group.title}
                  </SidebarGroupLabel>
                ) : null}
                <SidebarGroupContent>
                  <SidebarMenu className="px-2">
                    {group.items.map(item => {
                      const isActive = location === item.path || location.startsWith(item.path + "/");
                      return (
                        <SidebarMenuItem key={item.path}>
                          <SidebarMenuButton
                            isActive={isActive}
                            onClick={() => setLocation(item.path)}
                            tooltip={item.label}
                            className={`h-9 transition-all font-normal rounded-lg focus-visible:ring-2 focus-visible:ring-ring ${
                              isActive
                                ? "bg-primary/15 text-primary font-medium"
                                : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                            }`}
                          >
                            <item.icon className={`h-4 w-4 ${isActive ? "text-primary" : "text-sidebar-foreground/50"}`} />
                            <span>{item.label}</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
              );
            })}
          </SidebarContent>

          <SidebarFooter className="p-3 border-t border-sidebar-border space-y-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-sidebar-accent transition-colors w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Avatar className="h-8 w-8 border border-sidebar-border shrink-0">
                    <span className="flex size-full items-center justify-center rounded-full text-xs font-semibold bg-primary/20 text-primary">
                      {user?.name?.charAt(0).toUpperCase() ?? user?.email?.charAt(0).toUpperCase() ?? "U"}
                    </span>
                  </Avatar>
                  {!isCollapsed && (
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate leading-none text-sidebar-foreground">
                        {user?.name || "Business Owner"}
                      </p>
                      <p className="text-xs text-sidebar-foreground/50 truncate mt-1">
                        {user?.email || ""}
                      </p>
                    </div>
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem
                  onClick={async () => {
                    // logout() lands on the login screen itself, with a full page load (Bug 221).
                    await logout();
                  }}
                  className="cursor-pointer text-destructive focus:text-destructive"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  <span>Sign out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarFooter>
        </Sidebar>

        <div
          className={`absolute top-0 right-0 w-1 h-full cursor-col-resize hover:bg-primary/30 transition-colors ${isCollapsed ? "hidden" : ""}`}
          onMouseDown={() => {
            if (isCollapsed) return;
            setIsResizing(true);
          }}
          style={{ zIndex: 50 }}
        />
      </div>

      <SidebarInset className={fullHeight ? "h-svh min-h-0 overflow-hidden" : undefined}>
        {/* Desktop top bar, notifications live top-right, the conventional spot. */}
        {!isMobile && (
          <div className="relative flex h-12 items-center justify-between border-b border-border bg-background px-6 shrink-0 sticky top-0 z-40">
            <span className="text-sm font-semibold text-foreground truncate">{activeMenuItem?.label ?? bizName ?? "Cram"}</span>
            {/* The Next-best-action island lived here. Retired: the Goals section on the
                dashboard is its replacement (spec Feature A), and its two app-wide overlays
                moved to <CrewOverlays /> below. Upcoming scheduled items stayed reachable
                through SchedulerPanel on the right. */}
            <div className="flex items-center gap-1">
              <button
                title="Connectors"
                onClick={() => setLocation("/social-media")}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <Plug className="h-5 w-5" />
              </button>
              <SchedulerPanel />
              <NotificationBell />
            </div>
          </div>
        )}
        {isMobile && (
          <div className="flex border-b border-border h-14 items-center justify-between bg-background px-4 sticky top-0 z-40">
            <div className="flex items-center gap-3">
              <SidebarTrigger className="h-9 w-9 rounded-lg" />
              <span className="font-semibold text-foreground text-sm">
                {activeMenuItem?.label ?? bizName ?? "Cram"}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                title="Connectors"
                onClick={() => setLocation("/social-media")}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <Plug className="h-5 w-5" />
              </button>
              <SchedulerPanel />
              <NotificationBell />
            </div>
          </div>
        )}
        <TrialBanner />
        <main
          className={
            fullHeight
              ? "flex-1 min-h-0 flex flex-col bg-background overflow-hidden"
              : "flex-1 p-4 bg-background min-h-screen"
          }
        >
          {children}
        </main>
        {/* App-wide overlays formerly hosted by the Next-best-action island. */}
        <CrewOverlays />
      </SidebarInset>
    </>
  );
}
