import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import DashboardLayout from "@/components/DashboardLayout";
import ClipEditor, { isVideoUrl, useClipConfig } from "@/components/ClipEditor";
import { trpc } from "@/lib/trpc";
import { MAX_DOCUMENT_MB, notAddedWhy, overLimitWhy } from "@shared/fileSize";
import { GmbConnectCard } from "@/components/GmbConnectCard";
import { Loader2, Save, Building2, Phone, FileText, Upload, Trash2, Sparkles, Palette, Image as ImageIcon, X, Scissors , Mail } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { zoneOptions } from "@shared/timeZones";
import { useLocation } from "wouter";
import { toast } from "sonner";

type Industry = "dental" | "legal" | "medical" | "realestate" | "restaurant" | "retail" | "other";

// Amazon Polly voices supported by Twilio <Say>. Indian-English voices included.
const VOICE_OPTIONS = [
  { value: "Polly.Joanna", label: "Joanna, Female, US English" },
  { value: "Polly.Matthew", label: "Matthew, Male, US English" },
  { value: "Polly.Kendra", label: "Kendra, Female, US English" },
  { value: "Polly.Joey", label: "Joey, Male, US English" },
  { value: "Polly.Amy", label: "Amy, Female, British English" },
  { value: "Polly.Brian", label: "Brian, Male, British English" },
  { value: "Polly.Aditi", label: "Aditi, Female, Indian English" },
  { value: "Polly.Raveena", label: "Raveena, Female, Indian English" },
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result);
      resolve(s.slice(s.indexOf(",") + 1)); // strip the "data:...;base64," prefix
    };
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

export default function SettingsPage() {
  const { isAuthenticated, loading } = useAuth();
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const fileRef = useRef<HTMLInputElement>(null);

  const business = trpc.business.getMine.useQuery(undefined, { enabled: isAuthenticated });
  const documents = trpc.business.listDocuments.useQuery(undefined, { enabled: !!business.data });

  const [form, setForm] = useState({
    name: "",
    industry: "other" as Industry,
    website: "",
    phone: "",
    email: "",
    address: "",
    // His business's time zone; "" when not set (Rule 4: nothing is scheduled or dated until it is).
    timezone: "",
    knowledgeBase: "",
    crewMemory: "",
    receptionistName: "",
    receptionistGreeting: "",
    receptionistVoice: "Polly.Joanna",
    humanHandoffPhone: "",
    // Brand Kit, used across every generated design/poster/menu
    logoUrl: "",
    brandColorPrimary: "",
    brandColorSecondary: "",
    brandStyleNotes: "",
    brandPhotos: [] as string[],
  });

  // Hydrate the form from the saved profile, but ONLY once. A background refetch of
  // business.getMine must not clobber unsaved edits (e.g. freshly enriched text that
  // hasn't been saved yet) by re-running setForm with the old DB values.
  const hydrated = useRef(false);
  useEffect(() => {
    if (business.data && !hydrated.current) {
      hydrated.current = true;
      setForm({
        name: business.data.name ?? "",
        industry: (business.data.industry as Industry) ?? "other",
        website: business.data.website ?? "",
        phone: business.data.phone ?? "",
        email: business.data.email ?? "",
        address: business.data.address ?? "",
        timezone: (business.data as { timezone?: string | null }).timezone ?? "",
        knowledgeBase: business.data.knowledgeBase ?? "",
        crewMemory: (business.data as any).crewMemory ?? "",
        receptionistName: business.data.receptionistName ?? "",
        receptionistGreeting: business.data.receptionistGreeting ?? "",
        receptionistVoice: business.data.receptionistVoice ?? "Polly.Joanna",
        humanHandoffPhone: business.data.humanHandoffPhone ?? "",
        logoUrl: (business.data as any).logoUrl ?? "",
        brandColorPrimary: (business.data as any).brandColorPrimary ?? "",
        brandColorSecondary: (business.data as any).brandColorSecondary ?? "",
        brandStyleNotes: (business.data as any).brandStyleNotes ?? "",
        brandPhotos: ((business.data as any).brandPhotos as string[]) ?? [],
      });
    }
  }, [business.data]);

  // ISO timestamp of an enrichment done in this session, persisted on Save.
  const [justEnrichedAt, setJustEnrichedAt] = useState<string | null>(null);

  // A NEW NAME AND HIS SITE'S ADDRESS (the owner, 10-25): the save returns the address the new name makes, offered, never applied.
  const [siteOffer, setSiteOffer] = useState<string | null>(null);
  const updateBusiness = trpc.business.update.useMutation({
    onSuccess: (d) => {
      setSiteOffer((d as { siteAddressOffer?: string | null } | null)?.siteAddressOffer ?? null);
      utils.business.getMine.invalidate();
      setJustEnrichedAt(null);
      toast.success("Business profile saved. Your AI crew is now up to date.");
    },
    onError: (e) => toast.error(e.message),
  });

  const enrichDescription = trpc.business.enrichDescription.useMutation({
    onSuccess: (d) => {
      setForm((f) => ({ ...f, knowledgeBase: d.description }));
      setJustEnrichedAt(d.enrichedAt);
      toast.success("Description enriched from your website, review it below, then click Save Profile.");
    },
    onError: (e) => toast.error(e.message),
  });

  const addDocument = trpc.business.addDocument.useMutation({
    onSuccess: (d) => {
      utils.business.listDocuments.invalidate();
      // Added. What it is, Claude reads and names in the background (the owner, 10-05: no rule
      // guesses a file's kind); a scan is said as a scan, from how little text was read.
      toast.success(d.reading.says ? `Added "${d.fileName}": ${d.reading.says}.` : `Added "${d.fileName}".`);
    },
    // A refusal is said once, by the picker below, with the file's name, in a message that stays (Bug 283: it was said twice, and both vanished).
  });

  const deleteDocument = trpc.business.deleteDocument.useMutation({
    onSuccess: () => utils.business.listDocuments.invalidate(),
    onError: (e) => toast.error(e.message),
  });

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = ""; // allow re-uploading the same file
    if (!file) return;
    // The same limit as everywhere else a document is added, and the file is named (Bug 266).
    if (file.size > MAX_DOCUMENT_MB * 1024 * 1024) {
      toast.error(`${file.name} was not added: ${overLimitWhy(file.size, MAX_DOCUMENT_MB, "a document")}.`, { duration: Infinity, closeButton: true });
      return;
    }
    try {
      const contentBase64 = await fileToBase64(file);
      await addDocument.mutateAsync({ fileName: file.name, mimeType: file.type || undefined, contentBase64 });
    } catch (err) {
      toast.error(`${file.name} was not added: ${notAddedWhy(err)}`, { duration: Infinity, closeButton: true });
    }
  };

  // ── Brand Kit image uploads (logo + photos) → public bucket → URL on the form ──
  const uploadImage = trpc.business.uploadImage.useMutation();
  const logoRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);

  const putImage = async (file: File): Promise<string> => {
    // parse-only: MIME type
    const isVid = file.type.startsWith("video/");
    // parse-only: MIME type
    if (!file.type.startsWith("image/") && !isVid) throw new Error("Please choose an image or video file.");
    const maxMb = isVid ? 50 : 8;
    if (file.size > maxMb * 1024 * 1024) throw new Error(`File is too large (max ${maxMb} MB).`);
    const contentBase64 = await fileToBase64(file);
    const { url } = await uploadImage.mutateAsync({ fileName: file.name, mimeType: file.type || undefined, contentBase64 });
    return url;
  };

  const onPickLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (logoRef.current) logoRef.current.value = "";
    if (!file) return;
    setUploadingLogo(true);
    try {
      const url = await putImage(file);
      setForm((f) => ({ ...f, logoUrl: url }));
      toast.success("Logo uploaded, click Save Profile to keep it.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadingLogo(false);
    }
  };

  const onPickPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (photoRef.current) photoRef.current.value = "";
    if (!files.length) return;
    setUploadingPhotos(true);
    try {
      let next = form.brandPhotos;
      for (const file of files) {
        const url = await putImage(file);
        next = [...next, url];
        setForm((f) => ({ ...f, brandPhotos: next }));
      }
      // Persist the media list IMMEDIATELY rather than leaving it staged behind
      // "Save Profile". The bytes are already in storage, so the upload has really
      // happened, and anything that reads the brand kit server-side (Trim, the
      // microsite hero, social images) checks the SAVED list. Leaving it staged meant
      // uploading a video and then being told "that video isn't in your Brand Kit"
      // when you tried to trim it, with the Save button hidden behind the dialog.
      // Text fields the owner is mid-edit are untouched; only the media list is sent.
      await updateBusiness.mutateAsync({ brandPhotos: next } as any);
      toast.success(`Saved to your Brand Kit, ${files.length > 1 ? `${files.length} items` : "1 item"} ready to use.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadingPhotos(false);
    }
  };

  // Persisted immediately, to stay symmetrical with upload, otherwise a removed item
  // would keep rendering on live microsites until the owner happened to hit Save Profile.
  const removePhoto = async (url: string) => {
    const next = form.brandPhotos.filter((p) => p !== url);
    setForm((f) => ({ ...f, brandPhotos: next }));
    try {
      await updateBusiness.mutateAsync({ brandPhotos: next } as any);
    } catch {
      setForm((f) => ({ ...f, brandPhotos: [...f.brandPhotos, url] })); // put it back on failure
      toast.error("Couldn't remove that, please try again.");
    }
  };

  // ── Video trimming (Brand Kit → Trim) ──────────────────────────────────────
  // Server-gated by MEDIA_CLIPPING_ENABLED; when it's off the config query says
  // so and no Trim affordance is rendered at all.
  const clipConfig = useClipConfig(isAuthenticated);
  const [clipSource, setClipSource] = useState<string | null>(null);
  const clippingOn = clipConfig.data?.enabled === true;

  // A finished clip is STAGED like an upload, it only reaches the business
  // record when the owner presses Save Profile (ClipEditor's toast says so).
  const onClipped = async (url: string) => {
    const next = [...form.brandPhotos, url];
    setForm((f) => ({ ...f, brandPhotos: next }));
    // Saved straight away, like an upload, a clip that exists in storage but not on
    // the record is invisible to everything that matters (and un-trimmable).
    await updateBusiness.mutateAsync({ brandPhotos: next } as any).catch(() => {
      toast.error("Clip made, but saving it to your Brand Kit failed, try Save Profile.");
    });
  };

  // Non-negotiable fields, must stay filled in.
  // parse-only: email / hex colour format
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());
  const requiredMissing =
    !form.name.trim() || !emailValid || !form.phone.trim() || !form.website.trim() || !form.knowledgeBase.trim();
  const enrichedAt = justEnrichedAt ?? business.data?.descriptionEnrichedAt ?? null;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // No business yet → send them through onboarding first.
  if (!business.isLoading && !business.data && isAuthenticated) {
    navigate("/onboarding");
    return null;
  }

  return (
    <DashboardLayout>
      <div className="max-w-2xl mx-auto w-full space-y-6">
        {/* Connecting the listing is account setup, so it leads Settings, it used to be
            buried in the Reviews tab of the Reputation page. */}
        <GmbConnectCard />
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Building2 className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold">Business Profile</h1>
            <p className="text-sm text-muted-foreground">
              These details are what your AI crew uses in every reply, campaign, and call. Keep them accurate.
            </p>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {business.isLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="name">Business Name *</Label>
                  <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Bright Smile Dental" />
                </div>

                <SiteAddressField
                  address={(business.data as { siteAddress?: string } | undefined)?.siteAddress ?? null}
                  slug={(business.data as { slug?: string } | undefined)?.slug ?? null}
                  open={!!(business.data as { siteOpen?: boolean } | undefined)?.siteOpen}
                  offer={siteOffer}
                  onDone={() => { setSiteOffer(null); utils.business.getMine.invalidate(); }}
                />

                <div className="space-y-2">
                  <Label>Industry *</Label>
                  <Select value={form.industry} onValueChange={(v) => setForm({ ...form, industry: v as Industry })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="restaurant">🍽️ Restaurant / Food Service</SelectItem>
                      <SelectItem value="retail">🛒 Retail Store</SelectItem>
                      <SelectItem value="dental">🦷 Dental Practice</SelectItem>
                      <SelectItem value="legal">⚖️ Law Firm</SelectItem>
                      <SelectItem value="medical">🩺 Medical Practice</SelectItem>
                      <SelectItem value="realestate">🏠 Real Estate</SelectItem>
                      <SelectItem value="other">🏢 Other Business</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="website">Website URL</Label>
                  <Input id="website" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://yourwebsite.com" />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="phone">Business Phone</Label>
                  <Input id="phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+1 (555) 000-0000" />
                  <p className="text-xs text-muted-foreground">
                    This is the number callers dial. When you forward it to your forwarding number, the receptionist
                    matches the call to this business by this number, so keep it exact.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="email">Business Email</Label>
                  <Input id="email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="hello@example.com" />
                  <p className="text-xs text-muted-foreground">
                    Customer replies to your emails go here (set as Reply-To). Emails are *sent* from the platform's verified
                    sender for deliverability, but show your business name and reply to this address.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="address">Address</Label>
                  <Input id="address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="123 Main St, Austin, TX 78701" />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="timezone">Time zone</Label>
                  <Select value={form.timezone || undefined} onValueChange={(v) => setForm({ ...form, timezone: v })}>
                    <SelectTrigger id="timezone"><SelectValue placeholder="Not set: pick your time zone" /></SelectTrigger>
                    <SelectContent>
                      {zoneOptions().map((z) => <SelectItem key={z.value} value={z.value}>{z.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {form.timezone ? "Every day and time it schedules or writes is in this zone." : "Not set yet. Nothing is scheduled or dated until you pick one."}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="kb">About Your Business <span className="text-muted-foreground font-normal">(hours, services, tone)</span></Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="bg-secondary shrink-0 h-8"
                      disabled={enrichDescription.isPending || !form.website.trim()}
                      title={!form.website.trim() ? "Add your website first" : "Pull facts from your website + uploaded docs"}
                      onClick={() => enrichDescription.mutate()}
                    >
                      {enrichDescription.isPending ? (
                        <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Enriching…</>
                      ) : (
                        <><Sparkles className="w-3.5 h-3.5 mr-1.5" /> Enrich from website</>
                      )}
                    </Button>
                  </div>
                  <Textarea
                    id="kb"
                    value={form.knowledgeBase}
                    onChange={(e) => setForm({ ...form, knowledgeBase: e.target.value })}
                    rows={5}
                    placeholder="e.g. Family dental practice in Austin, TX. We specialize in cosmetic dentistry and accept most insurance. Hours: Mon-Fri 8am-6pm. Friendly, reassuring tone."
                  />
                  <p className="text-xs text-muted-foreground">
                    Your crew uses this description in every reply, campaign, call, and page. <span className="text-muted-foreground/80">"Enrich" pulls only from your website + uploaded documents, it never invents services or claims. Review, then Save.</span>
                  </p>
                  {enrichedAt && (
                    <p className="text-xs text-emerald-500/90 flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      Enriched {new Date(enrichedAt).toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}
                    </p>
                  )}
                </div>

                {/* Crew memory, auto-captured learned facts, kept SEPARATE from the
                    description above so "Enrich from website" can never wipe them. */}
                <div className="space-y-2">
                  <Label htmlFor="crewMemory">What your crew has learned <span className="text-muted-foreground font-normal">, its memory</span></Label>
                  <Textarea
                    id="crewMemory"
                    value={form.crewMemory}
                    onChange={(e) => setForm({ ...form, crewMemory: e.target.value })}
                    rows={4}
                    placeholder="Nothing yet, your crew fills this in as you work together. e.g. 'Offers a full bar.'"
                  />
                  <p className="text-xs text-muted-foreground">
                    Facts your crew picks up while you work (from the assistant) land here automatically, and are used everywhere your description is. Edit or remove anything that's off. <span className="text-muted-foreground/80">Enriching the description above never touches this.</span>
                  </p>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Brand Kit, logo, colors, photos & style used across every generated design */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Palette className="w-4 h-4 text-fuchsia-400" /> Brand Kit
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <p className="text-sm text-muted-foreground">
              Set this once, your crew uses it for every flyer, poster, menu, and card it designs, so everything comes out on-brand.
            </p>

            {/* Logo */}
            <div className="space-y-2">
              <Label>Logo</Label>
              <div className="flex items-center gap-3">
                <div className="w-16 h-16 rounded-lg border border-border bg-secondary/50 flex items-center justify-center overflow-hidden shrink-0">
                  {form.logoUrl
                    ? <img src={form.logoUrl} alt="Logo" className="w-full h-full object-contain" />
                    : <ImageIcon className="w-5 h-5 text-muted-foreground/50" />}
                </div>
                <div className="flex items-center gap-2">
                  <input ref={logoRef} type="file" accept="image/*" className="hidden" onChange={onPickLogo} />
                  <Button variant="outline" size="sm" className="bg-secondary" disabled={uploadingLogo} onClick={() => logoRef.current?.click()}>
                    {uploadingLogo ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Uploading…</> : <><Upload className="w-3.5 h-3.5 mr-1.5" /> {form.logoUrl ? "Replace" : "Upload logo"}</>}
                  </Button>
                  {form.logoUrl && (
                    <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-red-400" onClick={() => setForm((f) => ({ ...f, logoUrl: "" }))}>Remove</Button>
                  )}
                </div>
              </div>
            </div>

            {/* Brand colors */}
            <div className="space-y-2">
              <Label>Brand colors</Label>
              <div className="flex flex-wrap gap-4">
                {([["brandColorPrimary", "Primary"], ["brandColorSecondary", "Secondary"]] as const).map(([key, label]) => (
                  <div key={key} className="flex items-center gap-2">
                    <input
                      type="color"
                      value={/* parse-only: hex colour format */ /^#[0-9a-fA-F]{6}$/.test(form[key]) ? form[key] : "#4f46e5"}
                      onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                      className="w-9 h-9 rounded-md border border-border bg-transparent cursor-pointer p-0.5"
                      title={label}
                    />
                    <div>
                      <p className="text-xs font-medium">{label}</p>
                      <Input
                        value={form[key]}
                        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                        placeholder="#4f46e5"
                        className="h-7 w-24 text-xs font-mono"
                      />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Used as the accent + support colors on your designs (instead of a random color each time).</p>
            </div>

            {/* Style / vibe */}
            <div className="space-y-2">
              <Label htmlFor="brandStyle">Style & vibe</Label>
              <Textarea
                id="brandStyle"
                value={form.brandStyleNotes}
                onChange={(e) => setForm({ ...form, brandStyleNotes: e.target.value })}
                rows={3}
                placeholder="e.g. Modern and energetic. Bold headlines, lots of white space. Real photos of members working out, no generic stock. Warm, motivating tone."
              />
              <p className="text-xs text-muted-foreground">Describe how you want your designs to look and feel. Your crew follows this for both layout and imagery.</p>
            </div>

            {/* Brand photos */}
            <div className="space-y-2">
              <Label>Brand photos &amp; video <span className="text-muted-foreground font-normal">(optional)</span></Label>
              <p className="text-xs text-muted-foreground">
                Upload real photos and videos (your space, team, products). Your crew uses them across content, and a video here becomes your microsite's hero background. Photos up to 8 MB, video up to 50 MB.
                {clippingOn && " Hover a video and hit the scissors to trim a short clip out of it."}
              </p>
              <div className="flex flex-wrap gap-2">
                {form.brandPhotos.map((url) => (
                  <div key={url} className="relative w-20 h-20 rounded-lg border border-border overflow-hidden group">
                    {isVideoUrl(url)
                      ? <video src={url} className="w-full h-full object-cover" muted playsInline preload="metadata" />
                      : <img src={url} alt="Brand" className="w-full h-full object-cover" />}
                    <button
                      onClick={() => removePhoto(url)}
                      className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                      title="Remove"
                    >
                      <X className="w-3 h-3" />
                    </button>
                    {/* Trim, videos only, and only when the server says clipping is on. */}
                    {clippingOn && isVideoUrl(url) && (
                      <button
                        onClick={() => setClipSource(url)}
                        className="absolute bottom-0.5 right-0.5 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                        title="Trim a clip from this video"
                      >
                        <Scissors className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
                <input ref={photoRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={onPickPhotos} />
                <button
                  onClick={() => photoRef.current?.click()}
                  disabled={uploadingPhotos}
                  className="w-20 h-20 rounded-lg border border-dashed border-border bg-secondary/40 hover:bg-secondary flex flex-col items-center justify-center text-muted-foreground text-xs gap-1"
                >
                  {uploadingPhotos ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Upload className="w-4 h-4" /> Add</>}
                </button>
              </div>

              {/* Trim dialog. The clip URL comes back staged, Save Profile persists it. */}
              <ClipEditor
                sourceUrl={clipSource}
                open={!!clipSource}
                onOpenChange={(o) => { if (!o) setClipSource(null); }}
                onClipped={onClipped}
                config={clipConfig.data}
              />
            </div>
          </CardContent>
        </Card>

        {/* Anchors: the first-run checklist links straight to these two cards. */}
        <div id="memory" className="scroll-mt-24"><MemoryCard /></div>

        <div id="voice" className="scroll-mt-24"><VoiceCard /></div>

        <div id="sending" className="scroll-mt-24"><SendingDomainCard /></div>

        {/* AI Receptionist persona */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Phone className="w-4 h-4 text-blue-400" /> AI Receptionist
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="recName">Receptionist Name</Label>
              <Input id="recName" value={form.receptionistName} onChange={(e) => setForm({ ...form, receptionistName: e.target.value })} placeholder="e.g. Maya" />
              <p className="text-xs text-muted-foreground">The name your AI gives callers. Leave blank for a neutral greeting.</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="recGreeting">Custom Greeting (optional)</Label>
              <Textarea
                id="recGreeting"
                value={form.receptionistGreeting}
                onChange={(e) => setForm({ ...form, receptionistGreeting: e.target.value })}
                rows={2}
                placeholder="Thanks for calling Bright Smile Dental, this is Maya, how can I help you today?"
              />
              <p className="text-xs text-muted-foreground">The first thing callers hear. Leave blank to auto-generate from your business name.</p>
            </div>

            <div className="space-y-2">
              <Label>Voice</Label>
              <Select value={form.receptionistVoice} onValueChange={(v) => setForm({ ...form, receptionistVoice: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {VOICE_OPTIONS.map((v) => (
                    <SelectItem key={v.value} value={v.value}>{v.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="handoff">Transfer-to-human number</Label>
              <Input id="handoff" value={form.humanHandoffPhone} onChange={(e) => setForm({ ...form, humanHandoffPhone: e.target.value })} placeholder="+1 (555) 000-0000" />
              <p className="text-xs text-muted-foreground">
                When a caller asks for a person or presses 0, the AI transfers the live call here.
                <span className="text-yellow-500"> Use a different line than your forwarded business number</span>, or the transfer will loop back to the AI.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Reference documents */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <FileText className="w-4 h-4 text-emerald-400" /> Reference Documents
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Upload PDFs or text files (price lists, service menus, FAQs, policies). Your AI crew, including the
              phone receptionist, reads these and answers callers from them. We extract and store the text only.
            </p>

            <input ref={fileRef} type="file" accept=".pdf,.txt,.md,.csv,.json,text/*,application/pdf" className="hidden" onChange={onPickFile} />
            <Button variant="outline" className="bg-secondary" disabled={addDocument.isPending} onClick={() => fileRef.current?.click()}>
              {addDocument.isPending ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Reading document...</>
              ) : (
                <><Upload className="w-4 h-4 mr-2" /> Upload document</>
              )}
            </Button>

            {documents.data && documents.data.some((d) => d.onKnowledgeShelf !== false) ? (
              <div className="space-y-2">
                {documents.data.filter((d) => d.onKnowledgeShelf !== false).map((d) => (
                  <div key={d.id} className="flex items-start justify-between gap-3 bg-secondary/50 border border-border rounded-lg p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{d.fileName}</p>
                      <p className="text-xs text-muted-foreground">
                        {d.charCount.toLocaleString()} chars · {new Date(d.createdAt).toLocaleDateString()}
                      </p>
                      {d.preview && <p className="text-xs text-muted-foreground/80 mt-1 line-clamp-2">{d.preview}</p>}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="shrink-0 text-muted-foreground hover:text-red-400"
                      disabled={deleteDocument.isPending}
                      onClick={() => deleteDocument.mutate({ id: d.id })}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No documents yet.</p>
            )}
          </CardContent>
        </Card>

        {requiredMissing && (
          <p className="text-xs text-yellow-500 text-center">
            Business name, email, phone, website, and description are all required.
          </p>
        )}
        <Button
          className="w-full h-11"
          disabled={requiredMissing || updateBusiness.isPending}
          onClick={() => updateBusiness.mutate({ ...form, timezone: form.timezone || undefined, ...(justEnrichedAt ? { descriptionEnrichedAt: justEnrichedAt } : {}) })}
        >
          {updateBusiness.isPending ? (
            <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Saving...</>
          ) : (
            <><Save className="w-4 h-4 mr-2" /> Save Profile</>
          )}
        </Button>
      </div>
    </DashboardLayout>
  );
}


// ─── Memory, what the owner TELLS us, as opposed to what they upload ──────────
// The documents are the knowledge base. These are the notes: "Marrick Law pays late",
// "this owner hates jargon", "never use the lobby photo". Every document consults them
// before it writes a word (server/notes.ts), which is exactly why they have to be
// visible and deletable here. A note nobody can correct silently changes everything.
function MemoryCard() {
  const utils = trpc.useUtils();
  const notes = trpc.notes.list.useQuery();
  const [draft, setDraft] = useState("");
  const [subject, setSubject] = useState("");
  const [editing, setEditing] = useState<{ id: number; body: string } | null>(null);

  const done = () => { utils.notes.list.invalidate(); };
  const add = trpc.notes.add.useMutation({
    onSuccess: (r) => {
      done();
      setDraft(""); setSubject("");
      toast.success(r.added ? "Noted" : "Already remembered");
    },
    onError: (e) => toast.error(e.message),
  });
  const edit = trpc.notes.edit.useMutation({
    onSuccess: () => { done(); setEditing(null); toast.success("Updated"); },
    onError: (e) => toast.error(e.message),
  });
  const forget = trpc.notes.forget.useMutation({
    onSuccess: () => { done(); toast.success("Forgotten"); },
    onError: (e) => toast.error(e.message),
  });

  const rows = notes.data ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Sparkles className="w-4 h-4" /> Memory
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          The things you tell your crew, which every document checks before it writes.
          Anything you say in chat lands here on its own. Correct or delete anything that
          stops being true.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-2">
          <Input
            className="flex-1"
            placeholder="e.g. Our regulars prefer text over email"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Input
            className="sm:w-52"
            placeholder="About what? (optional)"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
          <Button
            disabled={draft.trim().length < 3 || add.isPending}
            onClick={() => add.mutate({
              body: draft.trim(),
              subjectType: subject.trim() ? "property" : "business",
              subjectLabel: subject.trim() || null,
            })}
          >
            Remember
          </Button>
        </div>

        {rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Nothing remembered yet. Tell your crew something in chat and it appears here.
          </p>
        ) : (
          <div className="divide-y divide-border/60">
            {rows.map((n) => (
              <div key={n.id} className="py-2.5 flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  {editing?.id === n.id ? (
                    <div className="flex gap-2">
                      <Input
                        value={editing.body}
                        onChange={(e) => setEditing({ id: n.id, body: e.target.value })}
                        className="flex-1 h-8 text-sm"
                      />
                      <Button size="sm" className="h-8" onClick={() => edit.mutate({ id: n.id, body: editing.body })}>
                        Save
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8" onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm leading-snug">{n.body}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {n.subjectLabel ? `${n.subjectLabel} · ` : ""}
                        {n.source === "manual" ? "you added this" : n.source === "explicit" ? "you asked us to remember" : "heard in chat"}
                        {n.lastUsedAt ? "" : " · not used yet"}
                      </p>
                    </>
                  )}
                </div>
                {editing?.id !== n.id && (
                  <div className="flex gap-1 shrink-0">
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-xs"
                      onClick={() => setEditing({ id: n.id, body: n.body })}>
                      Edit
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground"
                      onClick={() => forget.mutate({ id: n.id })}>
                      Forget
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Voice, how the business SOUNDS (Brain B1; server/voiceProfile.ts) ─────────
// Self-contained: own query + mutations, so the main settings form stays untouched.
function VoiceCard() {
  const utils = trpc.useUtils();
  const profile = trpc.voice.get.useQuery();
  const regenerate = trpc.voice.regenerate.useMutation({
    onSuccess: () => { utils.voice.get.invalidate(); toast.success("Voice profile built from your real material"); },
    onError: (e) => toast.error(e.message),
  });
  const update = trpc.voice.update.useMutation({
    onSuccess: () => { utils.voice.get.invalidate(); toast.success("Voice saved"); },
    onError: (e) => toast.error(e.message),
  });

  const [draft, setDraft] = useState<null | { tone: string; phrasesUse: string; phrasesAvoid: string; audience: string; forbiddenClaims: string; signoff: string }>(null);
  const p = profile.data;

  const startEdit = () => p && setDraft({
    tone: p.tone.join(", "),
    phrasesUse: p.phrasesUse.join(", "),
    phrasesAvoid: p.phrasesAvoid.join(", "),
    audience: p.audience,
    forbiddenClaims: p.forbiddenClaims.join(", "),
    signoff: p.signoff,
  });
  const split = (v: string) => v.split(",").map(x => x.trim()).filter(Boolean);
  const saveEdit = () => {
    if (!draft) return;
    update.mutate({
      tone: split(draft.tone),
      phrasesUse: split(draft.phrasesUse),
      phrasesAvoid: split(draft.phrasesAvoid),
      audience: draft.audience.trim(),
      forbiddenClaims: split(draft.forbiddenClaims),
      signoff: draft.signoff.trim(),
    });
    setDraft(null);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-cyan-400" /> Voice
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          How your business sounds. Your crew writes every email, text, and post in this voice, and it learns a lesson each time you hand-edit a draft before approving it.
        </p>

        {profile.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>
        ) : !p ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">No voice profile yet. Build one from your website, notes, and the copy you've already approved.</p>
            <Button onClick={() => regenerate.mutate()} disabled={regenerate.isPending}>
              {regenerate.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Reading your material…</> : "Build my voice profile"}
            </Button>
          </div>
        ) : draft ? (
          <div className="space-y-3">
            {([
              ["Tone (comma-separated)", "tone"],
              ["Phrases that sound like you", "phrasesUse"],
              ["Phrases to avoid", "phrasesAvoid"],
              ["Who you're talking to", "audience"],
              ["Never claim", "forbiddenClaims"],
              ["Sign-off", "signoff"],
            ] as const).map(([label, key]) => (
              <div key={key} className="space-y-1.5">
                <Label>{label}</Label>
                <Input value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
              </div>
            ))}
            <div className="flex gap-2">
              <Button onClick={saveEdit} disabled={update.isPending}>{update.isPending ? "Saving…" : "Save voice"}</Button>
              <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {p.tone.map(t => (
                <span key={t} className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-foreground">{t}</span>
              ))}
            </div>
            {p.audience && <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Talking to:</span> {p.audience}</p>}
            {p.phrasesUse.length > 0 && <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Sounds like you:</span> {p.phrasesUse.join(" · ")}</p>}
            {p.phrasesAvoid.length > 0 && <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Never sounds like you:</span> {p.phrasesAvoid.join(" · ")}</p>}
            {p.forbiddenClaims.length > 0 && <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Never claim:</span> {p.forbiddenClaims.join(" · ")}</p>}
            {p.signoff && <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Sign-off:</span> {p.signoff}</p>}
            {p.lessons.length > 0 && (
              <div className="rounded-lg bg-secondary/40 p-3 space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Lessons from your edits</p>
                {p.lessons.map((l, i) => (
                  <div key={i} className="flex items-start justify-between gap-2 text-sm text-muted-foreground">
                    <span>• {l}</span>
                    <button
                      className="text-muted-foreground/60 hover:text-destructive shrink-0"
                      title="Forget this lesson"
                      onClick={() => update.mutate({ lessons: p.lessons.filter((_, j) => j !== i) })}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={startEdit}>Edit</Button>
              <Button variant="ghost" onClick={() => regenerate.mutate()} disabled={regenerate.isPending}>
                {regenerate.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Rebuilding…</> : "Rebuild from my material"}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Sending domain, mail that leaves as the business, not as us ──────────────
function SendingDomainCard() {
  const utils = trpc.useUtils();
  const domain = trpc.sending.get.useQuery();
  const add = trpc.sending.add.useMutation({
    onSuccess: () => { utils.sending.get.invalidate(); toast.success("Domain added. Now add the DNS records below."); },
    onError: (e) => toast.error(e.message),
  });
  const check = trpc.sending.check.useMutation({
    onSuccess: (d) => {
      utils.sending.get.invalidate();
      if (d?.status === "verified") toast.success("Verified. Your crew now sends as you.");
      else toast("DNS hasn't propagated yet. It can take up to an hour.");
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = trpc.sending.remove.useMutation({
    onSuccess: () => { utils.sending.get.invalidate(); toast.success("Removed"); },
  });

  const [domainInput, setDomainInput] = useState("");
  const [fromEmail, setFromEmail] = useState("");
  const d = domain.data;

  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).then(() => toast.success("Copied"), () => {});
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Mail className="w-4 h-4 text-emerald-400" /> Send from your own domain
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Emails your crew sends should arrive from you, not from us. Verify your domain once and every campaign, follow-up and document goes out from your own address.
        </p>

        {domain.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>
        ) : !d ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Your domain</Label>
              <Input placeholder="yourbusiness.com" value={domainInput} onChange={(e) => setDomainInput(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Send from</Label>
              <Input placeholder="hello@example.com" value={fromEmail} onChange={(e) => setFromEmail(e.target.value)} />
            </div>
            <Button
              onClick={() => add.mutate({ domain: domainInput.trim(), fromEmail: fromEmail.trim() })}
              disabled={add.isPending || !domainInput.trim() || !fromEmail.trim()}
            >
              {add.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Setting up…</> : "Add my domain"}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="font-medium text-foreground">{d.domain}</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${
                  d.status === "verified" ? "bg-emerald-500/15 text-emerald-400"
                  : d.status === "failed" ? "bg-destructive/15 text-destructive"
                  : "bg-amber-500/15 text-amber-400"}`}
              >
                {d.status === "verified" ? "Verified" : d.status === "failed" ? "Failed" : "Awaiting DNS"}
              </span>
            </div>
            {d.fromEmail && (
              <p className="text-sm text-muted-foreground">
                Sending as <span className="text-foreground">{d.fromName ? `${d.fromName} <${d.fromEmail}>` : d.fromEmail}</span>
              </p>
            )}

            {d.status !== "verified" && d.records.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  Add these records at whoever manages your domain (GoDaddy, Cloudflare, your IT person). We check every 15 minutes and tell you the moment it is live; press Check to look right now. DNS can take up to an hour.
                </p>
                <div className="space-y-2">
                  {d.records.map((r: any, i: number) => (
                    <div key={i} className="rounded-lg border border-border bg-secondary/40 p-3 text-xs font-mono space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">{String(r.type)}</span>
                        <button className="text-primary hover:underline font-sans" onClick={() => copy(String(r.value ?? ""))}>Copy value</button>
                      </div>
                      <div><span className="text-muted-foreground">name </span>{String(r.name ?? "")}</div>
                      <div className="break-all"><span className="text-muted-foreground">value </span>{String(r.value ?? "")}</div>
                      {r.priority != null && <div><span className="text-muted-foreground">priority </span>{String(r.priority)}</div>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-2">
              {d.status !== "verified" && (
                <Button onClick={() => check.mutate()} disabled={check.isPending}>
                  {check.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Checking…</> : "Check DNS"}
                </Button>
              )}
              <Button variant="ghost" onClick={() => remove.mutate({ id: d.id })}>Remove</Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * HIS SITE'S ADDRESS (the owner, 10-25: readable addresses, sitePublic.ts): /<words>/, his to change; the one before keeps working
 * and sends visitors to the new one. After a new business name, the address that name makes is offered here, never applied.
 */
function SiteAddressField({ address, slug, open, offer, onDone }: { address: string | null; slug: string | null; open: boolean; offer: string | null; onDone: () => void }) {
  const [words, setWords] = useState("");
  const set = trpc.business.setSiteAddress.useMutation({
    onSuccess: (r) => { if (r.ok) { toast.success(r.said); setWords(""); onDone(); } else toast.error(r.said); },
    onError: (e) => toast.error(e.message),
  });
  if (!address || !slug) return null;
  const origin = address.slice(0, address.length - slug.length);
  return (
    <div className="space-y-2">
      <Label htmlFor="siteSlug">Site address</Label>
      <p className="text-[13px] text-muted-foreground">
        <span className="select-all font-medium text-foreground">{address}</span> · {open ? "public" : "not public yet: it goes public when you publish your website or put something on your page"}
      </p>
      {offer ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-[13px]">
          <span>Your business name changed. Change your site address to <b>{origin}{offer}</b>? {origin}{slug} keeps working and sends visitors there.</span>
          <Button size="sm" disabled={set.isPending} onClick={() => set.mutate({ slug: offer })}>Change it</Button>
          <Button size="sm" variant="ghost" onClick={onDone}>Keep {slug}</Button>
        </div>
      ) : null}
      <div className="flex gap-2">
        <Input id="siteSlug" value={words} onChange={(e) => setWords(e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-"))} placeholder={slug} /* parse-only: the characters an address may hold */ />
        <Button type="button" variant="outline" disabled={!words || set.isPending} onClick={() => set.mutate({ slug: words.replace(/^-+|-+$/g, "") /* parse-only: hyphens at the ends */ })}>
          {set.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Change address"}
        </Button>
      </div>
    </div>
  );
}
