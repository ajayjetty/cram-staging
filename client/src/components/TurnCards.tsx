// The four result-card shapes, drawn.
//
// One component, one switch, four renderers, see shared/cards.ts for why a lapsed-customer
// radar and a dental recall are the same card. Every tactic the backlog builds lands in one
// of these (or in a draft, an artifact preview, the research brief, or the owner's box,
// which already exist). Adding a tactic never adds a component.
//
// Buttons send a prompt through the ordinary orchestrator (`onAct`), the same as the
// closing offers under a reply, so a "draft the win-back to all 9" press runs the real
// handler and stops at the real approval gate. Nothing here sends anything itself.

import { useState } from "react";
import { ArrowRight, Building2, Check, ChevronDown, ChevronUp, Copy, Download, ExternalLink, FileText, Sparkles, Unplug } from "lucide-react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { CrewAvatar } from "@/components/CrewAvatar";
import { crewByAgentType } from "@shared/crew";
import { isTurnCard, type CardAction, type CardTone, type TurnCard } from "@shared/cards";
import { toast } from "sonner";
import { onThisHost } from "@/lib/docLinks";

const TONE: Record<CardTone, string> = {
  good: "text-emerald-400",
  gap: "text-amber-400",
  warn: "text-rose-400",
  plain: "text-muted-foreground",
};

function Actions({ actions, busy, onAct, secondary }: { actions?: CardAction[]; busy?: boolean; onAct: (p: string) => void; secondary?: boolean }) {
  if (!actions?.length) return null;
  return (
    <div className="flex items-center gap-2 flex-wrap pt-1">
      {actions.map((a, i) => {
        // One primary per card: when a link above already is, these step back.
        const lead = i === 0 && !secondary;
        return (
          <Button key={i} size="sm" variant={lead ? "default" : "outline"} className="h-7 text-xs" disabled={busy} onClick={() => onAct(a.prompt)}>
            {lead && <Sparkles className="w-3 h-3 mr-1.5" />}{a.label}
          </Button>
        );
      })}
    </div>
  );
}

function Signature({ agent }: { agent?: string }) {
  const who = crewByAgentType(agent);
  if (!who) return null;
  return (
    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
      <CrewAvatar member={who} size={16} /> {who.name} · {who.role}
    </div>
  );
}

function ListView({ c, busy, onAct }: { c: Extract<TurnCard, { kind: "list" }>; busy?: boolean; onAct: (p: string) => void }) {
  const [all, setAll] = useState(false);
  const [, navigate] = useLocation();
  const shown = all ? c.rows : c.rows.slice(0, 6);
  const more = (c.total ?? c.rows.length) - shown.length;
  return (
    <div className="space-y-2">
      <div>
        <p className="text-[15px] font-medium leading-snug text-foreground">{c.title}</p>
        {c.subtitle && <p className="text-[12px] text-muted-foreground mt-0.5">{c.subtitle}</p>}
      </div>
      <div className="divide-y divide-border/60 border-t border-border/60">
        {shown.map((r, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-1.5 text-[13px]">
            <div className="min-w-0 truncate">
              <span className="text-foreground/95">{r.name}</span>
              {r.meta && <span className="text-muted-foreground"> · {r.meta}</span>}
            </div>
            {r.right && <span className={`whitespace-nowrap ${TONE[r.tone ?? "plain"]}`}>{r.right}</span>}
          </div>
        ))}
        {more > 0 && !all && (
          <button onClick={() => setAll(true)} className="py-1.5 text-[12px] text-primary hover:underline">
            see all {c.total ?? c.rows.length}
          </button>
        )}
      </div>
      {!!c.links?.length && (
        <div className="flex items-center gap-2 flex-wrap pt-1">
          {/* Real buttons, as on a DiffCard: a list of documents the owner cannot open is a list to go and look for. */}
          {c.links.map((l, i) => {
            const Icon = l.icon ? LINK_ICON[l.icon] : l.url ? ExternalLink : ArrowRight;
            const cls = "h-7 text-xs";
            if (l.url) {
              return (
                <Button key={i} asChild size="sm" variant={l.primary ? "default" : "outline"} className={cls}>
                  <a href={onThisHost(l.url)} target="_blank" rel="noopener noreferrer"><Icon className="w-3 h-3 mr-1.5" />{l.label}</a>
                </Button>
              );
            }
            if (l.link) {
              return (
                <Button key={i} size="sm" variant={l.primary ? "default" : "outline"} className={cls} onClick={() => navigate(l.link!)}>
                  <Icon className="w-3 h-3 mr-1.5" />{l.label}
                </Button>
              );
            }
            return null;
          })}
        </div>
      )}
      <Actions actions={c.actions} busy={busy} onAct={onAct} secondary={!!c.links?.some((l) => l.primary)} />
      {c.note && <p className="text-[11px] text-muted-foreground">{c.note}</p>}
    </div>
  );
}

function ReadoutView({ c, busy, onAct }: { c: Extract<TurnCard, { kind: "readout" }>; busy?: boolean; onAct: (p: string) => void }) {
  return (
    <div className="space-y-2">
      <p className="text-[15px] font-medium leading-snug text-foreground">{c.title}</p>
      {/* auto-fit, not a fixed four: beside an open crew panel the reply column is narrow,
          and four forced columns broke "New contacts" mid-word. At ~110px a tile wraps to
          the next row instead. */}
      {!!c.tiles.length && (
        <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))" }}>
          {c.tiles.map((t, i) => (
            <div key={i} className="rounded-lg bg-muted/40 px-2.5 py-2">
              <div className="text-[11px] text-muted-foreground leading-tight">{t.label}</div>
              <div className={`text-[20px] font-semibold leading-tight mt-0.5 ${t.tone && t.tone !== "plain" ? TONE[t.tone] : "text-foreground"}`}>{t.value}</div>
              {t.sub && <div className="text-[10px] text-muted-foreground/80 mt-0.5 truncate">{t.sub}</div>}
            </div>
          ))}
        </div>
      )}
      {c.line && <p className="text-[13px] leading-relaxed text-foreground/95">{c.line}</p>}
      <Actions actions={c.actions} busy={busy} onAct={onAct} />
    </div>
  );
}

const LINK_ICON = { file: FileText, download: Download, open: ExternalLink, deal: Building2 } as const;


function DiffView({ c, busy, onAct }: { c: Extract<TurnCard, { kind: "diff" }>; busy?: boolean; onAct: (p: string) => void }) {
  const [copied, setCopied] = useState(false);
  const [, navigate] = useLocation();
  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[15px] font-medium leading-snug text-foreground">{c.title}</p>
          {c.subtitle && <p className="text-[12px] text-muted-foreground mt-0.5">{c.subtitle}</p>}
        </div>
        {c.status && (
          <span className={`shrink-0 inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5 text-[11px] ${TONE[c.status.tone ?? "plain"]}`}>
            {c.status.tone === "good" && <Check className="w-3 h-3" />}{c.status.label}
          </span>
        )}
      </div>
      <div className="divide-y divide-border/60 border-t border-border/60 text-[12.5px]">
        {c.changes.map((ch, i) => (
          <div key={i} className={ch.field ? "grid grid-cols-[minmax(72px,auto)_minmax(0,1fr)] gap-3 py-1.5" : "py-1.5"}>
            {/* A line a tool printed (turnPayload.ts printedIntoCards) has no field: the line alone, full width. */}
            {ch.field && <span className="text-muted-foreground">{ch.field}</span>}
            <span className="min-w-0 break-words">
              {ch.before !== undefined && <span className="text-muted-foreground line-through mr-1.5">{ch.before || "(none)"}</span>}
              {ch.before !== undefined && <span className="text-muted-foreground mr-1.5">→</span>}
              <span className="text-foreground/95 font-medium">{ch.after}</span>
            </span>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2 flex-wrap pt-1">
        {/* Real buttons. An in-app `link` used to render as plain text nobody could click. */}
        {c.links?.map((l, i) => {
          const Icon = l.icon ? LINK_ICON[l.icon] : l.url ? ExternalLink : ArrowRight;
          const cls = "h-7 text-xs";
          if (l.url) {
            return (
              <Button key={i} asChild size="sm" variant={l.primary ? "default" : "outline"} className={cls}>
                <a href={onThisHost(l.url)} target="_blank" rel="noopener noreferrer"><Icon className="w-3 h-3 mr-1.5" />{l.label}</a>
              </Button>
            );
          }
          if (l.link) {
            return (
              <Button key={i} size="sm" variant={l.primary ? "default" : "outline"} className={cls} onClick={() => navigate(l.link!)}>
                <Icon className="w-3 h-3 mr-1.5" />{l.label}
              </Button>
            );
          }
          return null;
        })}
        {c.copyBlock && (
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => {
            navigator.clipboard.writeText(c.copyBlock!.text).then(() => { setCopied(true); toast.success("Copied"); });
          }}>
            {copied ? <Check className="w-3 h-3 mr-1.5" /> : <Copy className="w-3 h-3 mr-1.5" />}{c.copyBlock.label}
          </Button>
        )}
      </div>
      <Actions actions={c.actions} busy={busy} onAct={onAct} secondary={!!c.links?.some((l) => l.primary)} />
      {c.note && <p className="border-t border-border/60 pt-2 text-[11.5px] text-muted-foreground">{c.note}</p>}
    </div>
  );
}

function ShortlistView({ c, busy, onAct }: { c: Extract<TurnCard, { kind: "shortlist" }>; busy?: boolean; onAct: (p: string) => void }) {
  const [all, setAll] = useState(false);
  const initial = c.shownCount ?? 3;
  const shown = all ? c.properties : c.properties.slice(0, initial);
  const more = c.properties.length - shown.length;
  return (
    <div className="space-y-2.5">
      <div>
        <p className="text-[15px] font-medium leading-snug text-foreground">{c.title}</p>
        {c.subtitle && <p className="text-[12px] text-muted-foreground mt-0.5">{c.subtitle}</p>}
      </div>

      {/* The three-number strip: the answer before any scrolling. */}
      {!!c.stats?.length && (
        <div className="grid rounded-lg border border-border/60 overflow-hidden" style={{ gridTemplateColumns: `repeat(${c.stats.length}, 1fr)` }}>
          {c.stats.map((s, i) => (
            <div key={i} className={`px-2 py-1.5 text-center ${i ? "border-l border-border/60" : ""}`}>
              <div className={`text-[17px] font-semibold leading-none ${s.tone && s.tone !== "plain" ? TONE[s.tone] : "text-foreground"}`}>{s.value}</div>
              <div className="text-[10.5px] text-muted-foreground mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* The ranked options, the same row, reused. */}
      <div className="divide-y divide-border/60 border-t border-border/60">
        {shown.map((p, i) => (
          <div key={i} className="flex items-start gap-2.5 py-2">
            <span className={`shrink-0 mt-0.5 inline-flex h-5 w-5 items-center justify-center rounded-md text-[11px] font-semibold ${p.rank <= 3 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{p.rank}</span>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] leading-snug">
                <span className="font-medium text-foreground">{p.address}</span>
                {p.town && <span className="text-muted-foreground"> · {p.town}</span>}
              </div>
              {p.facts && <div className="text-[12px] text-muted-foreground mt-0.5">{p.facts}</div>}
            </div>
            {p.fit && <span className="shrink-0 mt-0.5 rounded-full bg-primary/10 px-2 py-0.5 text-[10.5px] font-medium text-primary">{p.fit}</span>}
          </div>
        ))}
        {more > 0 && (
          <button onClick={() => setAll(true)} className="flex w-full items-center gap-1 py-2 text-[12px] font-medium text-primary hover:underline">
            Show {more} more that fit <ChevronDown className="w-3.5 h-3.5" />
          </button>
        )}
        {all && c.properties.length > initial && (
          <button onClick={() => setAll(false)} className="flex w-full items-center gap-1 py-2 text-[12px] text-muted-foreground hover:underline">
            Show fewer <ChevronUp className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Ruled out, its own labelled, structured, closed-by-default section. */}
      {c.ruledOut && c.ruledOut.total > 0 && (
        <details className="border-t border-border/60 pt-1">
          <summary className="cursor-pointer list-none py-1 text-[12.5px] font-medium text-foreground/90">Why {c.ruledOut.total} {c.ruledOut.total === 1 ? "was" : "were"} ruled out</summary>
          <div className="pb-1">
            {c.ruledOut.rows.map((r, i) => (
              <div key={i} className="flex justify-between gap-3 border-t border-dashed border-border/50 py-1 text-[12px]">
                <span className="min-w-0 truncate text-foreground/90">{r.name}</span>
                <span className="shrink-0 text-muted-foreground">{r.why}</span>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Where they are, chips, not a paragraph. */}
      {c.geography && !!c.geography.chips.length && (
        <details className="border-t border-border/60 pt-1">
          <summary className="cursor-pointer list-none py-1 text-[12.5px] font-medium text-foreground/90">Where they are</summary>
          <div className="pb-1">
            <div className="flex flex-wrap gap-1.5">
              {c.geography.chips.map((g, i) => (
                <span key={i} className={`rounded-full px-2 py-0.5 text-[11.5px] ${g.hi ? "bg-primary/10 text-primary font-medium" : "bg-muted text-muted-foreground"}`}>{g.label}</span>
              ))}
            </div>
            {c.geography.note && <p className="text-[11.5px] text-muted-foreground mt-1.5">{c.geography.note}</p>}
          </div>
        </details>
      )}

      {/* Links (a document), then the primary action. */}
      {!!c.links?.length && (
        <div className="flex items-center gap-2 flex-wrap pt-1">
          {c.links.map((l, i) => {
            const Icon = l.icon ? LINK_ICON[l.icon] : l.url ? ExternalLink : ArrowRight;
            if (l.url) return <Button key={i} asChild size="sm" variant={l.primary ? "default" : "outline"} className="h-7 text-xs"><a href={onThisHost(l.url)} target="_blank" rel="noopener noreferrer"><Icon className="w-3 h-3 mr-1.5" />{l.label}</a></Button>;
            return null;
          })}
        </div>
      )}
      <Actions actions={c.actions} busy={busy} onAct={onAct} secondary={!!c.links?.some((l) => l.primary)} />
      {c.note && <p className="border-t border-border/60 pt-2 text-[11.5px] text-muted-foreground">{c.note}</p>}
    </div>
  );
}

function RequirementView({ c, busy, onAct }: { c: Extract<TurnCard, { kind: "requirement" }>; busy?: boolean; onAct: (p: string) => void }) {
  return (
    <div className="space-y-2.5">
      <div>
        {c.spaceUse && (
          <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-primary">{c.spaceUse}</span>
        )}
        <p className="mt-1.5 text-[15px] font-medium leading-snug text-foreground">{c.title}</p>
        {c.subtitle && <p className="text-[12px] text-muted-foreground mt-0.5">{c.subtitle}</p>}
      </div>

      <div className="divide-y divide-border/60 border-t border-border/60">
        {c.criteria.map((r, i) => (
          <div key={i} className="flex items-center gap-2.5 py-1.5 text-[13px]">
            <span className="w-[74px] shrink-0 text-muted-foreground">{r.label}</span>
            <span className="min-w-0 flex-1 font-medium text-foreground/95">{r.value || "-"}</span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${r.tone === "must" ? "bg-primary/12 text-primary" : "bg-muted text-muted-foreground"}`}>
              {r.tone === "must" ? "must" : "nice"}
            </span>
          </div>
        ))}
      </div>

      {c.alsoHeard && (
        <p className="rounded-md bg-amber-500/[0.07] px-2.5 py-1.5 text-[11.5px] text-muted-foreground">Also heard, can't score yet: {c.alsoHeard}</p>
      )}

      <Actions actions={c.actions} busy={busy} onAct={onAct} />
      {c.waitingOn && (
        <p className="flex items-center gap-1.5 border-t border-border/60 pt-2 text-[11.5px] text-muted-foreground">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Waiting on {c.waitingOn} to rank against this.
        </p>
      )}
    </div>
  );
}

function ScheduleView({ c, busy, onAct }: { c: Extract<TurnCard, { kind: "schedule" }>; busy?: boolean; onAct: (p: string) => void }) {
  return (
    <div className="space-y-2">
      <div>
        <p className="text-[15px] font-medium leading-snug text-foreground">{c.title}</p>
        {(c.subtitle || c.next) && (
          <p className="text-[12px] text-muted-foreground mt-0.5">
            {c.subtitle}{c.subtitle && c.next ? " · " : ""}{c.next ? `next: ${c.next}` : ""}
          </p>
        )}
      </div>
      <div className="divide-y divide-border/60 border-t border-border/60 text-[13px]">
        {c.steps.map((s, i) => (
          <div key={i} className="grid grid-cols-[56px_minmax(0,1fr)_auto] gap-2 py-1.5">
            <span className="text-muted-foreground">{s.when}</span>
            <span className="min-w-0 truncate text-foreground/95">{s.title}</span>
            {s.status && <span className={`whitespace-nowrap text-[12px] ${TONE[s.tone ?? "plain"]}`}>{s.status}</span>}
          </div>
        ))}
      </div>
      <Actions actions={c.actions} busy={busy} onAct={onAct} />
    </div>
  );
}

function BlockedView({ c }: { c: Extract<TurnCard, { kind: "blocked" }> }) {
  return (
    <div className="space-y-1">
      <p className="text-[15px] font-medium leading-snug text-foreground flex items-center gap-2"><Unplug className="w-4 h-4 text-amber-400" /> {c.title}</p>
      <p className="text-[13px] text-foreground/90">Needs <span className="font-medium">{c.needs}</span>, not connected yet.</p>
      <p className="text-[12px] text-muted-foreground">{c.wouldDo}</p>
    </div>
  );
}

/**
 * Render the cards a turn produced. Tolerates junk in metadata (an old card, a hand-edited
 * row): anything that is not a known shape is skipped rather than crashing the feed.
 */
export default function TurnCards({
  cards,
  busy,
  onAct,
}: {
  cards?: unknown;
  busy?: boolean;
  onAct: (prompt: string) => void;
}) {
  const list = (Array.isArray(cards) ? cards : []).filter(isTurnCard);
  if (!list.length) return null;
  return (
    <div className="mt-2 space-y-2.5">
      {list.map((c, i) => (
        <div key={i} className="rounded-xl border border-border bg-card/60 px-3.5 py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {c.kind === "list" && <ListView c={c} busy={busy} onAct={onAct} />}
              {c.kind === "readout" && <ReadoutView c={c} busy={busy} onAct={onAct} />}
              {c.kind === "diff" && <DiffView c={c} busy={busy} onAct={onAct} />}
              {c.kind === "shortlist" && <ShortlistView c={c} busy={busy} onAct={onAct} />}
              {c.kind === "requirement" && <RequirementView c={c} busy={busy} onAct={onAct} />}
              {c.kind === "schedule" && <ScheduleView c={c} busy={busy} onAct={onAct} />}
              {c.kind === "blocked" && <BlockedView c={c} />}
            </div>
          </div>
          <div className="mt-2"><Signature agent={c.agent} /></div>
        </div>
      ))}
    </div>
  );
}
