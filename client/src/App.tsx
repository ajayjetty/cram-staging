import { Toaster } from "@/components/ui/sonner";
import { oldDealsLink } from "@shared/newDocument";
import { TooltipProvider } from "@/components/ui/tooltip";
import DealsPage from "@/pages/Deals";
import DealDetailPage from "@/pages/DealDetail";
import NotFound from "@/pages/NotFound";
import { Redirect, Route, Switch, useLocation } from "wouter";
import { useEffect } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";

// Auth pages
import SignIn from "./pages/SignIn";
import AccessByInvitation from "./pages/AccessByInvitation";
import { ProtectedRoute } from "./components/ProtectedRoute";
import Shell from "./shell/Shell";

// Public pages
import Home from "./pages/Home";
import AuditTool from "./pages/AuditTool";

// Authenticated dashboard pages
import Dashboard from "./pages/Dashboard";
import Cockpit from "./pages/Cockpit";
import Opportunities from "./pages/Opportunities";
import OnboardingPage from "./pages/Onboarding";
import InviteLanding from "./pages/InviteLanding";
import Join from "./pages/Join";
import ReviewAssist from "./pages/ReviewAssist";
import ReviewWall from "./pages/ReviewWall";
import EmbedReviews from "./pages/EmbedReviews";
import InspectionReport from "./pages/InspectionReport";
import OffersPage from "./pages/Offers";
import TeamPage from "./pages/Team";
import ActivityLogPage from "./pages/ActivityLog";
import SupportPage from "./pages/Support";
import LoyaltyPage from "./pages/Loyalty";
import GaragePage from "./pages/Garage";
import ReputationPage from "./pages/Reputation";
import MarketerPage from "./pages/Marketer";
import ReceptionistPage from "./pages/Receptionist";
import GeoSeoPage from "./pages/GeoSeo";
import WebAssistantPage from "./pages/WebAssistant";
import SettingsPage from "./pages/Settings";

// Admin pages
import AdminPortal from "./pages/AdminPortal";
import SupportOpsPage from "./pages/SupportOps";
import ReviewRequests from "./pages/ReviewRequests";
import SuperAdmin from "./pages/SuperAdmin";
import Staff from "./pages/Staff";
import AgentInbox from "./pages/AgentInbox";
import TaskQueue from "./pages/TaskQueue";
import SocialMediaQueue from "./pages/SocialMediaQueue";
import SocialCalendar from "./pages/SocialCalendar";
import RetentionPage from "./pages/Retention";
import MicrositesPage from "./pages/Microsites";
import PaidAdsPage from "./pages/PaidAds";
import CoMarketingPage from "./pages/CoMarketing";
import DesignStudioPage from "./pages/DesignStudio";
import LibraryPage from "./pages/Library";
import AppointmentsPage from "./pages/Appointments";
import SupportChat from "./components/SupportChat";

function Router() {
  return (
    <Switch>
      {/* Auth */}
      <Route path="/signin" component={SignIn} />
      <Route path="/signup" component={AccessByInvitation} />
      {/* A sign-up link the account's owner made for one person (New feature 83). */}
      <Route path="/join/:code">{(params) => <Join code={params.code} />}</Route>

      {/* Public */}
      <Route path="/" component={Home} />
      <Route path="/invite/:token">{(params) => <InviteLanding token={params.token} />}</Route>
      <Route path="/review/:businessId">{(params) => <ReviewAssist businessId={params.businessId} />}</Route>
      <Route path="/reviews/:businessId">{(params) => <ReviewWall businessId={params.businessId} />}</Route>
      <Route path="/embed/reviews/:businessId">{(params) => <EmbedReviews businessId={params.businessId} />}</Route>
      <Route path="/inspection/:token">{(params) => <InspectionReport token={params.token} />}</Route>
      <Route path="/audit" component={AuditTool} />

      {/* Authenticated dashboard, all routes protected */}
      <Route path="/onboarding">{() => <ProtectedRoute component={OnboardingPage} />}</Route>
      {/*
        THE SHELL IS WHERE PEOPLE LAND.

        It sat at /app with nothing linking to it, which meant it did not exist for
        anybody who did not type the URL. The old screens are not deleted: they are at
        /cockpit and /assistant-old, so anything can still be compared or fallen back to.
      */}
      <Route path="/dashboard">{() => <Redirect to="/app" />}</Route>
      <Route path="/cockpit">{() => <ProtectedRoute component={Cockpit} />}</Route>
      <Route path="/opportunities">{() => <ProtectedRoute component={Opportunities} />}</Route>
      <Route path="/assistant">{() => <Redirect to="/app" />}</Route>
      <Route path="/assistant-old">{() => <ProtectedRoute component={Dashboard} />}</Route>
      {/*
        THE NEW SHELL. Chat is not a page in the app; chat IS the app.

        A separate route on purpose. `/assistant` is 2,677 lines carrying every card,
        approval and clarify path in the product, and rebuilding the screen around it
        while it is the only way in is how a week disappears. This runs beside it until
        it is better, and then `/assistant` redirects here.
      */}
      <Route path="/app">{() => <ProtectedRoute component={Shell} />}</Route>
      {/*
        `*`, NOT `:rest*`. wouter 3 parses paths with regexparam, where a NAMED parameter
        matches a single segment even with a trailing star: `/app/:rest*` matches
        `/app/library` and `/app/settings` but NOT `/app/library/document`. So every
        Library type tab, the whole switcher, fell through to the 404 route.
        Verified against the installed regexparam 3.0.0 rather than guessed:
          /app/:rest*  /app/library/document   NO MATCH
          /app/*       /app/library/document   MATCH
      */}
      <Route path="/app/*">{() => <ProtectedRoute component={Shell} />}</Route>
      <Route path="/reputation">{() => <ProtectedRoute component={ReputationPage} />}</Route>
      <Route path="/marketer">{() => <ProtectedRoute component={MarketerPage} />}</Route>
      <Route path="/receptionist">{() => <ProtectedRoute component={ReceptionistPage} />}</Route>
      <Route path="/geo-seo">{() => <ProtectedRoute component={GeoSeoPage} />}</Route>
      <Route path="/web-assistant">{() => <ProtectedRoute component={WebAssistantPage} />}</Route>
      {/*
        /settings IS THE OLD PAGE AND IT KEPT CATCHING PEOPLE.
        The shell's Settings moved to /app/settings, but this route stayed alive, so a
        bookmark, a typed URL, the old dashboard's own sidebar, or anything ever linked
        still landed on the second sidebar, the red trial banner and the blue button.
        Reported three times as "settings is still the old design" while the new one was
        deployed and working the whole time.
        A redirect, not a deletion: the old page is one line away at /settings-old if
        something in it turns out not to have been carried across.
      */}
      <Route path="/settings">{() => <Redirect to="/app/settings" />}</Route>
      <Route path="/settings-old">{() => <ProtectedRoute component={SettingsPage} />}</Route>
      {/* The crew's old document links pointed here; documents now live inside Deals. */}
      <Route path="/deliverables">{() => <Redirect to="/app/library" />}</Route>
      {/*
        /deals/:id IS THE OLD PAGE AND EVERY CARD STILL POINTED AT IT.
        "View deal" on a card in the new shell opened the old layout: old sidebar, trial
        banner, the lot. The deal now opens where the owner already is: the Deals place,
        with that deal in the panel. The old pages are one line away at /deals-old.
      */}
      {/* A document link written before 10-01 ("/deals?view=documents&focus=7") opens the Library's shelf, not the Deals list. */}
      <Route path="/deals">{() => <Redirect to={oldDealsLink(window.location.search)} />}</Route>
      <Route path="/deals/:id">{(params) => <Redirect to={`/app/deals?deal=${params.id}`} />}</Route>
      <Route path="/deals-old">{() => <ProtectedRoute component={DealsPage} />}</Route>
      <Route path="/deals-old/:id">
        {(params) => <ProtectedRoute component={() => <DealDetailPage id={Number(params.id)} />} />}
      </Route>
      <Route path="/team">{() => <ProtectedRoute component={TeamPage} />}</Route>
      <Route path="/activity">{() => <ProtectedRoute component={ActivityLogPage} />}</Route>
      <Route path="/support">{() => <ProtectedRoute component={SupportPage} />}</Route>

      {/* Contacts & Retention (Module 1) */}
      <Route path="/contacts">{() => <ProtectedRoute component={RetentionPage} />}</Route>

      {/* Microsites (Module 2) */}
      <Route path="/microsites">{() => <ProtectedRoute component={MicrositesPage} />}</Route>

      {/* Paid Ads Strategy (Module 3) */}
      <Route path="/paid-ads">{() => <ProtectedRoute component={PaidAdsPage} />}</Route>

      {/* Co-Marketing (Module 4) */}
      <Route path="/co-marketing">{() => <ProtectedRoute component={CoMarketingPage} />}</Route>
      <Route path="/offers">{() => <ProtectedRoute component={OffersPage} />}</Route>
      <Route path="/loyalty">{() => <ProtectedRoute component={LoyaltyPage} />}</Route>
      <Route path="/garage">{() => <ProtectedRoute component={GaragePage} />}</Route>

      {/* Design Studio */}
      <Route path="/design">{() => <ProtectedRoute component={DesignStudioPage} />}</Route>
      {/*
        The old Content Library is gone as a destination. Knowledge now does everything it
        did, take a file, caption it, remove it, so there is nothing left behind the old
        route except a second design of the same screen.
        Redirected in two steps on purpose: first when Knowledge could take a file, then
        when it could caption and remove one. Sending people here before that would have
        REMOVED those two abilities rather than moving them, which is the failure mode of
        every "we redesigned it" migration.
      */}
      <Route path="/library">{() => <Redirect to="/app/knowledge" />}</Route>
      <Route path="/library-old">{() => <Redirect to="/app/knowledge" />}</Route>
      {/* ⚠️ An old link, kept alive on purpose.
          Feed cards are persisted, so a bad path written once 404s for ever, and a receipt
          from last week is exactly the thing an owner clicks when they want to find what
          the crew made. This one shipped briefly as "/design-studio" (the sidebar label,
          not the route). The query string rides along so ?focus=<id> still lands on the
          right design. */}
      <Route path="/design-studio">
        {() => <Redirect to={`/design${typeof window !== "undefined" ? window.location.search : ""}`} />}
      </Route>

      {/* Appointments */}
      <Route path="/appointments">{() => <ProtectedRoute component={AppointmentsPage} />}</Route>

      {/* Review Requests */}
      <Route path="/review-requests">{() => <ProtectedRoute component={ReviewRequests} />}</Route>

      {/* Admin / HITL, admin role required */}
      <Route path="/admin">{() => <ProtectedRoute component={AdminPortal} adminOnly />}</Route>
      {/* Deliberately a plain Route: the page itself shows "Nothing here." to
          non-admins instead of bouncing them through /signin, it is unlisted. */}
      <Route path="/support-ops" component={SupportOpsPage} />
      <Route path="/agent-inbox">{() => <ProtectedRoute component={AgentInbox} adminOnly />}</Route>

      {/* Task Queue & Social Media */}
      <Route path="/task-queue">{() => <ProtectedRoute component={TaskQueue} />}</Route>
      <Route path="/social-media">{() => <ProtectedRoute component={SocialMediaQueue} />}</Route>
      <Route path="/social-calendar">{() => <ProtectedRoute component={SocialCalendar} />}</Route>

      {/* Super Admin, isSuperAdmin only */}
      <Route path="/super-admin" component={SuperAdmin} />
      {/* Staff: superadmins and account managers (New feature 33) */}
      <Route path="/staff">{() => <ProtectedRoute component={Staff} />}</Route>

      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

// The support chat (about Cram itself) belongs on the PUBLIC
// marketing pages, not inside the authenticated app, a paying owner shouldn't see
// a "learn about Cram, $99/mo" sales bubble on their dashboard. Show it only on
// the public/marketing + auth routes; hide it everywhere behind login.
const SUPPORT_CHAT_PATHS = new Set(["/", "/audit", "/pricing", "/signin", "/signup"]);
function MarketingSupportChat() {
  const [location] = useLocation();
  const show = SUPPORT_CHAT_PATHS.has(location) || location.startsWith("/resources");
  return show ? <SupportChat /> : null;
}

function App() {
  // Capture a co-marketing invite token from the signup link (?invite=token) so we
  // can link the partnership once this new business finishes onboarding.
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("invite");
    if (t) localStorage.setItem("oj_invite", t);
  }, []);
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster />
          <Router />
          <MarketingSupportChat />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
