import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { useState } from "react";
import { Users, Loader2, Zap, CheckCircle2, AlertCircle, Building2, LogOut, ArrowLeft } from "lucide-react";

export default function AdminPortal() {
  const { user, isAuthenticated, loading, logout } = useAuth();
  const [, navigate] = useLocation();
  const [resolveNotes, setResolveNotes] = useState<Record<number, string>>({});
  const utils = trpc.useUtils();

  const escalated = trpc.hitl.getEscalated.useQuery(undefined, { enabled: isAuthenticated && user?.role === "admin" });
  const allBusinesses = trpc.hitl.getAllBusinesses.useQuery(undefined, { enabled: isAuthenticated && user?.role === "admin" });

  const resolve = trpc.hitl.resolve.useMutation({
    onSuccess: () => {
      utils.hitl.getEscalated.invalidate();
      toast.success("Task resolved, client dashboard updated");
    },
    onError: (e) => toast.error(e.message),
  });

  if (loading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  if (!isAuthenticated) return <div className="min-h-screen flex items-center justify-center"><Button asChild><a href="/signin?return=%2Fadmin">Sign In</a></Button></div>;
  if (!loading && user?.role !== "admin") {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <AlertCircle className="w-12 h-12 text-destructive mx-auto mb-4" />
          <h2 className="text-xl font-bold mb-2">Access Denied</h2>
          <p className="text-muted-foreground mb-4">This portal is for Cram account managers only.</p>
          <Button onClick={() => navigate("/dashboard")}>Back to Dashboard</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate("/dashboard")} className="text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center"><Zap className="w-4 h-4 text-primary-foreground" /></div>
          <div>
            <h1 className="font-display text-lg font-bold">Account Manager Portal</h1>
            <p className="text-xs text-muted-foreground">Human-in-the-Loop, Internal Only</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Badge className="agent-account_manager text-xs">Admin: {user?.name}</Badge>
          <Button variant="ghost" size="sm" onClick={() => { void logout(); }}>
            <LogOut className="w-4 h-4 mr-1.5" /> Sign Out
          </Button>
        </div>
      </header>

      <div className="p-6 max-w-6xl mx-auto space-y-8">
        {/* Escalated tasks */}
        <section>
          <h2 className="font-display text-xl font-bold mb-4 flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-orange-400" />
            Escalated Tasks
            {(escalated.data?.length ?? 0) > 0 && (
              <Badge className="bg-orange-500/15 text-orange-400 border-orange-500/30 text-xs ml-2">
                {escalated.data?.length} pending
              </Badge>
            )}
          </h2>

          {escalated.isLoading ? (
            <div className="flex items-center justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
          ) : (escalated.data ?? []).length === 0 ? (
            <div className="bg-card border border-border rounded-xl p-8 text-center">
              <CheckCircle2 className="w-12 h-12 text-green-400/50 mx-auto mb-4" />
              <h3 className="font-semibold mb-2">All clear</h3>
              <p className="text-muted-foreground text-sm">No escalated tasks at this time. Your AI crew is handling everything.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {(escalated.data ?? []).map((task) => (
                <div key={task.id} className="bg-card border border-orange-500/20 rounded-xl p-5 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <Badge className="agent-account_manager text-xs">{task.agentType}</Badge>
                        <Badge variant="outline" className="text-xs text-orange-400 border-orange-500/30">escalated</Badge>
                      </div>
                      <h3 className="font-semibold">{task.title}</h3>
                      {task.description && <p className="text-sm text-muted-foreground mt-1">{task.description}</p>}
                      <p className="text-xs text-muted-foreground mt-2">Business ID: {task.businessId} · {new Date(task.createdAt).toLocaleString()}</p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Textarea
                      placeholder="Describe how you resolved this issue for the client..."
                      value={resolveNotes[task.id] ?? ""}
                      onChange={(e) => setResolveNotes((prev) => ({ ...prev, [task.id]: e.target.value }))}
                      rows={3}
                    />
                    <Button
                      size="sm"
                      onClick={() => resolve.mutate({ taskId: task.id, businessId: task.businessId, note: resolveNotes[task.id] ?? "" })}
                      disabled={!resolveNotes[task.id]?.trim() || resolve.isPending}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" /> Mark Resolved & Notify Client
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* All businesses */}
        <section>
          <h2 className="font-display text-xl font-bold mb-4 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" />
            All Businesses ({allBusinesses.data?.length ?? 0})
          </h2>
          {allBusinesses.isLoading ? (
            <div className="flex items-center justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(allBusinesses.data ?? []).map((biz) => (
                <div key={biz.id} className="bg-card border border-border rounded-xl p-4">
                  <div className="flex items-start justify-between mb-2">
                    <h3 className="font-semibold text-sm">{biz.name}</h3>
                    <Badge variant="outline" className="text-xs capitalize">{biz.industry}</Badge>
                  </div>
                  {biz.website && <p className="text-xs text-muted-foreground truncate mb-1">{biz.website}</p>}
                  {biz.geoScore && (
                    <div className="flex items-center gap-2 mt-2">
                      <span className="text-xs text-muted-foreground">GEO Score:</span>
                      <span className="text-xs font-semibold text-primary">{biz.geoScore}/100</span>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground mt-2">Joined {new Date(biz.createdAt).toLocaleDateString()}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
