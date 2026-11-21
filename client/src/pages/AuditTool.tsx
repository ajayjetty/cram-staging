import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { useState } from "react";
import { Streamdown } from "streamdown";
import { Globe, Loader2, Zap, ArrowRight, CheckCircle2, AlertCircle, TrendingUp, Bot } from "lucide-react";

/** A written first look: no score and no engine standings, because no engine is asked (the owner, 10-22). */
type AuditResult = {
  reportContent: string;
  topIssues: string[];
  quickWins: string[];
};

export default function AuditTool() {
  const [form, setForm] = useState({ businessName: "", websiteUrl: "", industry: "other" });
  const [result, setResult] = useState<AuditResult | null>(null);

  const audit = trpc.geo.publicAudit.useMutation({
    onSuccess: (data) => setResult(data as AuditResult),
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Nav */}
      <nav className="border-b border-border/50 bg-background/80 backdrop-blur-md px-6 py-4 flex items-center justify-between">
        <a href="/" className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center"><Zap className="w-4 h-4 text-primary-foreground" /></div>
          <span className="font-display font-bold">Cram</span>
        </a>
        <Button size="sm" asChild><a href="/signin">Sign In</a></Button>
      </nav>

      <div className="container max-w-3xl mx-auto py-16 px-4">
        {!result ? (
          <>
            <div className="text-center mb-10">
              <Badge className="mb-4 bg-green-500/15 text-green-400 border-green-500/30">Free · No Credit Card</Badge>
              <h1 className="font-display text-4xl md:text-5xl font-bold mb-4">
                Free GEO Visibility Audit
              </h1>
              <p className="text-lg text-muted-foreground max-w-xl mx-auto">
                Get a written first look at how a business like yours can show up on <strong className="text-foreground">ChatGPT</strong>, <strong className="text-foreground">Perplexity</strong> and <strong className="text-foreground">Google AI</strong>, with things to check and quick wins.
              </p>
            </div>

            <div className="bg-card border border-border rounded-2xl p-8 space-y-5">
              <div className="space-y-2">
                <Label htmlFor="businessName">Business Name *</Label>
                <Input id="businessName" placeholder="e.g. Bright Smile Dental" value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="website">Website URL</Label>
                  <Input id="website" placeholder="https://yoursite.com" value={form.websiteUrl} onChange={(e) => setForm({ ...form, websiteUrl: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label>Industry</Label>
                  <Select value={form.industry} onValueChange={(v) => setForm({ ...form, industry: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="dental">🦷 Dental</SelectItem>
                      <SelectItem value="legal">⚖️ Legal</SelectItem>
                      <SelectItem value="medical">🩺 Medical</SelectItem>
                      <SelectItem value="realestate">🏠 Real Estate</SelectItem>
                      <SelectItem value="other">🏢 Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <Button
                className="w-full h-12 text-base"
                disabled={!form.businessName || audit.isPending}
                onClick={() => audit.mutate({ businessName: form.businessName, websiteUrl: form.websiteUrl || undefined, industry: form.industry })}
              >
                {audit.isPending ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Writing your first look...</>
                ) : (
                  <>Get My Free GEO Audit <ArrowRight className="w-4 h-4 ml-2" /></>
                )}
              </Button>
              <p className="text-xs text-muted-foreground text-center">Written from the name, website address and industry you give. No AI engine is asked about your business.</p>
            </div>
          </>
        ) : (
          <div className="space-y-6">
            <div className="text-center">
              <h2 className="font-display text-3xl font-bold mb-2">Your GEO First Look</h2>
              <p className="text-muted-foreground">A first look for <strong className="text-foreground">{form.businessName}</strong>, from the name, website address and industry you gave. No AI engine was asked about it.</p>
            </div>

            {/* Issues & Quick Wins */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-card border border-border rounded-xl p-5">
                <h3 className="font-semibold mb-3 flex items-center gap-2 text-destructive"><AlertCircle className="w-4 h-4" /> Things to Check</h3>
                <ul className="space-y-2">
                  {result.topIssues.map((issue, i) => (
                    <li key={i} className="text-sm text-muted-foreground flex items-start gap-2">
                      <span className="text-destructive mt-0.5">•</span>{issue}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="bg-card border border-border rounded-xl p-5">
                <h3 className="font-semibold mb-3 flex items-center gap-2 text-green-400"><TrendingUp className="w-4 h-4" /> Quick Wins</h3>
                <ul className="space-y-2">
                  {result.quickWins.map((win, i) => (
                    <li key={i} className="text-sm text-muted-foreground flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-green-400 mt-0.5 shrink-0" />{win}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Full report */}
            <div className="bg-card border border-border rounded-xl p-6">
              <h3 className="font-semibold mb-4 flex items-center gap-2"><Bot className="w-4 h-4 text-primary" /> Full First Look</h3>
              <div className="prose prose-invert prose-sm max-w-none">
                <Streamdown>{result.reportContent}</Streamdown>
              </div>
            </div>

            {/* CTA */}
            <div className="bg-primary/10 border border-primary/30 rounded-2xl p-8 text-center">
              <h3 className="font-display text-2xl font-bold mb-3">Ready to Fix This?</h3>
              <p className="text-muted-foreground mb-6">Your AI crew will start improving how AI search shows you, for just $99/mo.</p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <Button size="lg" className="px-8" asChild>
                  <a href="/signup">Talk to us <ArrowRight className="w-4 h-4 ml-2" /></a>
                </Button>
                <Button size="lg" variant="outline" onClick={() => setResult(null)}>
                  Run Another Audit
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
