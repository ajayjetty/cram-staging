import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { toast } from "sonner";
import DashboardLayout from "@/components/DashboardLayout";
import { MessageSquare, Loader2, Copy, Code2, UserCheck, Globe, ExternalLink } from "lucide-react";

export default function WebAssistantPage() {
  const { isAuthenticated, loading } = useAuth();
  const [, navigate] = useLocation();

  const business = trpc.business.getMine.useQuery(undefined, { enabled: isAuthenticated });
  const leads = trpc.webAssistant.getLeads.useQuery(undefined, { enabled: !!business.data });
  const livePage = trpc.dashboard.livePage.useQuery(undefined, { enabled: !!business.data });

  if (loading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  if (!isAuthenticated) return <div className="min-h-screen flex items-center justify-center"><Button asChild><a href="/signin?return=%2Fweb-assistant">Sign In</a></Button></div>;
  if (!business.isLoading && !business.data) { navigate("/onboarding"); return null; }

  const biz = business.data;
  // The embed must point at the PUBLIC server (where widget.js + the API live),
  // not whatever host the owner happens to view this page on (e.g. localhost).
  // VITE_PUBLIC_URL is baked at build time on the deploy; falls back to the
  // current origin for local dev.
  const widgetBase = ((import.meta.env.VITE_PUBLIC_URL as string | undefined) || window.location.origin).replace(/\/+$/, ""); // parse-only: a URL's trailing slash
  const embedCode = biz ? `<script src="${widgetBase}/widget.js" data-business-id="${biz.id}"></script>` : "";

  return (
    <DashboardLayout>
      <header className="border-b border-border px-6 py-4">
        <h1 className="font-display text-xl font-bold flex items-center gap-2"><MessageSquare className="w-5 h-5 text-cyan-400" /> Web Assistant</h1>
        <p className="text-sm text-muted-foreground">Embeddable chatbot for your website, answers questions 24/7 and captures leads</p>
      </header>

      <div className="p-6 space-y-6">
        {/* Embed code */}
        <div className="bg-card border border-border rounded-xl p-5">
          <h3 className="font-semibold mb-3 flex items-center gap-2"><Code2 className="w-4 h-4 text-cyan-400" /> Embed on Your Website</h3>
          <p className="text-sm text-muted-foreground mb-4">Add this one line of code to your website's HTML to activate your AI Web Assistant.</p>
          <div className="bg-secondary rounded-lg p-4 font-mono text-sm text-cyan-300 flex items-center justify-between gap-4">
            <code className="break-all">{embedCode}</code>
            <Button size="sm" variant="outline" className="shrink-0" onClick={() => { navigator.clipboard.writeText(embedCode); toast.success("Copied!"); }}>
              <Copy className="w-3.5 h-3.5 mr-1.5" /> Copy
            </Button>
          </div>
          <p className="text-xs text-muted-foreground mt-3">The chatbot uses the business information you provided during setup to answer visitor questions.</p>
        </div>

        {/* Your Live Page, published by chat; this card only shows and shares it. */}
        <div className="bg-card border border-border rounded-xl p-5">
          <h3 className="font-semibold mb-1 flex items-center gap-2"><Globe className="w-4 h-4 text-cyan-400" /> Your Live Page</h3>
          <p className="text-sm text-muted-foreground mb-4">
            Say <span className="text-foreground font-medium">"publish … on my page"</span> in the Assistant and it appears here, no editor, chat is the editor.
          </p>
          {livePage.isLoading ? (
            <div className="flex items-center justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          ) : livePage.data ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" asChild>
                  <a href={livePage.data.publicUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="w-3.5 h-3.5 mr-1.5" /> Open your page
                  </a>
                </Button>
                <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(livePage.data!.embedSnippet); toast.success("Embed code copied!"); }}>
                  <Copy className="w-3.5 h-3.5 mr-1.5" /> Copy embed code
                </Button>
                <span className="text-xs text-muted-foreground">Paste the embed on your own website, it updates every time you publish.</span>
              </div>
              {livePage.data.blocks.length === 0 ? (
                <p className="text-sm text-muted-foreground border border-dashed border-border rounded-lg p-4 text-center">
                  Nothing published yet. Try: <span className="text-foreground">"put this on my page: we're open late Fridays"</span>
                </p>
              ) : (
                <div className="space-y-2">
                  {livePage.data.blocks.map((b) => (
                    <div key={b.id} className="border border-border rounded-lg p-3">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge variant="outline" className="text-[10px] uppercase tracking-wide text-cyan-400 border-cyan-500/30">{b.kind}</Badge>
                        <span className="text-xs text-muted-foreground">{new Date(b.publishedAt).toLocaleDateString()}</span>
                        {b.expiresAt && <span className="text-xs text-muted-foreground">· until {new Date(b.expiresAt).toLocaleDateString()}</span>}
                      </div>
                      <p className="text-sm font-medium">{b.title}</p>
                      {b.body && b.body !== b.title && <p className="text-xs text-muted-foreground mt-0.5 whitespace-pre-wrap">{b.body}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Leads */}
        <div>
          <h3 className="font-semibold mb-4 flex items-center gap-2"><UserCheck className="w-4 h-4 text-cyan-400" /> Captured Leads ({leads.data?.length ?? 0})</h3>
          {leads.isLoading ? (
            <div className="flex items-center justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
          ) : (leads.data ?? []).length === 0 ? (
            <div className="text-center py-12 bg-card border border-border rounded-xl">
              <UserCheck className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
              <p className="text-muted-foreground text-sm">No leads yet. Once visitors interact with your Web Assistant and provide their email, they'll appear here.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {[...(leads.data ?? [])].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map((lead) => (
                <div key={lead.id} className="bg-card border border-border rounded-xl p-4 flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-full bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center">
                      <UserCheck className="w-3.5 h-3.5 text-cyan-400" />
                    </div>
                    <div>
                      <p className="font-medium text-sm">{lead.name ?? "Anonymous"}</p>
                      <p className="text-xs text-muted-foreground">{[lead.email, lead.phone].filter(Boolean).join(" · ")}</p>
                      {lead.message && (
                        // Every lead's message is shown in full.
                        lead.message.startsWith("Sam · ")
                          ? <p className="text-xs text-muted-foreground mt-1">{lead.message.replace(/^Sam · /, "") /* parse-only: our own "Sam · " prefix on a lead */}</p>
                          : <p className="text-xs text-muted-foreground mt-1 italic whitespace-pre-wrap">"{lead.message}"</p>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <Badge variant="outline" className={`text-xs ${lead.message?.startsWith("Sam · Complaint") ? "text-red-400 border-red-500/30" : "text-cyan-400 border-cyan-500/30"}`}>
                      {lead.message?.startsWith("Sam · ") ? "Sam · public page" : lead.source}
                    </Badge>
                    <p className="text-xs text-muted-foreground mt-1">{new Date(lead.createdAt).toLocaleDateString()}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
