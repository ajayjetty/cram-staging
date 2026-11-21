import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Loader2, Check, AlertCircle, ExternalLink, RefreshCw, Sparkles, EyeOff,
  PencilLine, Eye, Palette,
} from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import {
  FIELD_GROUPS, MicrositeFieldGroup, PaletteField, paletteLabel, summarizeGroup,
  BRAND_PALETTE_KEY,
  type DetailKey, type FieldGroupKey, type FormState,
  toForm, toPatch, isDirty, countStated, badHref, badRange, ALL_DAY, FREE_CHIP,
} from "@/components/micrositeFields";

/**
 * Owner-facing EDIT + REVIEW panel for one landing page.
 *
 * The product rule this screen exists to make visible: the crew publishes a page with
 * NO specifics rather than guessing them, and the owner fills the specifics in
 * afterwards. So every field is optional and BLANK IS A REAL ANSWER, it means the page
 * stays silent on that point. The copy says so in plain language, because the thing
 * owners are actually afraid of is a public page inventing a price or a date under
 * their name.
 *
 * Two kinds of change, deliberately kept apart:
 *   - FACTS (the pickers) save instantly and deterministically. No LLM is involved, so
 *     an edit here can't introduce anything new.
 *   - PROSE (the separate "Page copy" section) is hand-edited or an explicit AI rewrite.
 *     Saving NEVER triggers a rewrite: that would put an LLM call, and a fresh chance to
 *     fabricate, behind an action the owner thinks of as "keep what I typed".
 *
 * Sections are COLLAPSED by default, each showing a one-line summary of what it states.
 * Thirteen fields laid out flat ran to several screens, and most edits touch exactly one
 * of them. Nothing is hidden behind "advanced", every field is still one tap away, and
 * the summaries mean a closed section never conceals a fact from its owner.
 *
 * The pickers themselves come from `micrositeFields`, shared with the assistant-chat
 * quick editor so both surfaces offer the identical choices and write the identical record.
 */
export default function MicrositeEditor({ site, open, onOpenChange, onSaved, initialGroup }: {
  site: any;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
  /** Deep-linked section to open, e.g. from a chat "set the date" prompt. */
  initialGroup?: FieldGroupKey | null;
}) {
  const business = trpc.business.getMine.useQuery(undefined, { enabled: open });

  const [base, setBase] = useState<FormState>(() => toForm(site?.details, site?.priceFree));
  const [form, setForm] = useState<FormState>(() => toForm(site?.details, site?.priceFree));
  const [copy, setCopy] = useState({ title: "", heroHeadline: "", heroSubhead: "", ctaText: "" });
  const [copyBase, setCopyBase] = useState(copy);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  // Bumped after every server-side change so the preview iframe re-fetches the page.
  const [previewNonce, setPreviewNonce] = useState(0);
  // Below `lg` there's no room for editor + preview side by side, so they become tabs.
  const [mobileView, setMobileView] = useState<"edit" | "preview">("edit");
  // Which accordion section is open ("" = all closed). Single-open keeps the panel short.
  const [openSection, setOpenSection] = useState<string>("");
  // Per-page accent choice (`microsites.paletteKey`). Tracked with a baseline exactly like
  // the fact fields so it participates in dirty/save/undo rather than being a change the
  // owner can make but not commit.
  const [paletteBase, setPaletteBase] = useState<string>(BRAND_PALETTE_KEY);
  const [palette, setPalette] = useState<string>(BRAND_PALETTE_KEY);
  // One flag for the whole save, since it may span two mutations.
  const [saving, setSaving] = useState(false);

  const factsDirty = useMemo(() => isDirty(form, base), [form, base]);
  const paletteDirty = palette !== paletteBase;
  // What the Save button and the unsaved-changes guard both key off. A palette-only change
  // is a real, committable edit, treating it as "not dirty" left the owner stuck with a
  // choice they couldn't save.
  const dirty = factsDirty || paletteDirty;
  const copyDirty = useMemo(
    () => (Object.keys(copy) as Array<keyof typeof copy>).some((k) => copy[k].trim() !== copyBase[k].trim()),
    [copy, copyBase],
  );
  const hrefInvalid = badHref(form);
  const rangeInvalid = badRange(form);

  // Transient UI resets when a DIFFERENT page is opened.
  //
  // The opened section is chosen so the panel never lands fully blank: an explicit
  // deep-link wins, otherwise the first section that states nothing yet, which is the
  // one an owner reviewing a fresh page most likely came here to fill in.
  useEffect(() => {
    if (!site) return;
    setSaveError(null);
    setJustSaved(false);
    setConfirmClose(false);
    setMobileView("edit");
    const current = toForm(site.details, site.priceFree);
    const firstEmpty = FIELD_GROUPS.find((g) => !summarizeGroup(g.key, current))?.key;
    setOpenSection(initialGroup ?? firstEmpty ?? FIELD_GROUPS[0].key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site?.id, initialGroup]);

  // Re-sync from the server whenever the row changes underneath us, our own save, an
  // AI rewrite, or the crew editing this page from chat. Guarded by the dirty flags, so
  // an owner's in-progress typing is NEVER overwritten by an incoming refresh.
  useEffect(() => {
    if (!site || dirty) return;
    const next = toForm(site.details, site.priceFree);
    setBase(next);
    setForm(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site?.id, site?.updatedAt, site?.details]);

  useEffect(() => {
    if (!site || copyDirty) return;
    const c = {
      title: site.title ?? "", heroHeadline: site.heroHeadline ?? "",
      heroSubhead: site.heroSubhead ?? "", ctaText: site.ctaText ?? "",
    };
    setCopy(c);
    setCopyBase(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site?.id, site?.updatedAt, site?.heroHeadline, site?.heroSubhead, site?.ctaText, site?.title]);

  // Palette re-syncs from the server on the same terms as the facts: only when the owner
  // has no pending choice of their own.
  useEffect(() => {
    if (!site || paletteDirty) return;
    const key = site.paletteKey || BRAND_PALETTE_KEY;
    setPaletteBase(key);
    setPalette(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site?.id, site?.updatedAt, site?.paletteKey]);

  const afterServerChange = () => {
    setPreviewNonce((n) => n + 1);
    onSaved?.();
  };

  const updateDetails = trpc.microsites.updateDetails.useMutation();
  const setPaletteMutation = trpc.microsites.setPalette.useMutation();

  const updateCopy = trpc.microsites.updateCopy.useMutation({
    onSuccess: () => { setCopyBase(copy); toast.success("Page copy saved"); afterServerChange(); },
    onError: (e: any) => toast.error(e?.message || "Couldn't save the copy"),
  });

  const regenerate = trpc.microsites.regenerate.useMutation({
    onSuccess: () => { toast.success("Copy rewritten, your facts were left untouched"); afterServerChange(); },
    onError: (e: any) => toast.error(e?.message || "Couldn't rewrite the copy"),
  });

  // "Saved" is a transient confirmation, not a resting state.
  useEffect(() => {
    if (!justSaved) return;
    const t = setTimeout(() => setJustSaved(false), 2500);
    return () => clearTimeout(t);
  }, [justSaved]);

  const set = (k: DetailKey, v: string) => {
    setForm((f) => {
      const next = { ...f, [k]: v };
      // "All day" and an end time contradict each other.
      if (k === "startTime" && v === ALL_DAY) next.endTime = "";
      // A unit with no price (or with "Free") would render as a dangling fragment.
      if (k === "price" && (!v || v === FREE_CHIP)) next.priceUnit = "";
      // The "Free" chip is the page's typed free flag; any other price clears it.
      if (k === "price") next.free = v === FREE_CHIP ? "true" : "";
      return next;
    });
    setJustSaved(false);
  };

  /**
   * Commit whatever changed. Facts and palette are separate mutations (a colour isn't a
   * fact the page asserts, so it has its own column), which makes partial failure real:
   * they're settled independently, each baseline advances only if ITS call succeeded, and
   * anything that failed stays dirty with the owner's choice intact and an error shown.
   * "All changes saved" appears only once nothing is outstanding.
   */
  const onSave = async () => {
    if (hrefInvalid || rangeInvalid || saving) return;
    setSaveError(null);
    setSaving(true);

    // Snapshot: a keystroke landing mid-flight must not be marked as saved.
    const committedForm = form;
    const committedPalette = palette;

    const [factsResult, paletteResult] = await Promise.allSettled([
      factsDirty ? updateDetails.mutateAsync({ id: site.id, patch: toPatch(committedForm, base) }) : Promise.resolve(null),
      paletteDirty ? setPaletteMutation.mutateAsync({ id: site.id, paletteKey: committedPalette }) : Promise.resolve(null),
    ]);

    const failures: string[] = [];
    let anySucceeded = false;

    if (factsResult.status === "fulfilled") {
      if (factsDirty) { setBase(committedForm); anySucceeded = true; }
    } else {
      failures.push((factsResult.reason as any)?.message || "Your details couldn't be saved.");
    }

    if (paletteResult.status === "fulfilled") {
      if (paletteDirty) { setPaletteBase(committedPalette); anySucceeded = true; }
    } else {
      failures.push((paletteResult.reason as any)?.message || "The colour couldn't be saved.");
    }

    setSaving(false);
    // Reload the preview whenever anything landed, including a palette-only save, which
    // otherwise looks like it did nothing.
    if (anySucceeded) afterServerChange();
    if (failures.length) setSaveError(failures.join(" "));
    else if (anySucceeded) setJustSaved(true);
  };

  // Closing with unsaved work asks first, a half-set price is real work.
  const requestClose = (next: boolean) => {
    if (next) { onOpenChange(true); return; }
    if (dirty || copyDirty) { setConfirmClose(true); return; }
    onOpenChange(false);
  };

  if (!site) return null;

  const published = site.status === "published";
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = `${origin}/s/${site.slug}`;
  const stated = countStated(form);

  return (
    <Dialog open={open} onOpenChange={requestClose}>
      <DialogContent className="sm:max-w-5xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6">
            <PencilLine className="w-4 h-4 text-primary shrink-0" />
            <span className="truncate">Edit &amp; review, {site.title}</span>
          </DialogTitle>
        </DialogHeader>

        {/* Mobile tab switch. On lg both panes show at once. */}
        <div className="flex lg:hidden rounded-lg border border-border p-0.5 gap-0.5">
          {(["edit", "preview"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setMobileView(v)}
              className={cn(
                "flex-1 h-9 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors",
                mobileView === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {v === "edit" ? <><PencilLine className="w-3.5 h-3.5" /> Edit</> : <><Eye className="w-3.5 h-3.5" /> Preview</>}
            </button>
          ))}
        </div>

        <div className="grid lg:grid-cols-2 gap-5">
          {/* ══ LEFT, the facts, all choosable ═══════════════════════════════ */}
          <div className={cn("space-y-3", mobileView === "preview" && "hidden lg:block")}>
            {/* The reassurance. It's the whole point of the screen, so it leads, but it
                earns two lines now, not five, because it's read once and then scrolled past. */}
            <div className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2">
              <p className="text-xs font-medium flex items-center gap-1.5">
                <EyeOff className="w-3.5 h-3.5 text-primary shrink-0" /> Leave blank and your page won't mention it.
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed">
                All optional. Nothing is guessed or invented. Tap a selected choice again to clear it.
                {" "}
                {stated === 0
                  ? "Your page states no specifics yet."
                  : `Your page states ${stated} specific${stated === 1 ? "" : "s"}.`}
              </p>
            </div>

            <Accordion
              type="single"
              collapsible
              value={openSection}
              onValueChange={setOpenSection}
              className="rounded-lg border border-border divide-y divide-border"
            >
              {FIELD_GROUPS.map((g) => {
                const summary = summarizeGroup(g.key, form);
                return (
                  <AccordionItem key={g.key} value={g.key} className="border-b-0 px-3">
                    <AccordionTrigger className="py-2.5 hover:no-underline gap-2">
                      <span className="flex items-center gap-2 min-w-0 flex-1 text-left">
                        <g.icon className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span className="text-sm font-semibold shrink-0">{g.title}</span>
                        {/* The summary is what makes collapsing safe, a closed section
                            still shows everything it asserts. */}
                        <span className={cn("text-[11px] truncate", summary ? "text-foreground/70" : "text-muted-foreground/60")}>
                          {summary ?? "not mentioned"}
                        </span>
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="pb-3">
                      <p className="text-[11px] text-muted-foreground mb-2">{g.hint}</p>
                      <MicrositeFieldGroup
                        group={g.key}
                        form={form}
                        onChange={set}
                        businessAddress={business.data?.address ?? null}
                        savedPrice={base.price}
                      />
                    </AccordionContent>
                  </AccordionItem>
                );
              })}

              {/* Look, instant, deterministic, and free. Deliberately adjacent to the
                  facts rather than inside the AI section: changing colours is not a rewrite. */}
              <AccordionItem value="look" className="border-b-0 px-3">
                <AccordionTrigger className="py-2.5 hover:no-underline gap-2">
                  <span className="flex items-center gap-2 min-w-0 flex-1 text-left">
                    <Palette className="w-3.5 h-3.5 text-primary shrink-0" />
                    <span className="text-sm font-semibold shrink-0">Look</span>
                    <span className="text-[11px] truncate text-foreground/70">
                      {paletteLabel(palette)}
                      {paletteDirty && <span className="text-primary"> · unsaved</span>}
                    </span>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="pb-3">
                  <PaletteField
                    value={palette}
                    onChange={(k) => { setPalette(k); setJustSaved(false); }}
                    brandPrimary={business.data?.brandColorPrimary ?? null}
                    brandSecondary={business.data?.brandColorSecondary ?? null}
                  />
                </AccordionContent>
              </AccordionItem>
            </Accordion>

            {saveError && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3">
                <p className="text-xs font-medium text-red-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {saveError}
                </p>
                <p className="text-[11px] text-muted-foreground mt-1">Nothing you chose was lost, press Save changes to try again.</p>
              </div>
            )}

            {/* Save bar. Sticky so it stays reachable mid-form on a phone. */}
            <div className="sticky bottom-0 -mx-1 px-1 py-2 bg-background/95 backdrop-blur border-t border-border flex items-center gap-2 flex-wrap">
              <Button onClick={onSave} disabled={!dirty || saving || hrefInvalid || rangeInvalid}>
                {saving ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Saving…</> : "Save changes"}
              </Button>
              {dirty && !saving && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => { setForm(base); setPalette(paletteBase); setSaveError(null); }}
                >
                  Undo
                </Button>
              )}
              <span className="text-[11px] text-muted-foreground ml-auto">
                {saving ? "Saving…"
                  : justSaved ? <span className="text-emerald-400 flex items-center gap-1"><Check className="w-3 h-3" /> Saved, page updated</span>
                  : dirty ? "Unsaved changes"
                  : "All changes saved"}
              </span>
            </div>

            {/* ══ PROSE, its own bordered card, kept visually distinct from the facts.
                Collapsed like the rest so it costs one line when unused, but it stays
                OUTSIDE the facts accordion: words and facts are different kinds of edit. */}
            <Accordion type="single" collapsible className="rounded-lg border border-dashed border-border bg-muted/30 px-3">
              <AccordionItem value="copy" className="border-b-0">
                <AccordionTrigger className="py-2.5 hover:no-underline gap-2">
                  <span className="flex items-center gap-2 min-w-0 flex-1 text-left">
                    <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                    <span className="text-sm font-semibold shrink-0">Page copy</span>
                    <span className="text-[11px] truncate text-foreground/70">{copy.heroHeadline || "the wording, not the facts"}</span>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="pb-3 space-y-2">
                  <p className="text-[11px] text-muted-foreground">
                    Edit it yourself, or have the crew rewrite it, either way it can only use the
                    specifics you've set above. Saving facts never rewrites your words.
                  </p>
                  <label className="block">
                    <span className="text-[11px] font-medium text-muted-foreground">Page title</span>
                    <Input className="mt-1 h-8" value={copy.title} onChange={(e) => setCopy({ ...copy, title: e.target.value })} />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-medium text-muted-foreground">Headline</span>
                    <Input className="mt-1 h-8" value={copy.heroHeadline} onChange={(e) => setCopy({ ...copy, heroHeadline: e.target.value })} />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-medium text-muted-foreground">Sub-headline</span>
                    <Textarea className="mt-1" rows={2} value={copy.heroSubhead} onChange={(e) => setCopy({ ...copy, heroSubhead: e.target.value })} />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-medium text-muted-foreground">Button text</span>
                    <Input className="mt-1 h-8" value={copy.ctaText} onChange={(e) => setCopy({ ...copy, ctaText: e.target.value })} />
                  </label>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <Button size="sm" variant="outline" disabled={!copyDirty || updateCopy.isPending} onClick={() => updateCopy.mutate({ id: site.id, ...copy })}>
                      {updateCopy.isPending ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Saving…</> : "Save copy"}
                    </Button>
                    <Button size="sm" variant="secondary" disabled={regenerate.isPending} onClick={() => regenerate.mutate({ id: site.id })}>
                      {regenerate.isPending
                        ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Rewriting…</>
                        : <><Sparkles className="w-3.5 h-3.5 mr-1.5" /> Rewrite the copy</>}
                    </Button>
                    <span className="text-[11px] text-muted-foreground">Replaces the wording only, your facts stay exactly as you set them.</span>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </div>

          {/* ══ RIGHT, the live page ═════════════════════════════════════════ */}
          <div className={cn("space-y-2", mobileView === "edit" && "hidden lg:block")}>
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-semibold flex items-center gap-1.5"><Eye className="w-3.5 h-3.5 text-primary" /> Your live page</h4>
              <div className="ml-auto flex items-center gap-1">
                <Button size="sm" variant="ghost" onClick={() => setPreviewNonce((n) => n + 1)} title="Refresh preview">
                  <RefreshCw className="w-3.5 h-3.5" />
                </Button>
                {published && (
                  <Button size="sm" variant="ghost" asChild>
                    <a href={url} target="_blank" rel="noreferrer"><ExternalLink className="w-3.5 h-3.5 mr-1" /> Open</a>
                  </Button>
                )}
              </div>
            </div>

            {published ? (
              <div className="rounded-lg border border-border overflow-hidden bg-white">
                <iframe
                  key={`${site.id}-${previewNonce}`}
                  // Cache-buster: without it the browser hands back the pre-save HTML.
                  src={`/s/${site.slug}?v=${previewNonce}`}
                  title={`Preview of ${site.title}`}
                  className="w-full h-[60vh] lg:h-[68vh]"
                  sandbox="allow-same-origin"
                />
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border p-8 text-center">
                <EyeOff className="w-7 h-7 text-muted-foreground/40 mx-auto mb-2" />
                <p className="text-sm font-medium">This page isn't published</p>
                <p className="text-xs text-muted-foreground mt-1">Publish it to see it live here. Your edits are saved either way.</p>
              </div>
            )}
            <p className="text-[11px] text-muted-foreground">This is the real page your customers see, reloaded after each save.</p>
          </div>
        </div>
      </DialogContent>

      {/* Unsaved-changes guard, never drop the owner's work on a stray click outside. */}
      <Dialog open={confirmClose} onOpenChange={setConfirmClose}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>You have unsaved changes</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            Close this and the edits you've made will be discarded. Your published page won't change.
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setConfirmClose(false)}>Keep editing</Button>
            <Button
              variant="destructive"
              onClick={() => { setForm(base); setPalette(paletteBase); setCopy(copyBase); setConfirmClose(false); onOpenChange(false); }}
            >
              Discard changes
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
