import { useState, useRef } from "react";
import { REQUEST_STATE_SAID } from "@shared/reviewWords";
import { notImportedSaid, rowsOf } from "@shared/rowCells";
import { trpc } from "@/lib/trpc";
import DashboardLayout from "@/components/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Star,
  Users,
  Send,
  Plus,
  Upload,
  Trash2,
  Mail,
  CheckCircle2,
  Clock,
  XCircle,
} from "lucide-react";

const PLATFORMS = [
  { id: "google", label: "Google", icon: "🔍", color: "bg-blue-100 text-blue-700" },
  { id: "yelp", label: "Yelp", icon: "⭐", color: "bg-red-100 text-red-700" },
  { id: "healthgrades", label: "Healthgrades", icon: "🏥", color: "bg-green-100 text-green-700" },
  { id: "avvo", label: "Avvo", icon: "⚖️", color: "bg-purple-100 text-purple-700" },
  { id: "facebook", label: "Facebook", icon: "👍", color: "bg-indigo-100 text-indigo-700" },
  { id: "tripadvisor", label: "TripAdvisor", icon: "✈️", color: "bg-teal-100 text-teal-700" },
] as const;

type Platform = (typeof PLATFORMS)[number]["id"];

export default function ReviewRequests() {
  const utils = trpc.useUtils();
  const [selectedCustomers, setSelectedCustomers] = useState<number[]>([]);
  const [selectedPlatforms, setSelectedPlatforms] = useState<Platform[]>(["google"]);
  const [customMessage, setCustomMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [addName, setAddName] = useState("");
  const [addEmail, setAddEmail] = useState("");
  const [addPhone, setAddPhone] = useState("");
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: customers = [], isLoading: loadingCustomers } = trpc.retention.listContacts.useQuery();
  const { data: requests = [], isLoading: loadingRequests } = trpc.reviewRequests.listRequests.useQuery();

  const addCustomer = trpc.retention.addContact.useMutation({
    onSuccess: () => {
      utils.retention.listContacts.invalidate();
      setAddName(""); setAddEmail(""); setAddPhone("");
      setAddDialogOpen(false);
      toast.success("Customer added!");
    },
    onError: (e) => toast.error(e.message),
  });

  const importCustomers = trpc.retention.importContacts.useMutation({
    onSuccess: (data) => {
      utils.retention.listContacts.invalidate();
      const missed = notImportedSaid(data.notImported);
      if (missed) toast.warning(`Imported ${data.imported} customers. ${missed}`, { duration: 20000 });
      else toast.success(`Imported ${data.imported} customers`);
    },
    onError: (e) => toast.error(e.message),
  });

  const deleteCustomer = trpc.retention.deleteContact.useMutation({
    onSuccess: () => {
      utils.retention.listContacts.invalidate();
      toast.success("Customer removed");
    },
  });

  const sendRequests = trpc.reviewRequests.sendReviewRequest.useMutation({
    onSuccess: (data) => {
      utils.reviewRequests.listRequests.invalidate();
      setSelectedCustomers([]);
      toast.success(`Sent ${data.sent} review request${data.sent !== 1 ? "s" : ""}${data.failed > 0 ? ` (${data.failed} failed)` : ""}`);
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => setSending(false),
  });

  const handleSend = async () => {
    if (selectedCustomers.length === 0) return toast.error("Select at least one customer");
    if (selectedPlatforms.length === 0) return toast.error("Select at least one platform");
    setSending(true);
    sendRequests.mutate({
      customerIds: selectedCustomers,
      platforms: selectedPlatforms,
      customMessage: customMessage || undefined,
    });
  };

  const handleCsvImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      // The one row splitter (shared/rowCells.ts): a quoted comma stays inside its cell.
      const customers = rowsOf(text).slice(1).map((cells) => {
        const [name, email, phone] = cells;
        return { name, email: email || undefined, phone: phone || undefined };
      }).filter(c => c.name);
      if (customers.length === 0) return toast.error("No valid customers found in CSV");
      importCustomers.mutate({ rows: customers });
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const toggleCustomer = (id: number) => {
    setSelectedCustomers(prev =>
      // parse-only: membership in a typed list of ids, keys or enum values
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const togglePlatform = (p: Platform) => {
    setSelectedPlatforms(prev =>
      // parse-only: membership in a typed list of ids, keys or enum values
      prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p]
    );
  };

  const selectAll = () => {
    const withEmail = customers.filter(c => c.email).map(c => c.id);
    setSelectedCustomers(withEmail.length === selectedCustomers.length ? [] : withEmail);
  };

  const statusIcon = (status: string) => {
    if (status === "sent") return <Clock className="w-3 h-3 text-yellow-500" />;
    if (status === "completed") return <CheckCircle2 className="w-3 h-3 text-green-500" />;
    if (status === "failed") return <XCircle className="w-3 h-3 text-red-500" />;
    return null;
  };

  return (
    <DashboardLayout>
      <div className="p-6 max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Star className="w-6 h-6 text-yellow-500" />
              Review Request Tool
            </h1>
            <p className="text-muted-foreground mt-1">
              Send personalized review requests to your customers via email
            </p>
          </div>
          <div className="flex gap-2">
            <input ref={fileInputRef} type="file" accept=".csv" className="hidden" onChange={handleCsvImport} />
            <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
              <Upload className="w-4 h-4 mr-2" />
              Import CSV
            </Button>
            <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="w-4 h-4 mr-2" />
                  Add Customer
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Add Customer</DialogTitle>
                </DialogHeader>
                <div className="space-y-3 pt-2">
                  <Input placeholder="Full name *" value={addName} onChange={e => setAddName(e.target.value)} />
                  <Input placeholder="Email address *" type="email" value={addEmail} onChange={e => setAddEmail(e.target.value)} />
                  <Input placeholder="Phone (optional)" value={addPhone} onChange={e => setAddPhone(e.target.value)} />
                  <Button
                    className="w-full"
                    disabled={!addName || !addEmail || addCustomer.isPending}
                    onClick={() => addCustomer.mutate({ name: addName, email: addEmail, phone: addPhone || undefined })}
                  >
                    {addCustomer.isPending ? "Adding..." : "Add Customer"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-4">
          <Card>
            <CardContent className="pt-4">
              <div className="text-2xl font-bold">{customers.length}</div>
              <div className="text-sm text-muted-foreground">Total Customers</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-2xl font-bold">{requests.filter(r => r.status !== "failed").length}</div>
              <div className="text-sm text-muted-foreground">Requests Sent</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-2xl font-bold">{requests.filter(r => r.status === "completed").length}</div>
              <div className="text-sm text-muted-foreground">Reviews Received</div>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Customer List */}
          <div className="lg:col-span-2">
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Users className="w-4 h-4" />
                    Customers ({customers.length})
                  </CardTitle>
                  {customers.length > 0 && (
                    <Button variant="ghost" size="sm" onClick={selectAll}>
                      {selectedCustomers.length === customers.filter(c => c.email).length ? "Deselect All" : "Select All"}
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                {loadingCustomers ? (
                  <div className="text-center py-8 text-muted-foreground">Loading...</div>
                ) : customers.length === 0 ? (
                  <div className="text-center py-12 text-muted-foreground">
                    <Users className="w-10 h-10 mx-auto mb-3 opacity-30" />
                    <p className="font-medium">No customers yet</p>
                    <p className="text-sm mt-1">Add customers manually or import a CSV file</p>
                    <p className="text-xs mt-2 text-muted-foreground">CSV format: Name, Email, Phone</p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-96 overflow-y-auto">
                    {customers.map(c => (
                      <div
                        key={c.id}
                        className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                          // parse-only: membership in a typed list of ids, keys or enum values
                          selectedCustomers.includes(c.id) ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
                        } ${!c.email ? "opacity-50 cursor-not-allowed" : ""}`}
                        onClick={() => c.email && toggleCustomer(c.id)}
                      >
                        <Checkbox
                          checked={/* parse-only: membership in a typed list of ids, keys or enum values */ selectedCustomers.includes(c.id)}
                          disabled={!c.email}
                          onCheckedChange={() => c.email && toggleCustomer(c.id)}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-sm">{c.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {c.email ? (
                              <span className="flex items-center gap-1"><Mail className="w-3 h-3" />{c.email}</span>
                            ) : (
                              <span className="text-red-400">No email, cannot send</span>
                            )}
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 w-7 p-0 text-muted-foreground hover:text-red-500"
                          onClick={e => { e.stopPropagation(); deleteCustomer.mutate({ id: c.id }); }}
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Send Panel */}
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Send Review Requests</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Platform selection */}
                <div>
                  <p className="text-sm font-medium mb-2">Review Platforms</p>
                  <div className="grid grid-cols-2 gap-2">
                    {PLATFORMS.map(p => (
                      <button
                        key={p.id}
                        onClick={() => togglePlatform(p.id)}
                        className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium border transition-all ${
                          // parse-only: membership in a typed list of ids, keys or enum values
                          selectedPlatforms.includes(p.id)
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border text-muted-foreground hover:border-primary/50"
                        }`}
                      >
                        <span>{p.icon}</span>
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Custom message */}
                <div>
                  <p className="text-sm font-medium mb-2">Custom Message (optional)</p>
                  <Textarea
                    placeholder="Add a personal note to include in the email..."
                    value={customMessage}
                    onChange={e => setCustomMessage(e.target.value)}
                    rows={3}
                    className="text-sm"
                  />
                </div>

                {/* Summary */}
                <div className="bg-muted/50 rounded-lg p-3 text-sm space-y-1">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Selected customers</span>
                    <span className="font-medium">{selectedCustomers.length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Platforms</span>
                    <span className="font-medium">{selectedPlatforms.length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Emails to send</span>
                    <span className="font-medium text-primary">{selectedCustomers.length * selectedPlatforms.length}</span>
                  </div>
                </div>

                <Button
                  className="w-full"
                  disabled={selectedCustomers.length === 0 || selectedPlatforms.length === 0 || sending}
                  onClick={handleSend}
                >
                  <Send className="w-4 h-4 mr-2" />
                  {sending ? "Sending..." : `Send ${selectedCustomers.length * selectedPlatforms.length} Request${selectedCustomers.length * selectedPlatforms.length !== 1 ? "s" : ""}`}
                </Button>
              </CardContent>
            </Card>

            {/* Recent Requests */}
            {requests.length > 0 && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Recent Requests</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {requests.map(r => {
                      const when = new Date((r.sentAt ?? r.createdAt) as any);
                      return (
                        <div key={r.id} className="flex items-center gap-2 text-xs">
                          {statusIcon(r.status)}
                          <div className="flex-1 min-w-0">
                            <span className="font-medium truncate block">{r.customerName}</span>
                            <span className="text-muted-foreground">
                              <span className="capitalize">{r.platform}</span>
                              {" · "}
                              {when.toLocaleDateString([], { month: "short", day: "numeric" })}, {when.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                            </span>
                          </div>
                          <Badge variant="outline" className="text-xs shrink-0">{REQUEST_STATE_SAID[r.status] ?? ""}</Badge>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
