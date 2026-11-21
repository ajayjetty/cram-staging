import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { toast } from "sonner";
import { Car, Loader2, Wrench, AlertTriangle, Clock, Send, Plus, Gauge, DollarSign, ClipboardCheck, Check, User, Phone, Mail, MessageSquare, X, ClipboardList } from "lucide-react";

const SERVICE_STATUS_STYLE: Record<string, string> = {
  completed: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  recommended: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  declined: "bg-rose-500/15 text-rose-400 border-rose-500/30",
};

// Inline "what will be sent" preview for the Follow-up / Remind actions: shows the
// recipient, the channel, and the exact editable message BEFORE anything is drafted.
type PreviewState = {
  kind: "winback" | "remind"; refId: number; loading?: boolean;
  recipient?: { name: string | null; phone: string | null; email: string | null };
  vehicleLabel?: string;
  channel: "email" | "sms";
  emailSubject: string; emailBody: string; smsMessage: string;
};

function FollowupPreview({ preview, setPreview, onSend, sending }: {
  preview: PreviewState; setPreview: (p: PreviewState | null) => void; onSend: () => void; sending: boolean;
}) {
  if (preview.loading) return (
    <div className="mt-2 rounded-lg border border-primary/30 bg-primary/[0.04] p-3 text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Building preview…</div>
  );
  const isEmail = preview.channel === "email";
  const firstName = preview.recipient?.name?.split(" ")[0] || "the customer";
  const noEmail = !preview.recipient?.email;
  const noPhone = !preview.recipient?.phone;
  const cantSend = isEmail ? noEmail : noPhone;
  const bodyEmpty = isEmail ? !preview.emailBody.trim() : !preview.smsMessage.trim();
  return (
    <div className="mt-2 rounded-lg border border-primary/30 bg-primary/[0.04] p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold flex items-center gap-1.5"><MessageSquare className="w-3.5 h-3.5 text-primary" /> {preview.kind === "winback" ? "Win-back follow-up" : "Service reminder"}</div>
        <div className="flex items-center gap-1.5">
          <div className="flex rounded-full border border-border overflow-hidden text-[10px]">
            <button onClick={() => setPreview({ ...preview, channel: "email" })} className={`px-2 py-0.5 inline-flex items-center gap-1 ${isEmail ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}><Mail className="w-3 h-3" /> Email</button>
            <button onClick={() => setPreview({ ...preview, channel: "sms" })} className={`px-2 py-0.5 inline-flex items-center gap-1 ${!isEmail ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}><MessageSquare className="w-3 h-3" /> SMS</button>
          </div>
          <button onClick={() => setPreview(null)} className="text-muted-foreground hover:text-foreground"><X className="w-3.5 h-3.5" /></button>
        </div>
      </div>
      <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex items-center gap-1"><User className="w-3 h-3" /> {preview.recipient?.name || "No customer linked"}</span>
        {isEmail
          ? <span className={`flex items-center gap-1 ${noEmail ? "text-rose-400" : ""}`}><Mail className="w-3 h-3" /> {preview.recipient?.email || "no email on file"}</span>
          : <span className={`flex items-center gap-1 ${noPhone ? "text-rose-400" : ""}`}><Phone className="w-3 h-3" /> {preview.recipient?.phone || "no phone on file"}</span>}
        {preview.vehicleLabel && <span className="flex items-center gap-1"><Car className="w-3 h-3" /> {preview.vehicleLabel}</span>}
      </div>
      {isEmail ? (
        <>
          <Input value={preview.emailSubject} onChange={(e) => setPreview({ ...preview, emailSubject: e.target.value })} placeholder="Subject" className="h-8 text-xs" />
          <Textarea value={preview.emailBody} onChange={(e) => setPreview({ ...preview, emailBody: e.target.value })} className="text-xs min-h-[128px]" />
        </>
      ) : (
        <Textarea value={preview.smsMessage} onChange={(e) => setPreview({ ...preview, smsMessage: e.target.value })} className="text-xs min-h-[84px]" />
      )}
      {cantSend && <div className="text-[11px] text-rose-400 flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> No {isEmail ? "email" : "phone number"} on file, add one on this customer in Contacts first{!isEmail && preview.recipient?.email ? ", or switch to Email" : ""}.</div>}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[11px] text-muted-foreground">{isEmail ? "Emails" : "Texts"} {firstName} directly, this is exactly what goes out. No Marketer queue.</span>
        <div className="flex gap-2 ml-auto">
          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setPreview(null)}>Cancel</Button>
          <Button size="sm" className="h-7 text-xs" disabled={sending || cantSend || bodyEmpty} onClick={onSend}><Send className="w-3.5 h-3.5 mr-1" /> {isEmail ? `Email ${firstName}` : `Text ${firstName}`}</Button>
        </div>
      </div>
    </div>
  );
}

// Per-vehicle service log: record what was done / recommended / declined, and see
// the history. A "declined" entry drops straight into Win-back; "completed" resets
// the maintenance clock so predictions recalc.
function ServiceLogPanel({ vehicleId, onChanged }: { vehicleId: number; onChanged: () => void }) {
  const history = trpc.auto.history.useQuery({ vehicleId });
  const [form, setForm] = useState<{ service: string; status: "completed" | "recommended" | "declined"; price: string }>({ service: "", status: "declined", price: "" });
  const add = trpc.auto.addService.useMutation({
    onSuccess: () => {
      setForm({ service: "", status: "declined", price: "" });
      history.refetch();
      onChanged();
      toast.success(form.status === "declined" ? "Logged, added to Win-back" : form.status === "completed" ? "Logged, predictions updated" : "Service recommendation logged");
    },
    onError: (e) => toast.error(e.message),
  });
  const rows = history.data ?? [];
  return (
    <div className="mt-3 rounded-lg border border-border bg-background p-3 space-y-3">
      <div className="text-xs font-semibold flex items-center gap-1.5"><ClipboardList className="w-3.5 h-3.5 text-primary" /> Service log</div>

      {/* Add a service record */}
      <div className="flex items-center gap-2 flex-wrap">
        <Input value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })} placeholder="Service (e.g. Front brake pads)" className="flex-1 min-w-[150px] h-8 text-xs" />
        <div className="flex gap-1">
          {(["completed", "recommended", "declined"] as const).map((s) => (
            <button key={s} onClick={() => setForm({ ...form, status: s })} className={`text-[10px] px-2 py-1 rounded-full border capitalize ${form.status === s ? SERVICE_STATUS_STYLE[s] + " ring-1 ring-current" : "border-border text-muted-foreground"}`}>{s}</button>
          ))}
        </div>
        <Input value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="$" className="w-16 h-8 text-xs" />
        <Button size="sm" className="h-8 text-xs" disabled={!form.service.trim() || add.isPending} onClick={() => add.mutate({ vehicleId, service: form.service.trim(), status: form.status, price: form.price ? +form.price : undefined })}>
          {add.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Plus className="w-3.5 h-3.5 mr-1" /> Log</>}
        </Button>
      </div>
      {form.status === "declined" && <p className="text-[11px] text-muted-foreground -mt-1">Declined jobs show up in the Win-back list for a follow-up later.</p>}

      {/* History */}
      {history.isLoading ? (
        <div className="text-xs text-muted-foreground flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading history…</div>
      ) : rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">No service records yet, log the first one above.</p>
      ) : (
        <div className="divide-y divide-border">
          {rows.map((r: any) => (
            <div key={r.id} className="flex items-center gap-2 py-1.5 text-xs">
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full border capitalize shrink-0 ${SERVICE_STATUS_STYLE[r.status] ?? "border-border text-muted-foreground"}`}>{r.status}</span>
              <span className="font-medium">{r.service}</span>
              {r.price ? <span className="text-muted-foreground">${r.price}</span> : null}
              <span className="text-muted-foreground ml-auto shrink-0">{r.performedAt ? new Date(r.performedAt).toLocaleDateString() : ""}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const STATUS_STYLE: Record<string, string> = {
  overdue: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  due_soon: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  upcoming: "bg-white/[0.04] text-muted-foreground border-border",
};

export default function GaragePage() {
  const { isAuthenticated } = useAuth();
  const utils = trpc.useUtils();
  const status = trpc.auto.status.useQuery(undefined, { enabled: isAuthenticated });
  const vehicles = trpc.auto.vehicles.useQuery(undefined, { enabled: isAuthenticated && !!status.data?.supported });

  const [form, setForm] = useState({ year: "", make: "", model: "", plate: "", mileage: "" });
  // Owner selection: pick "existing" (choose from the dropdown) or "new" (add inline
  // → also saved to Contacts). "" = neither chosen yet → vehicle added with no owner.
  const [ownerMode, setOwnerMode] = useState<"" | "existing" | "new">("");
  const [ownerId, setOwnerId] = useState<string>("");
  const [newCust, setNewCust] = useState({ name: "", email: "", phone: "" });
  const customers = trpc.auto.customers.useQuery(undefined, { enabled: isAuthenticated && !!status.data?.supported });
  const add = trpc.auto.addVehicle.useMutation({
    onSuccess: () => {
      setForm({ year: "", make: "", model: "", plate: "", mileage: "" });
      setOwnerMode(""); setOwnerId(""); setNewCust({ name: "", email: "", phone: "" });
      utils.auto.vehicles.invalidate(); utils.auto.customers.invalidate();
      toast.success("Vehicle added, predictions ready");
    },
    onError: (e) => toast.error(e.message),
  });
  function submitVehicle() {
    add.mutate({
      year: form.year ? +form.year : undefined, make: form.make, model: form.model,
      plate: form.plate || undefined, mileage: form.mileage ? +form.mileage : undefined,
      ...(ownerMode === "new"
        ? { newCustomer: { name: newCust.name.trim(), email: newCust.email.trim() || undefined, phone: newCust.phone.trim() || undefined } }
        : ownerMode === "existing" && ownerId ? { customerId: +ownerId } : {}),
    });
  }
  const vehicleReady = !!form.make.trim() && !!form.model.trim() && (ownerMode !== "new" || !!newCust.name.trim());
  const draft = trpc.auto.sendReminder.useMutation({
    onSuccess: (r: any) => { utils.auto.vehicles.invalidate(); setPreview(null); r.sent ? toast.success(r.note) : toast(r.note ?? "Saved"); },
    onError: (e) => toast.error(e.message),
  });
  const setMiles = trpc.auto.updateMileage.useMutation({ onSuccess: () => utils.auto.vehicles.invalidate() });
  const [editMiles, setEditMiles] = useState<Record<number, string>>({});
  const [serviceLogFor, setServiceLogFor] = useState<number | null>(null);

  // Follow-up / Remind preview (recipient + editable message shown before drafting).
  const [preview, setPreview] = useState<PreviewState | null>(null);
  async function openPreview(kind: "winback" | "remind", refId: number) {
    setPreview({ kind, refId, loading: true, channel: "email", emailSubject: "", emailBody: "", smsMessage: "" });
    try {
      const data: any = kind === "winback"
        ? await utils.auto.previewWinback.fetch({ serviceId: refId })
        : await utils.auto.previewReminder.fetch({ vehicleId: refId });
      setPreview({
        kind, refId, recipient: data.recipient, vehicleLabel: data.vehicleLabel,
        channel: data.defaultChannel, emailSubject: data.email.subject, emailBody: data.email.body, smsMessage: data.sms.message,
      });
    } catch (e: any) { toast.error(e?.message || "Couldn't build preview"); setPreview(null); }
  }
  function sendPreview() {
    if (!preview) return;
    const isEmail = preview.channel === "email";
    const common = isEmail
      ? { channel: "email" as const, subject: preview.emailSubject, content: preview.emailBody }
      : { channel: "sms" as const, content: preview.smsMessage };
    if (preview.kind === "winback") winback.mutate({ serviceId: preview.refId, ...common });
    else draft.mutate({ vehicleId: preview.refId, ...common });
  }

  // VIN decode
  const [vin, setVin] = useState("");
  const decode = trpc.auto.decodeVin.useMutation({
    onSuccess: (d: any) => { setForm((f) => ({ ...f, year: d.year ? String(d.year) : f.year, make: d.make || f.make, model: d.model || f.model })); toast.success(`Decoded: ${[d.year, d.make, d.model].filter(Boolean).join(" ")}`); },
    onError: (e) => toast.error(e.message),
  });

  // Declined-job win-back
  const declined = trpc.auto.declined.useQuery(undefined, { enabled: isAuthenticated && !!status.data?.supported });
  const winback = trpc.auto.sendWinback.useMutation({ onSuccess: (r: any) => { setPreview(null); r.sent ? toast.success(r.note) : toast(r.note ?? "Saved"); }, onError: (e) => toast.error(e.message) });

  // Digital inspection builder
  const AREAS = ["Front brakes", "Rear brakes", "Tires", "Battery", "Engine oil", "Fluids", "Lights", "Belts & hoses", "Suspension", "Air filter"];
  const [inspectFor, setInspectFor] = useState<number | null>(null);
  const [inspItems, setInspItems] = useState<Record<string, { condition: string; note: string; price: string }>>({});
  const [inspLink, setInspLink] = useState<string | null>(null);
  const createInsp = trpc.auto.createInspection.useMutation({
    onSuccess: (r: any) => { setInspLink(r.link); toast.success("Digital inspection ready to share"); },
    onError: (e) => toast.error(e.message),
  });
  function openInspect(vid: number) { setInspectFor(inspectFor === vid ? null : vid); setInspLink(null); setInspItems(Object.fromEntries(AREAS.map((a) => [a, { condition: "good", note: "", price: "" }]))); }
  function submitInspect(vid: number) {
    const items = AREAS.map((a) => ({ area: a, condition: (inspItems[a]?.condition ?? "good") as any, techNote: inspItems[a]?.note || undefined, price: inspItems[a]?.price ? +inspItems[a].price : undefined }));
    createInsp.mutate({ vehicleId: vid, items });
  }

  if (status.isLoading) return <DashboardLayout><div className="p-10 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto text-primary" /></div></DashboardLayout>;
  if (!status.data?.supported) {
    return (
      <DashboardLayout>
        <div className="max-w-2xl mx-auto px-6 py-16 text-center">
          <Car className="w-10 h-10 text-muted-foreground/40 mx-auto mb-3" />
          <h1 className="font-display text-2xl font-bold mb-2">The Garage is for auto businesses</h1>
          <p className="text-muted-foreground text-sm">The vehicle-aware CRM + predictive service tools unlock for auto repair, tire, detailing, body, and dealership businesses.</p>
        </div>
      </DashboardLayout>
    );
  }

  const list = vehicles.data ?? [];
  const overdueCount = list.filter((v: any) => v.overdue > 0).length;
  const dueSoonCount = list.filter((v: any) => v.overdue === 0 && v.dueSoon > 0).length;

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2"><Car className="w-6 h-6 text-primary" /> Garage</h1>
          <p className="text-muted-foreground text-sm mt-1">Every vehicle, and what it needs next. AI predicts due service from mileage + time, turning your customer list into a booked calendar.</p>
        </div>

        {/* KPI row */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-border bg-card p-3"><div className="text-2xl font-bold">{list.length}</div><div className="text-xs text-muted-foreground flex items-center gap-1"><Car className="w-3.5 h-3.5" /> vehicles</div></div>
          <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3"><div className="text-2xl font-bold text-rose-400">{overdueCount}</div><div className="text-xs text-muted-foreground flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> overdue service</div></div>
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3"><div className="text-2xl font-bold text-amber-400">{dueSoonCount}</div><div className="text-xs text-muted-foreground flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> due soon</div></div>
        </div>

        {/* Win-back: declined jobs */}
        {(declined.data?.length ?? 0) > 0 && (
          <div className="rounded-xl border border-primary/25 bg-primary/[0.04] p-4">
            <h2 className="font-semibold flex items-center gap-2 mb-1"><DollarSign className="w-4 h-4 text-primary" /> Win-back, declined repairs <span className="text-xs font-normal text-muted-foreground">({declined.data!.length})</span></h2>
            <p className="text-xs text-muted-foreground mb-3">The highest-ROI list in the shop: repairs customers put off. One tap drafts a personalized follow-up. Newest first.</p>
            <div className="space-y-2 max-h-[26rem] overflow-y-auto pr-1">
              {declined.data!.map((d: any) => (
                <div key={d.id}>
                  <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-2.5 text-sm flex-wrap">
                    <span className="font-medium">{d.service}</span>
                    {d.price ? <span className="text-muted-foreground">${d.price}</span> : null}
                    <span className="text-xs text-muted-foreground">{d.ownerName ? `${d.ownerName} · ` : ""}{d.vehicle?.label}{d.monthsAgo ? ` · declined ${d.monthsAgo} mo ago` : ""}</span>
                    <Button size="sm" variant={preview?.kind === "winback" && preview.refId === d.id ? "secondary" : "outline"} className="ml-auto h-7 text-xs" onClick={() => (preview?.kind === "winback" && preview.refId === d.id ? setPreview(null) : openPreview("winback", d.id))}><Send className="w-3.5 h-3.5 mr-1" /> Follow up</Button>
                  </div>
                  {preview?.kind === "winback" && preview.refId === d.id && (
                    <FollowupPreview preview={preview} setPreview={setPreview} onSend={sendPreview} sending={winback.isPending} />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Add vehicle */}
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold flex items-center gap-2 mb-3"><Plus className="w-4 h-4 text-primary" /> Add a vehicle</h2>
          <div className="flex gap-2 mb-2">
            <Input placeholder="VIN (auto-fills year/make/model)" value={vin} onChange={(e) => setVin(e.target.value)} />
            <Button variant="outline" disabled={vin.trim().length < 11 || decode.isPending} onClick={() => decode.mutate({ vin: vin.trim() })}>{decode.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Decode VIN"}</Button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <Input placeholder="Year" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} />
            <Input placeholder="Make" value={form.make} onChange={(e) => setForm({ ...form, make: e.target.value })} />
            <Input placeholder="Model" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
            <Input placeholder="Plate" value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value })} />
            <Input placeholder="Mileage" value={form.mileage} onChange={(e) => setForm({ ...form, mileage: e.target.value })} />
          </div>

          {/* Owner, pick an existing customer or add a new one (saved to Contacts).
              An owner (with email/phone) is what makes Remind / Win-back reachable. */}
          <div className="mt-3 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-muted-foreground flex items-center gap-1"><User className="w-3.5 h-3.5" /> Owner</span>
              <button type="button" onClick={() => { setOwnerMode(ownerMode === "existing" ? "" : "existing"); }}
                className={`text-xs px-3 py-1.5 rounded-md border transition-colors ${ownerMode === "existing" ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>Existing customer</button>
              <button type="button" onClick={() => { setOwnerMode(ownerMode === "new" ? "" : "new"); }}
                className={`text-xs px-3 py-1.5 rounded-md border transition-colors inline-flex items-center gap-1 ${ownerMode === "new" ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}><Plus className="w-3 h-3" /> New customer</button>
            </div>

            {ownerMode === "existing" && (
              <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="h-9 w-full sm:max-w-md rounded-md border border-border bg-background px-2 text-sm">
                <option value="">Select a customer…</option>
                {(customers.data ?? []).map((c: any) => <option key={c.id} value={String(c.id)}>{c.name}{c.email ? ` · ${c.email}` : ""}</option>)}
              </select>
            )}

            {ownerMode === "new" && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <Input placeholder="Customer name *" value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} />
                  <Input placeholder="Email" value={newCust.email} onChange={(e) => setNewCust({ ...newCust, email: e.target.value })} />
                  <Input placeholder="Phone" value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} />
                </div>
                <p className="text-[11px] text-muted-foreground">Saved to your <span className="text-foreground">Contacts</span> automatically, you'll know this customer from now on.</p>
              </div>
            )}
          </div>

          <div className="flex justify-end mt-2">
            <Button disabled={!vehicleReady || add.isPending} onClick={submitVehicle}>
              {add.isPending ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Plus className="w-4 h-4 mr-1.5" />} Add & predict
            </Button>
          </div>
        </div>

        {/* Vehicle list, overdue first (the day's call list) */}
        {vehicles.isLoading ? <div className="p-8 text-center text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></div>
          : list.length === 0 ? <div className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground text-sm">No vehicles yet, add one above.</div>
          : (
          <div className="space-y-3">
            {list.map((v: any) => (
              <div key={v.id} className={`rounded-xl border bg-card p-4 ${v.overdue > 0 ? "border-rose-500/30" : v.dueSoon > 0 ? "border-amber-500/25" : "border-border"}`}>
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="font-semibold">{[v.year, v.make, v.model].filter(Boolean).join(" ")}</div>
                    <div className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                      {v.ownerName && <span>{v.ownerName}</span>}
                      {v.plate && <span className="rounded bg-muted px-1.5 py-0.5">{v.plate}</span>}
                      {v.color && <span>{v.color}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1 text-xs text-muted-foreground"><Gauge className="w-3.5 h-3.5" />
                      <input value={editMiles[v.id] ?? (v.mileage ?? "")} onChange={(e) => setEditMiles((m) => ({ ...m, [v.id]: e.target.value }))} onBlur={() => { const val = editMiles[v.id]; if (val && +val !== v.mileage) setMiles.mutate({ id: v.id, mileage: +val }); }} className="w-20 bg-background border border-border rounded px-1.5 py-0.5 text-right" /> mi
                    </div>
                    <Button size="sm" variant={preview?.kind === "remind" && preview.refId === v.id ? "secondary" : "outline"} onClick={() => (preview?.kind === "remind" && preview.refId === v.id ? setPreview(null) : openPreview("remind", v.id))}><Send className="w-3.5 h-3.5 mr-1" /> Remind</Button>
                    <Button size="sm" variant={serviceLogFor === v.id ? "secondary" : "outline"} onClick={() => setServiceLogFor(serviceLogFor === v.id ? null : v.id)}><ClipboardList className="w-3.5 h-3.5 mr-1" /> Log</Button>
                    <Button size="sm" variant="outline" onClick={() => openInspect(v.id)}><ClipboardCheck className="w-3.5 h-3.5 mr-1" /> Inspect</Button>
                  </div>
                </div>
                {/* Predicted services */}
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {v.predictions.length === 0 ? <span className="text-xs text-muted-foreground">Up to date, nothing due.</span>
                    : v.predictions.map((p: any, i: number) => (
                      <span key={i} className={`text-[11px] rounded-full border px-2 py-1 inline-flex items-center gap-1 ${STATUS_STYLE[p.status]}`}>
                        <Wrench className="w-3 h-3" /> {p.service} <span className="opacity-70">· {p.detail}</span>
                      </span>
                    ))}
                </div>

                {/* Inline "what gets sent" preview for the Remind action */}
                {preview?.kind === "remind" && preview.refId === v.id && (
                  <FollowupPreview preview={preview} setPreview={setPreview} onSend={sendPreview} sending={draft.isPending} />
                )}

                {/* Service log, record completed / recommended / declined + history */}
                {serviceLogFor === v.id && (
                  <ServiceLogPanel vehicleId={v.id} onChanged={() => { utils.auto.vehicles.invalidate(); utils.auto.declined.invalidate(); }} />
                )}

                {/* Inline digital-inspection builder */}
                {inspectFor === v.id && (
                  <div className="mt-3 rounded-lg border border-border bg-background p-3">
                    <div className="text-xs font-semibold mb-2 flex items-center gap-1.5"><ClipboardCheck className="w-3.5 h-3.5 text-primary" /> Digital inspection, mark each area, AI writes the customer report</div>
                    {inspLink ? (
                      <div className="space-y-2">
                        <div className="text-sm text-emerald-500 flex items-center gap-1.5"><Check className="w-4 h-4" /> Inspection ready to share with the customer.</div>
                        <div className="flex gap-2">
                          <div className="flex-1 rounded-md border border-border bg-card px-3 py-2 text-xs truncate font-mono">{inspLink}</div>
                          <button onClick={() => { navigator.clipboard?.writeText(inspLink!); toast.success("Link copied"); }} className="rounded-md border border-border px-2.5 text-xs">Copy</button>
                          <a href={inspLink} target="_blank" rel="noreferrer" className="rounded-md border border-border px-2.5 text-xs inline-flex items-center">Open</a>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="space-y-1.5">
                          {AREAS.map((a) => {
                            const it = inspItems[a] ?? { condition: "good", note: "", price: "" };
                            return (
                              <div key={a} className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs w-28 shrink-0">{a}</span>
                                <div className="flex gap-1">
                                  {(["good", "attention", "urgent"] as const).map((c) => (
                                    <button key={c} onClick={() => setInspItems((m) => ({ ...m, [a]: { ...it, condition: c } }))} className={`text-[10px] px-2 py-0.5 rounded-full border capitalize ${it.condition === c ? STATUS_STYLE[c === "good" ? "upcoming" : c === "attention" ? "due_soon" : "overdue"] + " ring-1 ring-current" : "border-border text-muted-foreground"}`}>{c}</button>
                                  ))}
                                </div>
                                {it.condition !== "good" && (
                                  <>
                                    <input value={it.note} onChange={(e) => setInspItems((m) => ({ ...m, [a]: { ...it, note: e.target.value } }))} placeholder="note (optional)" className="flex-1 min-w-[120px] bg-card border border-border rounded px-2 py-1 text-xs" />
                                    <input value={it.price} onChange={(e) => setInspItems((m) => ({ ...m, [a]: { ...it, price: e.target.value } }))} placeholder="$" className="w-16 bg-card border border-border rounded px-2 py-1 text-xs" />
                                  </>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        <div className="flex justify-end mt-2">
                          <Button size="sm" disabled={createInsp.isPending} onClick={() => submitInspect(v.id)}>{createInsp.isPending ? <><Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> AI writing report…</> : <>Create digital inspection</>}</Button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
