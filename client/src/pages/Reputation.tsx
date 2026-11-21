import { useEffect, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import DashboardLayout from "@/components/DashboardLayout";
import { useFocusParam } from "@/hooks/useFocusParam";
import ReviewWallShare from "@/components/ReviewWallShare";
import { NO_STARS, replyStateSaid } from "@shared/reviewWords";
import {
  Star, Loader2, CheckCircle2, XCircle, Zap, RefreshCw, Link2,
  BarChart3, Search, TrendingUp, TrendingDown, Minus, Pencil,
} from "lucide-react";

/** A review's stars; a review given none says so in words (never drawn as some number of stars). */
function StarRating({ rating, size = "sm" }: { rating: number | null; size?: "sm" | "lg" }) {
  const cls = size === "lg" ? "w-5 h-5" : "w-3.5 h-3.5";
  if (rating == null) return <span className="text-xs text-muted-foreground">{NO_STARS}</span>;
  return (
    <div className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((s) => (
        <Star key={s} className={`${cls} ${s <= rating ? "text-yellow-400 fill-yellow-400" : "text-muted-foreground/30"}`} />
      ))}
    </div>
  );
}

const PLATFORM_COLORS: Record<string, string> = {
  google: "bg-blue-500/15 text-blue-400 border-blue-500/30",
  yelp: "bg-red-500/15 text-red-400 border-red-500/30",
  facebook: "bg-indigo-500/15 text-indigo-400 border-indigo-500/30",
  tripadvisor: "bg-green-500/15 text-green-400 border-green-500/30",
  healthgrades: "bg-purple-500/15 text-purple-400 border-purple-500/30",
  bbb: "bg-orange-500/15 text-orange-400 border-orange-500/30",
};

export default function ReputationPage() {
  const { isAuthenticated, loading } = useAuth();
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const [aggregatePlatforms, setAggregatePlatforms] = useState<string[]>(["yelp", "facebook"]);
  const [activeTab, setActiveTab] = useState<"reviews" | "report" | "aggregator">("reviews");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState("");

  const business = trpc.business.getMine.useQuery(undefined, { enabled: isAuthenticated });
  // staleTime: don't refetch-on-mount over a prefetched (deep-link) result, that
  // second fetch re-rendered the list and bounced the scroll to the top.
  const reviews = trpc.reputation.getReviews.useQuery(undefined, { enabled: !!business.data, staleTime: 30_000 });
  const responses = trpc.reputation.getResponses.useQuery(undefined, { enabled: !!business.data, staleTime: 30_000 });
  useFocusParam(!reviews.isLoading); // scroll to & flash a review deep-linked from the feed
  const gmbStatus = trpc.reputation.getGmbStatus.useQuery(undefined, { enabled: !!business.data });
  const reputationReport = trpc.reputation.getReputationReport.useQuery(undefined, { enabled: !!business.data });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gmb = params.get("gmb");
    if (gmb === "connected") {
      toast.success("Google Business Profile connected successfully!");
      utils.reputation.getGmbStatus.invalidate();
      navigate("/reputation", { replace: true });
    } else if (gmb === "error") {
      toast.error("Failed to connect Google Business Profile. Please try again.");
      navigate("/reputation", { replace: true });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const seedReviews = trpc.reputation.seedMockReviews.useMutation({
    onSuccess: (d) => {
      utils.reputation.getReviews.invalidate();
      utils.reputation.getReputationReport.invalidate();
      toast.success(`Loaded ${d.count} sample reviews`);
    },
    onError: (e) => toast.error(e.message),
  });

  const syncGmbReviews = trpc.reputation.syncGmbReviews.useMutation({
    onSuccess: (d) => {
      utils.reputation.getReviews.invalidate();
      utils.reputation.getReputationReport.invalidate();
      utils.dashboard.getFeed.invalidate();
      if (d.synced > 0) toast.success(`Synced ${d.synced} new review${d.synced > 1 ? "s" : ""} from Google!`);
      else toast.info("No new reviews found, you're up to date.");
    },
    onError: (e) => toast.error(e.message),
  });

  const aggregateReviews = trpc.reputation.aggregateReviews.useMutation({
    onSuccess: (d) => {
      utils.reputation.getReviews.invalidate();
      utils.reputation.getReputationReport.invalidate();
      utils.dashboard.getFeed.invalidate();
      toast.success(`Pulled ${d.inserted} new reviews from ${d.platforms.join(", ")}`);
    },
    onError: (e) => toast.error(e.message),
  });

  const generateResponse = trpc.reputation.generateResponse.useMutation({
    onSuccess: () => {
      utils.reputation.getResponses.invalidate();
      utils.dashboard.getFeed.invalidate();
      toast.success("AI drafted a response, review it below");
    },
    onError: (e) => toast.error(e.message),
  });

  // The one approval path (server/reviewReplies.ts, as the Sent shelf and the phone use it): posted only
  // when Google says yes, and the note says which happened.
  const approveResponse = trpc.sent.approve.useMutation({
    onSuccess: (r) => { utils.reputation.getResponses.invalidate(); toast.success(r.note); },
    onError: (e) => toast.error(e.message),
  });

  const rejectResponse = trpc.sent.skip.useMutation({
    onSuccess: () => { utils.reputation.getResponses.invalidate(); toast.success("Reply skipped"); },
    onError: (e) => toast.error(e.message),
  });

  const editResponse = trpc.reputation.editResponse.useMutation({
    onSuccess: () => { utils.reputation.getResponses.invalidate(); setEditingId(null); toast.success("Draft updated"); },
    onError: (e) => toast.error(e.message),
  });

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <Loader2 className="w-8 h-8 animate-spin text-primary" />
    </div>
  );
  if (!isAuthenticated) return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <Button asChild><a href="/signin?return=/reputation">Sign In</a></Button>
    </div>
  );
  if (!business.isLoading && !business.data) { navigate("/onboarding"); return null; }

  const biz = business.data;
  const responsesByReviewId = Object.fromEntries((responses.data ?? []).map((r) => [r.reviewId, r]));
  const gmb = gmbStatus.data;
  const report = reputationReport.data;

  const PLATFORMS = ["yelp", "facebook", "tripadvisor", "healthgrades", "bbb"] as const;

  return (
    <DashboardLayout>
      <div className="p-6 max-w-5xl mx-auto space-y-6">
        {/* Header, wraps. The title plus the action buttons ("Load Sample Reviews" alone
            is 172px and `whitespace-nowrap`) don't fit 375px on one line, and without
            wrapping they pushed the whole page sideways. */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Star className="w-6 h-6 text-yellow-400 fill-yellow-400/20" />
              Reputation Manager
            </h1>
            <p className="text-muted-foreground text-sm mt-1">Monitor reviews across all platforms and respond with AI</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => seedReviews.mutate()} disabled={seedReviews.isPending}>
            {seedReviews.isPending ? <Loader2 className="w-3 h-3 mr-1.5 animate-spin" /> : null}
            Load Sample Reviews
          </Button>
        </div>

        {business.data?.id && <ReviewWallShare businessId={business.data.id} />}

        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
          {/* `max-w-full overflow-x-auto` or this strip pushes the PAGE sideways: the six
              triggers come to 391px, and at 375px the last one ("Aggregator") sat 52px
              off-screen with the whole document scrolling 56px. Same pattern as
              CoMarketing.tsx:540. */}
          <TabsList className="bg-card border border-border max-w-full overflow-x-auto">
            <TabsTrigger value="reviews" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
              Reviews ({(reviews.data ?? []).length})
            </TabsTrigger>
            <TabsTrigger value="report" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
              <BarChart3 className="w-3.5 h-3.5 mr-1.5" />
              Reputation Report
            </TabsTrigger>
            <TabsTrigger value="aggregator" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
              <Search className="w-3.5 h-3.5 mr-1.5" />
              Aggregator
            </TabsTrigger>
          </TabsList>

          {/* ── Reviews Tab ── */}
          <TabsContent value="reviews" className="space-y-4 mt-4">
            {/* Review list */}
            {reviews.isLoading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            ) : (reviews.data ?? []).length === 0 ? (
              <div className="text-center py-20">
                <Star className="w-12 h-12 text-muted-foreground/20 mx-auto mb-4" />
                <h3 className="font-semibold text-foreground mb-2">No reviews yet</h3>
                <p className="text-muted-foreground text-sm mb-4">
                  {gmb?.connected
                    ? "Click \"Sync Reviews Now\" to pull your latest Google reviews."
                    : "Connect your Google Business Profile, use the Aggregator to pull from other platforms, or load sample reviews."}
                </p>
                <Button onClick={() => seedReviews.mutate()} disabled={seedReviews.isPending}>Load Sample Reviews</Button>
              </div>
            ) : (
              (reviews.data ?? []).map((review) => {
                const response = responsesByReviewId[review.id];
                return (
                  <div key={review.id} data-focus-id={String(review.id)} className="bg-card border border-border rounded-xl p-5 space-y-4 glow-card transition-shadow">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1">
                        <div className="flex items-center gap-3 mb-2 flex-wrap">
                          <span className="font-semibold text-sm text-foreground">{review.reviewerName ?? "Anonymous"}</span>
                          <StarRating rating={review.rating} />
                          <span className="text-xs text-muted-foreground">{review.reviewedAt ? new Date(review.reviewedAt).toLocaleDateString() : ""}</span>
                          <Badge variant="outline" className={`text-xs capitalize ${PLATFORM_COLORS[review.platform ?? "google"] ?? ""}`}>
                            {review.platform ?? "google"}
                          </Badge>
                          {review.isSample && (
                            <Badge variant="outline" className="text-xs border-amber-500/40 text-amber-500 bg-amber-500/10">
                              Sample (AI demo)
                            </Badge>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground leading-relaxed">{review.reviewText}</p>
                      </div>
                      {/* A sample is never replied to: no customer wrote it (G3.9). */}
                      {!response && !review.isSample && (
                        <Button size="sm" variant="outline" onClick={() => generateResponse.mutate({ reviewId: review.id })} disabled={generateResponse.isPending} className="shrink-0">
                          {generateResponse.isPending ? <Loader2 className="w-3 h-3 mr-1.5 animate-spin" /> : <Zap className="w-3 h-3 mr-1.5" />}
                          Draft Response
                        </Button>
                      )}
                    </div>
                    {response && (
                      <div className="border-t border-border pt-4 space-y-3">
                        <div className="flex items-center gap-2 mb-2">
                          <Badge className="text-xs bg-primary/20 text-primary border-primary/30">AI Draft</Badge>
                          {/* What the reply is, in words (rule 9), never its stored state word. */}
                          <Badge variant="outline" className={`text-xs ${
                            response.status === "posted" && response.approvedAt
                              ? "text-green-400 border-green-500/30"
                              : response.status === "rejected"
                              ? "text-destructive border-destructive/30"
                              : "text-yellow-400 border-yellow-500/30"
                          }`}>
                            {replyStateSaid(response)}
                          </Badge>
                        </div>
                        {editingId === response.id ? (
                          <textarea
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            rows={4}
                            className="w-full text-sm leading-relaxed rounded-lg border border-border bg-background p-3 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        ) : (
                          <p className="text-sm leading-relaxed bg-secondary/40 rounded-lg p-3 text-foreground">{response.draftContent}</p>
                        )}
                        {response.status === "draft" && (
                          editingId === response.id ? (
                            <div className="flex gap-2">
                              <Button size="sm" className="flex-1" onClick={() => editResponse.mutate({ responseId: response.id, draftContent: editText })} disabled={editResponse.isPending || !editText.trim()}>
                                <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" /> Save
                              </Button>
                              <Button size="sm" variant="outline" className="flex-1" onClick={() => setEditingId(null)} disabled={editResponse.isPending}>
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <div className="flex gap-2 min-w-0">
                              {/* `min-w-0` so the three equal columns may actually shrink -
                                  a Button is `whitespace-nowrap`, so without it "Approve &
                                  Post" holds the row open past 375px and scrolls the page. */}
                              <Button size="sm" className="flex-1 min-w-0" onClick={() => approveResponse.mutate({ id: `reply-${response.id}` })} disabled={approveResponse.isPending}>
                                <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" /> Approve & Post
                              </Button>
                              <Button size="sm" variant="outline" className="flex-1 min-w-0" onClick={() => { setEditingId(response.id); setEditText(response.draftContent); }}>
                                <Pencil className="w-3.5 h-3.5 mr-1.5" /> Edit
                              </Button>
                              <Button size="sm" variant="outline" className="flex-1 min-w-0" onClick={() => rejectResponse.mutate({ id: `reply-${response.id}` })} disabled={rejectResponse.isPending}>
                                <XCircle className="w-3.5 h-3.5 mr-1.5" /> Skip
                              </Button>
                            </div>
                          )
                        )}
                        {/* Approved is not posted: the one approval path posts only where the Google listing
                            is connected and Google says yes, and its note says which happened. A reply marked
                            posted before 10-17 was never posted (the old path set it without posting), so the
                            words stay the careful ones. */}
                        {response.status === "posted" && response.approvedAt ? (
                          <div className="flex items-center gap-2 text-sm text-green-400">
                            <CheckCircle2 className="w-4 h-4" /> On Google, as Google confirmed
                          </div>
                        ) : (response.status === "posted" || response.status === "approved") && (
                          <div className="flex items-center gap-2 text-sm text-green-400">
                            <CheckCircle2 className="w-4 h-4" /> Approved, paste it on Google (I can't post there for you yet)
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </TabsContent>

          {/* ── Reputation Report Tab ── */}
          <TabsContent value="report" className="mt-4">
            {!report ? (
              <Card>
                <CardContent className="py-16 text-center text-muted-foreground">
                  <BarChart3 className="w-10 h-10 mx-auto mb-3 opacity-20" />
                  <p>No review data yet</p>
                  <p className="text-xs mt-1">Sync your reviews from Google to see your reputation report. Sample reviews are not counted.</p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-4">
                {/* Summary cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <Card className="bg-card border-border">
                    <CardContent className="pt-4 pb-4 text-center">
                      <div className="text-3xl font-bold text-yellow-400">{report.avgRating ?? "-"}</div>
                      <div className="flex justify-center mt-1"><StarRating rating={report.avgRating == null ? null : Math.round(report.avgRating)} size="lg" /></div>
                      <div className="text-xs text-muted-foreground mt-1">Average Rating</div>
                      {report.noStars > 0 && <div className="text-xs text-muted-foreground mt-1">{report.noStars} with {NO_STARS}, not averaged</div>}
                    </CardContent>
                  </Card>
                  <Card className="bg-card border-border">
                    <CardContent className="pt-4 pb-4 text-center">
                      <div className="text-3xl font-bold text-foreground">{report.total}</div>
                      <div className="text-xs text-muted-foreground mt-2">Total Reviews</div>
                    </CardContent>
                  </Card>
                  <Card className="bg-card border-border">
                    <CardContent className="pt-4 pb-4 text-center">
                      <div className="text-3xl font-bold text-foreground">{report.byPlatform.length}</div>
                      <div className="text-xs text-muted-foreground mt-2">Platforms</div>
                    </CardContent>
                  </Card>
                  <Card className="bg-card border-border">
                    <CardContent className="pt-4 pb-4 text-center">
                      {report.recentAvg !== null && report.prevAvg !== null ? (
                        <>
                          <div className={`text-3xl font-bold flex items-center justify-center gap-1 ${report.recentAvg >= report.prevAvg ? "text-green-400" : "text-red-400"}`}>
                            {report.recentAvg >= report.prevAvg ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />}
                            {report.recentAvg.toFixed(1)}
                          </div>
                          <div className="text-xs text-muted-foreground mt-1">30-day avg (was {report.prevAvg.toFixed(1)})</div>
                        </>
                      ) : (
                        <>
                          <div className="text-3xl font-bold flex items-center justify-center gap-1 text-muted-foreground">
                            <Minus className="w-5 h-5" />, </div>
                          <div className="text-xs text-muted-foreground mt-1">Trend (need 60d data)</div>
                        </>
                      )}
                    </CardContent>
                  </Card>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  {/* Star breakdown */}
                  <Card className="bg-card border-border">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm text-foreground">Star Breakdown</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {report.starBreakdown.map(({ star, count, pct }) => (
                        <div key={star} className="flex items-center gap-2">
                          <div className="flex items-center gap-1 w-16 shrink-0">
                            <span className="text-sm font-medium text-foreground">{star}</span>
                            <Star className="w-3.5 h-3.5 text-yellow-400 fill-yellow-400" />
                          </div>
                          <Progress value={pct} className="flex-1 h-2" />
                          <span className="text-xs text-muted-foreground w-12 text-right">{count} ({pct}%)</span>
                        </div>
                      ))}
                    </CardContent>
                  </Card>

                  {/* By platform */}
                  <Card className="bg-card border-border">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm text-foreground">By Platform</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {report.byPlatform.map(({ platform, count, avg }) => (
                        <div key={platform} className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className={`text-xs capitalize ${PLATFORM_COLORS[platform] ?? ""}`}>{platform}</Badge>
                            <span className="text-xs text-muted-foreground">{count} reviews</span>
                          </div>
                          {avg == null ? (
                            <span className="text-xs text-muted-foreground">{NO_STARS}</span>
                          ) : (
                            <div className="flex items-center gap-1">
                              <span className="text-sm font-semibold text-foreground">{avg}</span>
                              <Star className="w-3.5 h-3.5 text-yellow-400 fill-yellow-400" />
                            </div>
                          )}
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </div>
              </div>
            )}
          </TabsContent>

          {/* ── Aggregator Tab ── */}
          <TabsContent value="aggregator" className="mt-4">
            <Card className="bg-card border-border">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2 text-foreground">
                  <Search className="w-4 h-4" />
                  Multi-Platform Review Aggregator
                </CardTitle>
                <p className="text-sm text-muted-foreground">Pull reviews from Yelp, Facebook, TripAdvisor, and other platforms into your unified dashboard.</p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="text-sm font-medium mb-2 text-foreground">Select platforms to aggregate:</p>
                  <div className="flex flex-wrap gap-2">
                    {PLATFORMS.map(p => (
                      <button
                        key={p}
                        onClick={() => setAggregatePlatforms(prev =>
                          prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p] // parse-only: a list of platform enums
                        )}
                        className={`px-3 py-1.5 rounded-full border text-sm capitalize transition-colors ${
                          aggregatePlatforms.includes(p) // parse-only: a list of platform enums
                            ? `${PLATFORM_COLORS[p] ?? "bg-primary/10 text-primary border-primary/30"} font-medium`
                            : "border-border text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-amber-500/10 rounded-lg p-4 text-sm text-muted-foreground border border-amber-500/30">
                  <p className="font-medium text-amber-500 mb-1">Demo feature, generates AI sample reviews</p>
                  <p>This generates realistic <strong className="text-foreground">AI sample reviews</strong> for <strong className="text-foreground">{biz?.name}</strong> so you can preview the reputation workflow. They are clearly labelled "Sample" and are <strong className="text-foreground">not real reviews</strong>. To import real reviews, connect your Google Business Profile.</p>
                </div>

                <Button
                  onClick={() => aggregateReviews.mutate({ platforms: aggregatePlatforms as any })}
                  disabled={aggregateReviews.isPending || aggregatePlatforms.length === 0}
                  className="w-full"
                >
                  {aggregateReviews.isPending ? (
                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Generating samples...</>
                  ) : (
                    <><Search className="w-4 h-4 mr-2" />Generate Sample Reviews for {aggregatePlatforms.join(", ") || "selected platforms"}</>
                  )}
                </Button>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </DashboardLayout>
  );
}
