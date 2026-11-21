import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { toast } from "sonner";
import DashboardLayout from "@/components/DashboardLayout";
import { Globe, Loader2, TrendingUp, Bot, AlertTriangle, CheckCircle2, Lightbulb } from "lucide-react";
import { Streamdown } from "streamdown";

function VisibilityBadge({ label, value }: { label: string; value: string }) {
  const colors: Record<string, string> = {
    "Not Found": "text-destructive border-destructive/30",
    "Rarely Mentioned": "text-orange-400 border-orange-500/30",
    "Sometimes Mentioned": "text-yellow-400 border-yellow-500/30",
    "Frequently Cited": "text-green-400 border-green-500/30",
  };
  return (
    <div className="bg-card border border-border rounded-xl p-4 text-center">
      <p className="text-xs text-muted-foreground mb-2">{label}</p>
      <Badge variant="outline" className={`text-xs ${colors[value] ?? "text-muted-foreground"}`}>{value ?? "Not analyzed"}</Badge>
    </div>
  );
}

export default function GeoSeoPage() {
  const { isAuthenticated, loading } = useAuth();
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();

  const business = trpc.business.getMine.useQuery(undefined, { enabled: isAuthenticated });
  // refetchOnMount "always": GEO can be run from the command bar (which doesn't
  // touch this page's cache), so re-pull on every mount, otherwise the score
  // card and the report panel can disagree (one fresh, one stale from a prior run).
  const geoScore = trpc.geo.getScore.useQuery(undefined, { enabled: !!business.data, refetchOnMount: "always" });
  const reports = trpc.geo.getReports.useQuery(undefined, { enabled: !!business.data, refetchOnMount: "always" });

  const runAnalysis = trpc.geo.runAnalysis.useMutation({
    onSuccess: () => {
      utils.geo.getScore.invalidate();
      utils.geo.getReports.invalidate();
      utils.dashboard.getFeed.invalidate();
      toast.success("GEO analysis complete!");
    },
    onError: (e) => toast.error(e.message),
  });

  if (loading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  if (!isAuthenticated) return <div className="min-h-screen flex items-center justify-center"><Button asChild><a href="/signin?return=%2Fgeo-seo">Sign In</a></Button></div>;
  if (!business.isLoading && !business.data) { navigate("/onboarding"); return null; }

  const latestReport = reports.data?.[0];

  return (
    <DashboardLayout>
      <header className="border-b border-border px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="font-display text-xl font-bold flex items-center gap-2"><Globe className="w-5 h-5 text-green-400" /> GEO/SEO Specialist</h1>
          <p className="text-sm text-muted-foreground">Track how your business appears on ChatGPT, Perplexity, and Google AI</p>
        </div>
        <Button onClick={() => runAnalysis.mutate()} disabled={runAnalysis.isPending}>
          {runAnalysis.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Analyzing...</> : <><TrendingUp className="w-4 h-4 mr-2" />Run GEO Analysis</>}
        </Button>
      </header>

      <div className="p-6 space-y-6">
        {/* Score card */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-1 bg-card border border-border rounded-xl p-6 flex flex-col items-center justify-center">
            <p className="text-xs text-muted-foreground mb-3">GEO Visibility Score</p>
            <div className="text-5xl font-display font-bold text-primary mb-2">
              {geoScore.data?.geoScore ?? latestReport?.geoScore ?? "-"}
            </div>
            <p className="text-xs text-muted-foreground">out of 100</p>
            {(geoScore.data?.geoScore ?? 0) > 0 && (
              <Progress value={geoScore.data?.geoScore ?? 0} className="mt-3 w-full" />
            )}
          </div>
          <VisibilityBadge label="ChatGPT" value={latestReport?.chatgptVisibility ?? "Not analyzed"} />
          <VisibilityBadge label="Perplexity" value={latestReport?.perplexityVisibility ?? "Not analyzed"} />
          <VisibilityBadge label="Google AI" value={latestReport?.googleAiVisibility ?? "Not analyzed"} />
        </div>

        {/* Improvement Task Cards */}
        {latestReport && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Top Issues */}
            <div className="bg-card border border-border rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <AlertTriangle className="w-4 h-4 text-orange-400" />
                <h3 className="font-semibold text-sm">Top Issues to Fix</h3>
              </div>
              <div className="space-y-2">
                {(latestReport as any).topIssues?.length > 0
                  ? (latestReport as any).topIssues.map((issue: string, i: number) => (
                      <div key={i} className="flex items-start gap-2.5 bg-orange-500/5 border border-orange-500/20 rounded-lg p-3">
                        <span className="w-5 h-5 rounded-full bg-orange-500/20 text-orange-400 text-xs flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>
                        <p className="text-sm text-muted-foreground">{issue}</p>
                      </div>
                    ))
                  : <p className="text-sm text-muted-foreground">Run an analysis to see your top issues.</p>
                }
              </div>
            </div>
            {/* Quick Wins */}
            <div className="bg-card border border-border rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <Lightbulb className="w-4 h-4 text-green-400" />
                <h3 className="font-semibold text-sm">Quick Wins This Week</h3>
              </div>
              <div className="space-y-2">
                {(latestReport as any).quickWins?.length > 0
                  ? (latestReport as any).quickWins.map((win: string, i: number) => (
                      <div key={i} className="flex items-start gap-2.5 bg-green-500/5 border border-green-500/20 rounded-lg p-3">
                        <CheckCircle2 className="w-4 h-4 text-green-400 shrink-0 mt-0.5" />
                        <p className="text-sm text-muted-foreground">{win}</p>
                      </div>
                    ))
                  : <p className="text-sm text-muted-foreground">Run an analysis to see your quick wins.</p>
                }
              </div>
            </div>
          </div>
        )}

        {/* Report */}
        {!latestReport ? (
          <div className="text-center py-12">
            <Bot className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
            <h3 className="font-semibold mb-2">No analysis yet</h3>
            <p className="text-muted-foreground text-sm mb-4">Run a GEO analysis to see how your business appears on AI search engines.</p>
            <Button onClick={() => runAnalysis.mutate()} disabled={runAnalysis.isPending}>
              {runAnalysis.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <TrendingUp className="w-4 h-4 mr-2" />}
              Run First Analysis
            </Button>
          </div>
        ) : (
          <div className="bg-card border border-border rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold">Latest GEO Report</h3>
              <span className="text-xs text-muted-foreground">{new Date(latestReport.createdAt).toLocaleDateString()}</span>
            </div>
            <div className="prose prose-invert prose-sm max-w-none">
              {/* key by report id so Streamdown remounts on a new run, without it
                  the streaming renderer caches the previous report's text and the
                  panel lags behind the score card + engine badges. */}
              <Streamdown key={(latestReport as any).id ?? latestReport.createdAt}>{latestReport.reportContent}</Streamdown>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
