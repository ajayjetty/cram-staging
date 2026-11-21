import { useState, useEffect } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Shield,
  Users,
  Building2,
  Eye,
  MessageSquarePlus,
  Search,
  ChevronRight,
  Crown,
  UserCog,
  Activity,
  DollarSign,
  Phone,
  Star,
  Megaphone,
  UserCheck,
  X,
  Edit3,
  ListTodo,
  CreditCard,
  Key,
  Pause,
  Play,
  Trash2,
  TrendingUp,
  AlertCircle,
  CheckCircle,
  Clock,
  ExternalLink,
  Loader2,
  Headphones,
  Send,
  MessageCircle,
  Bot,
  User as UserIcon,
  LogOut,
} from "lucide-react";
import { useLocation } from "wouter";

export default function SuperAdmin() {
  const { user, loading } = useAuth();
  const [, navigate] = useLocation();
  // Move navigate calls to useEffect to avoid render-phase side effects
  useEffect(() => {
    if (!loading && !user) {
      navigate("/signin?return=/super-admin");
    }
  }, [loading, user, navigate]);

  if (loading || (!user)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  if (!user.isSuperAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <Shield className="w-12 h-12 mx-auto text-red-500 mb-4" />
          <h1 className="text-2xl font-bold">Access Denied</h1>
          <p className="text-muted-foreground mt-2">Super admin access required.</p>
          <Button className="mt-4" onClick={() => navigate("/dashboard")}>Back to Dashboard</Button>
        </div>
      </div>
    );
  }

  return <SuperAdminCRM />;
}

function SuperAdminCRM() {
  const utils = trpc.useUtils();
  const [, navigate] = useLocation();
  const { logout } = useAuth();
  const [bizSearch, setBizSearch] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [selectedBizId, setSelectedBizId] = useState<number | null>(null);
  const [selectedOwnerId, setSelectedOwnerId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState("businesses");
  const [editingBiz, setEditingBiz] = useState(false);
  const [editForm, setEditForm] = useState<Record<string, string>>({});
  const [overrideMsg, setOverrideMsg] = useState("");

  // Modals
  const [changePwModal, setChangePwModal] = useState<{ userId: number; email: string } | null>(null);
  const [pauseModal, setPauseModal] = useState<{ userId: number; email: string; isPaused: boolean } | null>(null);
  const [deleteModal, setDeleteModal] = useState<{ userId: number; email: string } | null>(null);
  const [newPassword, setNewPassword] = useState("");

  const { data: allUsers = [] } = trpc.superAdmin.listAllUsers.useQuery();
  const { data: allBusinesses = [] } = trpc.superAdmin.listAllBusinesses.useQuery();
  const { data: platformStats } = trpc.superAdmin.getPlatformStats.useQuery();
  const { data: bizDetails, isLoading: bizLoading, refetch: refetchBiz } = trpc.superAdmin.getBusinessExtended.useQuery(
    { businessId: selectedBizId! },
    { enabled: !!selectedBizId }
  );
  const { data: billingInfo } = trpc.superAdmin.getBillingInfo.useQuery(
    { userId: selectedOwnerId! },
    { enabled: !!selectedOwnerId }
  );
  const { data: allActivityLogs = [] } = trpc.activityLogs.listAll.useQuery({ limit: 50 });
  const { data: allTasks = [] } = trpc.taskQueue.listAll.useQuery();

  // Agent Inbox
  const [selectedChatSessionId, setSelectedChatSessionId] = useState<number | null>(null);
  const [agentReplyText, setAgentReplyText] = useState("");
  const { data: chatSessions = [], refetch: refetchSessions } = trpc.supportChat.listActiveSessions.useQuery(
    undefined,
    { refetchInterval: 8000 }
  );
  const { data: chatDetail, refetch: refetchChatDetail } = trpc.supportChat.getSessionWithMessages.useQuery(
    { sessionId: selectedChatSessionId! },
    { enabled: !!selectedChatSessionId, refetchInterval: 4000 }
  );
  const agentReply = trpc.supportChat.agentReply.useMutation({
    onSuccess: () => {
      setAgentReplyText("");
      refetchChatDetail();
    },
    onError: () => toast.error("Failed to send reply"),
  });
  const closeChat = trpc.supportChat.closeSession.useMutation({
    onSuccess: () => {
      setSelectedChatSessionId(null);
      refetchSessions();
      toast.success("Chat session closed");
    },
  });

  const escalatedChats = chatSessions.filter(s => s.status === "escalated");
  const openChats = chatSessions.filter(s => s.status !== "closed");

  const updateRole = trpc.superAdmin.updateUserRole.useMutation({
    onSuccess: () => { utils.superAdmin.listAllUsers.invalidate(); toast.success("Role updated"); },
    onError: (e) => toast.error(e.message),
  });

  const assignAM = trpc.superAdmin.assignAccountManager.useMutation({
    onSuccess: () => { refetchBiz(); toast.success("Account manager assigned"); },
    onError: (e) => toast.error(e.message),
  });

  const updateBiz = trpc.superAdmin.updateBusinessData.useMutation({
    onSuccess: () => {
      setEditingBiz(false);
      refetchBiz();
      utils.superAdmin.listAllBusinesses.invalidate();
      toast.success("Business updated");
    },
    onError: (e) => toast.error(e.message),
  });

  const postOverride = trpc.superAdmin.postFeedOverride.useMutation({
    onSuccess: () => { setOverrideMsg(""); toast.success("Override posted to feed"); },
    onError: (e) => toast.error(e.message),
  });

  const filteredBiz = allBusinesses.filter(b =>
    b.name.toLowerCase().includes(bizSearch.toLowerCase()) || // parse-only: the admin's own search box: shows every row holding the typed text; picks nothing
    b.industry?.toLowerCase().includes(bizSearch.toLowerCase()) // parse-only: the admin's own search box: shows every row holding the typed text; picks nothing
  );

  const filteredUsers = allUsers.filter(u =>
    u.email.toLowerCase().includes(userSearch.toLowerCase()) || // parse-only: the admin's own search box: shows every row holding the typed text; picks nothing
    (u.name ?? "").toLowerCase().includes(userSearch.toLowerCase()) // parse-only: the admin's own search box: shows every row holding the typed text; picks nothing
  );

  const pendingTasks = allTasks.filter(t => t.status === "pending" || t.status === "in_progress").length;

  // ── Impersonation (server-side cookie swap) ───────────────────────────────
  const handleImpersonate = async (userId: number) => {
    try {
      toast.loading("Switching session...", { id: "impersonate" });
      const res = await fetch("/api/auth/impersonate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ userId }),
      });
      if (!res.ok) {
        const err = await res.json();
        toast.error(err.error ?? "Impersonation failed", { id: "impersonate" });
        return;
      }
      const data = await res.json();
      toast.success(`Now viewing as ${data.email}`, { id: "impersonate" });
      // Full page reload so the new session cookie is picked up cleanly
      window.location.href = "/dashboard";
    } catch (e) {
      toast.error("Impersonation failed", { id: "impersonate" });
    }
  };

  // ── Change Password ───────────────────────────────────────────────────────
  const handleChangePassword = async () => {
    if (!changePwModal) return;
    if (newPassword.length < 8) { toast.error("Password must be at least 8 characters"); return; }
    try {
      const res = await fetch("/api/auth/admin/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ userId: changePwModal.userId, newPassword }),
      });
      if (!res.ok) { const e = await res.json(); toast.error(e.error); return; }
      toast.success("Password changed successfully");
      setChangePwModal(null);
      setNewPassword("");
    } catch { toast.error("Failed to change password"); }
  };

  // ── Pause / Unpause Account ───────────────────────────────────────────────
  const handlePauseAccount = async () => {
    if (!pauseModal) return;
    try {
      const res = await fetch("/api/auth/admin/pause-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ userId: pauseModal.userId, pause: !pauseModal.isPaused }),
      });
      if (!res.ok) { const e = await res.json(); toast.error(e.error); return; }
      toast.success(pauseModal.isPaused ? "Account reactivated" : "Account paused");
      setPauseModal(null);
      utils.superAdmin.listAllUsers.invalidate();
      utils.superAdmin.getPlatformStats.invalidate();
    } catch { toast.error("Failed to update account status"); }
  };

  // ── Delete Account ────────────────────────────────────────────────────────
  const handleDeleteAccount = async () => {
    if (!deleteModal) return;
    try {
      const res = await fetch("/api/auth/admin/delete-account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ userId: deleteModal.userId }),
      });
      if (!res.ok) { const e = await res.json(); toast.error(e.error); return; }
      toast.success("Account deleted");
      setDeleteModal(null);
      setSelectedBizId(null);
      setSelectedOwnerId(null);
      utils.superAdmin.listAllUsers.invalidate();
      utils.superAdmin.listAllBusinesses.invalidate();
      utils.superAdmin.getPlatformStats.invalidate();
    } catch { toast.error("Failed to delete account"); }
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="border-b bg-card px-6 py-4 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto flex items-center gap-3">
          <Shield className="w-6 h-6 text-red-500" />
          <div>
            <h1 className="text-xl font-bold">Cram, Super Admin CRM</h1>
            <p className="text-xs text-muted-foreground">Engineering override controls, handle with care</p>
          </div>
          <Badge variant="destructive" className="ml-auto">RESTRICTED</Badge>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => { await logout(); }}
            className="text-muted-foreground hover:text-foreground ml-2"
          >
            <LogOut className="w-4 h-4 mr-1.5" />
            Sign Out
          </Button>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        {/* Stats Row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
          <StatCard icon={<Users className="w-4 h-4 text-blue-500" />} value={platformStats?.totalUsers ?? allUsers.length} label="Total Users" />
          <StatCard icon={<Building2 className="w-4 h-4 text-green-500" />} value={platformStats?.totalBusinesses ?? allBusinesses.length} label="Businesses" />
          <StatCard icon={<CheckCircle className="w-4 h-4 text-emerald-500" />} value={platformStats?.activeSubs ?? 0} label="Active Subs" color="text-emerald-600" />
          <StatCard icon={<Clock className="w-4 h-4 text-yellow-500" />} value={platformStats?.trialing ?? 0} label="Trialing" color="text-yellow-600" />
          <StatCard icon={<TrendingUp className="w-4 h-4 text-purple-500" />} value={`$${(platformStats?.mrr ?? 0).toLocaleString()}`} label="MRR" color="text-purple-600" isText />
          <StatCard icon={<ListTodo className="w-4 h-4 text-orange-500" />} value={pendingTasks} label="Pending Tasks" color="text-orange-600" />
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="mb-4 flex-wrap h-auto gap-1">
            <TabsTrigger value="businesses"><Building2 className="w-4 h-4 mr-2" />Businesses</TabsTrigger>
            <TabsTrigger value="users"><Users className="w-4 h-4 mr-2" />Users</TabsTrigger>
            <TabsTrigger value="activity"><Activity className="w-4 h-4 mr-2" />Activity Log</TabsTrigger>
            <TabsTrigger value="inbox" className="relative">
              <Headphones className="w-4 h-4 mr-2" />Agent Inbox
              {escalatedChats.length > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs rounded-full w-4 h-4 flex items-center justify-center font-bold">
                  {escalatedChats.length}
                </span>
              )}
            </TabsTrigger>
          </TabsList>

          {/* ── Businesses Tab ── */}
          <TabsContent value="businesses">
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
              {/* Business List */}
              <div className="lg:col-span-2">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">All Businesses ({filteredBiz.length})</CardTitle>
                    <div className="relative">
                      <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
                      <Input className="pl-9" placeholder="Search businesses..." value={bizSearch} onChange={e => setBizSearch(e.target.value)} />
                    </div>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="max-h-[600px] overflow-y-auto divide-y divide-border">
                      {filteredBiz.map(b => {
                        const owner = allUsers.find(u => u.id === (b as any).userId);
                        const am = allUsers.find(u => u.id === (b as any).accountManagerId);
                        return (
                          <button
                            key={b.id}
                            onClick={() => {
                              setSelectedBizId(b.id);
                              setSelectedOwnerId((b as any).userId ?? null);
                              setEditingBiz(false);
                            }}
                            className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${
                              selectedBizId === b.id ? "bg-primary/5 border-l-2 border-primary" : "hover:bg-muted/40"
                            }`}
                          >
                            <div className="flex-1 min-w-0">
                              <div className="font-medium text-sm truncate">{b.name}</div>
                              <div className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                                <span className="capitalize">{b.industry}</span>
                                {owner && <span>· {owner.email}</span>}
                              </div>
                              {am && <div className="text-xs text-blue-600 mt-0.5">AM: {am.name ?? am.email}</div>}
                            </div>
                            <div className="flex flex-col items-end gap-1">
                              <SubBadge status={owner?.subscriptionStatus} />
                              <ChevronRight className="w-3 h-3 text-muted-foreground" />
                            </div>
                          </button>
                        );
                      })}
                      {filteredBiz.length === 0 && (
                        <p className="text-center text-muted-foreground py-8 text-sm">No businesses found</p>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Business Detail */}
              <div className="lg:col-span-3 space-y-4">
                {selectedBizId && bizLoading ? (
                  <div className="flex items-center justify-center py-20">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                  </div>
                ) : selectedBizId && bizDetails ? (
                  <>
                    {/* Business Info Card */}
                    <Card>
                      <CardHeader className="pb-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <CardTitle className="text-lg">{bizDetails.business.name}</CardTitle>
                            <p className="text-sm text-muted-foreground capitalize">{bizDetails.business.industry}</p>
                          </div>
                          <div className="flex gap-2 flex-wrap justify-end">
                            <Button variant="outline" size="sm" onClick={() => {
                              setEditingBiz(!editingBiz);
                              setEditForm({
                                name: bizDetails.business.name,
                                phone: bizDetails.business.phone ?? "",
                                website: bizDetails.business.website ?? "",
                                address: bizDetails.business.address ?? "",
                                knowledgeBase: bizDetails.business.knowledgeBase ?? "",
                              });
                            }}>
                              {editingBiz ? <X className="w-3 h-3 mr-1" /> : <Edit3 className="w-3 h-3 mr-1" />}
                              {editingBiz ? "Cancel" : "Edit"}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-blue-600 border-blue-300 hover:bg-blue-50"
                              onClick={() => {
                                const owner = allUsers.find(u => u.id === (bizDetails.business as any).userId);
                                if (owner) handleImpersonate(owner.id);
                              }}
                            >
                              <Eye className="w-3 h-3 mr-1" />
                              Impersonate
                            </Button>
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent>
                        {editingBiz ? (
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="text-xs text-muted-foreground">Business Name</label>
                                <Input value={editForm.name ?? ""} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} />
                              </div>
                              <div>
                                <label className="text-xs text-muted-foreground">Phone</label>
                                <Input value={editForm.phone ?? ""} onChange={e => setEditForm(f => ({ ...f, phone: e.target.value }))} />
                              </div>
                              <div>
                                <label className="text-xs text-muted-foreground">Website</label>
                                <Input value={editForm.website ?? ""} onChange={e => setEditForm(f => ({ ...f, website: e.target.value }))} />
                              </div>
                              <div>
                                <label className="text-xs text-muted-foreground">Address</label>
                                <Input value={editForm.address ?? ""} onChange={e => setEditForm(f => ({ ...f, address: e.target.value }))} />
                              </div>
                            </div>
                            <div>
                              <label className="text-xs text-muted-foreground">Knowledge Base</label>
                              <Textarea rows={3} value={editForm.knowledgeBase ?? ""} onChange={e => setEditForm(f => ({ ...f, knowledgeBase: e.target.value }))} />
                            </div>
                            <Button className="w-full" onClick={() => updateBiz.mutate({
                              businessId: selectedBizId,
                              name: editForm.name,
                              phone: editForm.phone || undefined,
                              website: editForm.website || undefined,
                              address: editForm.address || undefined,
                              knowledgeBase: editForm.knowledgeBase || undefined,
                            })} disabled={updateBiz.isPending}>
                              {updateBiz.isPending ? "Saving..." : "Save Changes"}
                            </Button>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                            <InfoRow label="Phone" value={bizDetails.business.phone} />
                            <InfoRow label="Website" value={bizDetails.business.website} isLink />
                            <InfoRow label="Reviews" value={bizDetails.reviews.length} />
                            <InfoRow label="Campaigns" value={bizDetails.campaigns.length} />
                            <InfoRow label="Calls" value={bizDetails.calls.length} />
                            <InfoRow label="Leads" value={bizDetails.leads.length} />
                            <InfoRow label="Tasks" value={bizDetails.tasks.length} />
                            <InfoRow label="Social Posts" value={bizDetails.socialPosts.length} />
                            <InfoRow label="GEO Score" value={bizDetails.business.geoScore ? `${bizDetails.business.geoScore}/100` : "-"} />
                            <InfoRow label="GMB Connected" value={bizDetails.business.gmbConnectedAt ? "Yes" : "No"} />
                          </div>
                        )}
                      </CardContent>
                    </Card>

                    {/* Billing Card */}
                    <Card>
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm flex items-center gap-2">
                          <CreditCard className="w-4 h-4 text-emerald-500" />
                          Billing & Subscription
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        {billingInfo ? (
                          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                            <div>
                              <span className="text-muted-foreground text-xs">Plan</span>
                              <div className="font-medium">{billingInfo.plan}</div>
                            </div>
                            <div>
                              <span className="text-muted-foreground text-xs">Status</span>
                              <div><SubBadge status={billingInfo.status} /></div>
                            </div>
                            <div>
                              <span className="text-muted-foreground text-xs">Last Payment</span>
                              <div className="font-medium">
                                {billingInfo.lastPaymentAmount && billingInfo.lastPaymentDate
                                  ? `${billingInfo.lastPaymentAmount} on ${billingInfo.lastPaymentDate}`
                                  : "-"}
                              </div>
                            </div>
                            <div>
                              <span className="text-muted-foreground text-xs">Next Billing</span>
                              <div className="font-medium">{billingInfo.nextBillingDate ?? "-"}</div>
                            </div>
                            <div>
                              <span className="text-muted-foreground text-xs">Payment Method</span>
                              <div className="font-medium capitalize">
                                {billingInfo.cardBrand && billingInfo.cardLast4
                                  ? `${billingInfo.cardBrand} ···· ${billingInfo.cardLast4}`
                                  : "-"}
                              </div>
                            </div>
                            <div>
                              <span className="text-muted-foreground text-xs">Stripe Customer</span>
                              <div className="font-mono text-xs truncate text-muted-foreground">
                                {billingInfo.stripeCustomerId ?? "-"}
                              </div>
                            </div>
                            {billingInfo.cancelAtPeriodEnd && (
                              <div className="col-span-2">
                                <Badge variant="destructive" className="text-xs">Cancels at period end</Badge>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-sm text-muted-foreground">Loading billing info...</div>
                        )}
                      </CardContent>
                    </Card>

                    {/* Admin Actions */}
                    <Card>
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm flex items-center gap-2">
                          <Shield className="w-4 h-4 text-red-500" />
                          Admin Actions
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        {(() => {
                          const owner = allUsers.find(u => u.id === (bizDetails.business as any).userId);
                          const isPaused = owner?.subscriptionStatus === "cancelled";
                          return (
                            <div className="flex gap-2 flex-wrap">
                              <Button
                                variant="outline"
                                size="sm"
                                className="text-blue-600 border-blue-300"
                                onClick={() => owner && handleImpersonate(owner.id)}
                              >
                                <Eye className="w-3 h-3 mr-1" />
                                Impersonate
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => owner && setChangePwModal({ userId: owner.id, email: owner.email })}
                              >
                                <Key className="w-3 h-3 mr-1" />
                                Change Password
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className={isPaused ? "text-green-600 border-green-300" : "text-yellow-600 border-yellow-300"}
                                onClick={() => owner && setPauseModal({ userId: owner.id, email: owner.email, isPaused })}
                              >
                                {isPaused ? <Play className="w-3 h-3 mr-1" /> : <Pause className="w-3 h-3 mr-1" />}
                                {isPaused ? "Reactivate" : "Pause Account"}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="text-red-600 border-red-300 hover:bg-red-50"
                                onClick={() => owner && setDeleteModal({ userId: owner.id, email: owner.email })}
                              >
                                <Trash2 className="w-3 h-3 mr-1" />
                                Delete Account
                              </Button>
                            </div>
                          );
                        })()}
                      </CardContent>
                    </Card>

                    {/* Account Manager */}
                    <Card>
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm flex items-center gap-2">
                          <UserCheck className="w-4 h-4 text-blue-500" />
                          Account Manager
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="flex gap-3 items-center">
                          <Select
                            value={bizDetails.business.accountManagerId?.toString() ?? "none"}
                            onValueChange={(val) => assignAM.mutate({
                              businessId: selectedBizId,
                              accountManagerId: val === "none" ? null : parseInt(val),
                            })}
                          >
                            <SelectTrigger className="flex-1">
                              <SelectValue placeholder="Assign account manager..." />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">, Unassigned,</SelectItem>
                              {allUsers.filter(u => u.role === "admin" || (u as any).isSuperAdmin).map(u => (
                                <SelectItem key={u.id} value={u.id.toString()}>{u.name ?? u.email}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {bizDetails.accountManager && (
                            <Badge variant="outline" className="text-blue-600 border-blue-300">
                              {bizDetails.accountManager.name ?? bizDetails.accountManager.email}
                            </Badge>
                          )}
                        </div>
                      </CardContent>
                    </Card>

                    {/* Feed Override */}
                    <Card>
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm flex items-center gap-2">
                          <MessageSquarePlus className="w-4 h-4 text-purple-500" />
                          Post Override to Feed
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        <Textarea
                          placeholder="Post a manual message to this business's AI crew feed..."
                          value={overrideMsg}
                          onChange={e => setOverrideMsg(e.target.value)}
                          rows={2}
                        />
                        <Button
                          className="w-full"
                          size="sm"
                          disabled={!overrideMsg.trim() || postOverride.isPending}
                          onClick={() => postOverride.mutate({ businessId: selectedBizId, message: overrideMsg })}
                        >
                          Post Override
                        </Button>
                      </CardContent>
                    </Card>

                    {/* Recent Activity */}
                    {bizDetails.activityLogs.length > 0 && (
                      <Card>
                        <CardHeader className="pb-2">
                          <CardTitle className="text-sm flex items-center gap-2">
                            <Activity className="w-4 h-4 text-gray-500" />
                            Recent Activity
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <div className="space-y-2 max-h-48 overflow-y-auto">
                            {bizDetails.activityLogs.map(log => (
                              <div key={log.id} className="flex items-start gap-2 text-xs">
                                <span className="text-muted-foreground shrink-0 mt-0.5">
                                  {new Date(log.createdAt).toLocaleDateString()}
                                </span>
                                <span className="font-medium shrink-0">{log.actorName ?? log.actorType}</span>
                                <span className="text-muted-foreground">{log.action}</span>
                              </div>
                            ))}
                          </div>
                        </CardContent>
                      </Card>
                    )}
                  </>
                ) : (
                  <Card>
                    <CardContent className="py-16 text-center text-muted-foreground">
                      <Building2 className="w-10 h-10 mx-auto mb-3 opacity-20" />
                      <p className="text-sm">Select a business to view details</p>
                    </CardContent>
                  </Card>
                )}
              </div>
            </div>
          </TabsContent>

          {/* ── Users Tab ── */}
          <TabsContent value="users">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">All Users ({filteredUsers.length})</CardTitle>
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
                  <Input className="pl-9" placeholder="Search users..." value={userSearch} onChange={e => setUserSearch(e.target.value)} />
                </div>
              </CardHeader>
              <CardContent>
                <div className="divide-y divide-border max-h-[600px] overflow-y-auto">
                  {filteredUsers.map(u => {
                    const biz = allBusinesses.find(b => (b as any).userId === u.id);
                    const isPaused = u.subscriptionStatus === "cancelled";
                    return (
                      <div key={u.id} className="flex items-center gap-3 py-3 px-1">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-medium text-sm">{u.name ?? u.email}</span>
                            {(u as any).isSuperAdmin && <Crown className="w-3 h-3 text-yellow-500" />}
                            <Badge variant={u.role === "admin" ? "default" : "secondary"} className="text-xs">{u.role}</Badge>
                            <SubBadge status={u.subscriptionStatus} />
                          </div>
                          <div className="text-xs text-muted-foreground">{u.email}</div>
                          {biz && <div className="text-xs text-blue-600 mt-0.5">{biz.name}</div>}
                          <div className="text-xs text-muted-foreground">
                            Last login: {new Date(u.lastSignedIn).toLocaleDateString()} · Joined: {new Date(u.createdAt).toLocaleDateString()}
                          </div>
                        </div>
                        <div className="flex gap-1.5 shrink-0 flex-wrap justify-end">
                          <Button variant="outline" size="sm" className="h-7 text-xs text-blue-600 border-blue-300"
                            onClick={() => handleImpersonate(u.id)}>
                            <Eye className="w-3 h-3 mr-1" />Login As
                          </Button>
                          <Button variant="outline" size="sm" className="h-7 text-xs"
                            onClick={() => updateRole.mutate({ userId: u.id, role: u.role === "admin" ? "user" : "admin" })}>
                            <UserCog className="w-3 h-3 mr-1" />
                            {u.role === "admin" ? "→ User" : "→ Admin"}
                          </Button>
                          <Button variant="outline" size="sm" className="h-7 text-xs"
                            onClick={() => setChangePwModal({ userId: u.id, email: u.email })}>
                            <Key className="w-3 h-3 mr-1" />Pwd
                          </Button>
                          <Button variant="outline" size="sm"
                            className={`h-7 text-xs ${isPaused ? "text-green-600 border-green-300" : "text-yellow-600 border-yellow-300"}`}
                            onClick={() => setPauseModal({ userId: u.id, email: u.email, isPaused })}>
                            {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                          </Button>
                          <Button variant="outline" size="sm" className="h-7 text-xs text-red-600 border-red-300"
                            onClick={() => setDeleteModal({ userId: u.id, email: u.email })}>
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <p className="text-center text-muted-foreground py-8 text-sm">No users found</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ── Activity Log Tab ── */}
          <TabsContent value="activity">
            <ActivityLogPanel
              logs={allActivityLogs}
              businesses={allBusinesses}
              onSelectBusiness={(id) => { setSelectedBizId(id); setActiveTab("businesses"); }}
            />
          </TabsContent>

          {/* ── Agent Inbox Tab ── */}
          <TabsContent value="inbox">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Session List */}
              <div className="lg:col-span-1">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Headphones className="w-4 h-4" />
                      Live Chats
                      {escalatedChats.length > 0 && (
                        <Badge variant="destructive" className="ml-auto">{escalatedChats.length} need attention</Badge>
                      )}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    {openChats.length === 0 ? (
                      <div className="text-center py-8">
                        <MessageCircle className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
                        <p className="text-sm text-muted-foreground">No active chats</p>
                      </div>
                    ) : (
                      <div className="divide-y divide-border">
                        {openChats.map(session => (
                          <button
                            key={session.id}
                            onClick={() => setSelectedChatSessionId(session.id)}
                            className={`w-full text-left px-4 py-3 hover:bg-muted/50 transition-colors ${
                              selectedChatSessionId === session.id ? "bg-muted" : ""
                            }`}
                          >
                            <div className="flex items-center gap-2 mb-1">
                              <div className={`w-2 h-2 rounded-full flex-shrink-0 ${
                                session.status === "escalated" ? "bg-red-500 animate-pulse" :
                                session.status === "active" ? "bg-green-500" : "bg-yellow-500"
                              }`} />
                              <span className="font-medium text-sm truncate">
                                {session.visitorName || "Anonymous Visitor"}
                              </span>
                              {session.status === "escalated" && (
                                <Badge variant="destructive" className="text-xs ml-auto flex-shrink-0">Needs you</Badge>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground truncate pl-4">
                              {session.visitorEmail || "No email"}
                            </p>
                            <p className="text-xs text-muted-foreground pl-4 mt-0.5">
                              {new Date(session.createdAt).toLocaleString()}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Chat Window */}
              <div className="lg:col-span-2">
                {!selectedChatSessionId ? (
                  <Card className="h-full flex items-center justify-center min-h-[400px]">
                    <div className="text-center">
                      <Headphones className="w-12 h-12 mx-auto text-muted-foreground mb-3" />
                      <p className="text-muted-foreground">Select a chat session to view messages</p>
                    </div>
                  </Card>
                ) : (
                  <Card className="flex flex-col" style={{ minHeight: 480 }}>
                    <CardHeader className="pb-3 border-b flex-row items-center gap-3">
                      <div className="flex-1">
                        <CardTitle className="text-sm">
                          {chatDetail?.session.visitorName || "Anonymous Visitor"}
                        </CardTitle>
                        <p className="text-xs text-muted-foreground">
                          {chatDetail?.session.visitorEmail || "No email"} · Status: {chatDetail?.session.status}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-500 border-red-500/30 hover:bg-red-500/10"
                        onClick={() => closeChat.mutate({ sessionId: selectedChatSessionId })}
                        disabled={closeChat.isPending}
                      >
                        <X className="w-3 h-3 mr-1" /> Close Chat
                      </Button>
                    </CardHeader>

                    {/* Messages */}
                    <CardContent className="flex-1 overflow-y-auto p-4 space-y-3" style={{ maxHeight: 320 }}>
                      {!chatDetail ? (
                        <div className="flex items-center justify-center h-full">
                          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
                        </div>
                      ) : chatDetail.messages.length === 0 ? (
                        <p className="text-center text-muted-foreground text-sm py-8">No messages yet</p>
                      ) : (
                        chatDetail.messages.map(msg => (
                          <div key={msg.id} className={`flex gap-2 ${
                            msg.role === "agent" ? "flex-row-reverse" : ""
                          }`}>
                            <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${
                              msg.role === "agent" ? "bg-blue-600" :
                              msg.role === "ai" ? "bg-purple-600" : "bg-muted"
                            }`}>
                              {msg.role === "agent" ? <UserIcon className="w-3.5 h-3.5 text-white" /> :
                               msg.role === "ai" ? <Bot className="w-3.5 h-3.5 text-white" /> :
                               <MessageCircle className="w-3.5 h-3.5 text-muted-foreground" />}
                            </div>
                            <div className={`max-w-[75%] rounded-lg px-3 py-2 text-sm ${
                              msg.role === "agent" ? "bg-blue-600 text-white" :
                              msg.role === "ai" ? "bg-purple-900/50 text-foreground" :
                              "bg-muted text-foreground"
                            }`}>
                              <p>{msg.content}</p>
                              <p className={`text-xs mt-1 ${
                                msg.role === "agent" ? "text-blue-200" : "text-muted-foreground"
                              }`}>
                                {msg.role === "agent" ? "You" : msg.role === "ai" ? "AI" : "Visitor"} · {new Date(msg.createdAt).toLocaleTimeString()}
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </CardContent>

                    {/* Reply Box */}
                    <div className="p-3 border-t flex gap-2">
                      <Input
                        placeholder="Type your reply..."
                        value={agentReplyText}
                        onChange={e => setAgentReplyText(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === "Enter" && !e.shiftKey && agentReplyText.trim()) {
                            e.preventDefault();
                            agentReply.mutate({ sessionId: selectedChatSessionId, message: agentReplyText.trim() });
                          }
                        }}
                        disabled={agentReply.isPending}
                      />
                      <Button
                        size="sm"
                        onClick={() => {
                          if (agentReplyText.trim()) {
                            agentReply.mutate({ sessionId: selectedChatSessionId, message: agentReplyText.trim() });
                          }
                        }}
                        disabled={agentReply.isPending || !agentReplyText.trim()}
                      >
                        {agentReply.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                      </Button>
                    </div>
                  </Card>
                )}
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {/* ── Change Password Modal ── */}
      <Dialog open={!!changePwModal} onOpenChange={() => { setChangePwModal(null); setNewPassword(""); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change Password</DialogTitle>
            <DialogDescription>Set a new password for <strong>{changePwModal?.email}</strong></DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Input
              type="password"
              placeholder="New password (min 8 characters)"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handleChangePassword()}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setChangePwModal(null); setNewPassword(""); }}>Cancel</Button>
            <Button onClick={handleChangePassword} disabled={newPassword.length < 8}>Change Password</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Pause / Reactivate Modal ── */}
      <Dialog open={!!pauseModal} onOpenChange={() => setPauseModal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pauseModal?.isPaused ? "Reactivate Account" : "Pause Account"}</DialogTitle>
            <DialogDescription>
              {pauseModal?.isPaused
                ? `Reactivate ${pauseModal.email}? Their subscription status will be set back to active.`
                : `Pause ${pauseModal?.email}? Their subscription will be marked as cancelled and they will lose access.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPauseModal(null)}>Cancel</Button>
            <Button
              variant={pauseModal?.isPaused ? "default" : "destructive"}
              onClick={handlePauseAccount}
            >
              {pauseModal?.isPaused ? "Reactivate" : "Pause Account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Delete Account Modal ── */}
      <Dialog open={!!deleteModal} onOpenChange={() => setDeleteModal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-red-600">Delete Account</DialogTitle>
            <DialogDescription>
              Permanently delete <strong>{deleteModal?.email}</strong> and all their business data? This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteModal(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDeleteAccount}>Delete Permanently</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Helper components ──────────────────────────────────────────────────────────

function StatCard({ icon, value, label, color = "text-foreground", isText = false }: {
  icon: React.ReactNode;
  value: number | string;
  label: string;
  color?: string;
  isText?: boolean;
}) {
  return (
    <Card>
      <CardContent className="pt-4 pb-4">
        <div className="flex items-center gap-2">
          {icon}
          <div className="min-w-0">
            <div className={`text-xl font-bold truncate ${color}`}>{value}</div>
            <div className="text-xs text-muted-foreground truncate">{label}</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function InfoRow({ label, value, isLink = false }: { label: string; value: string | number | null | undefined; isLink?: boolean }) {
  return (
    <div>
      <span className="text-muted-foreground text-xs">{label}</span>
      <div className="font-medium text-sm">
        {isLink && value ? (
          <a href={String(value)} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline flex items-center gap-1">
            {String(value).replace(/^https?:\/\//, "") /* parse-only: a URL's scheme */}
            <ExternalLink className="w-3 h-3" />
          </a>
        ) : (value ?? "-")}
      </div>
    </div>
  );
}

function SubBadge({ status }: { status?: string | null }) {
  if (!status) return null;
  const colors: Record<string, string> = {
    active: "text-green-600 border-green-300",
    trialing: "text-yellow-600 border-yellow-300",
    past_due: "text-red-600 border-red-300",
    cancelled: "text-gray-400 border-gray-300",
  };
  return (
    <Badge variant="outline" className={`text-xs ${colors[status] ?? ""}`}>
      {status}
    </Badge>
  );
}

// ── Activity Log Panel ─────────────────────────────────────────────────────────
function ActivityLogPanel({
  logs,
  businesses,
  onSelectBusiness,
}: {
  logs: Array<{ id: number; businessId: number | null; actorType: string; actorName: string | null; action: string; details: string | null; createdAt: Date }>;
  businesses: Array<{ id: number; name: string }>;
  onSelectBusiness: (id: number) => void;
}) {
  const [actorFilter, setActorFilter] = useState<string>("all");
  const [bizFilter, setBizFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const filtered = logs.filter(log => {
    if (actorFilter !== "all" && log.actorType !== actorFilter) return false;
    if (bizFilter !== "all" && String(log.businessId) !== bizFilter) return false;
    if (search && !log.action.toLowerCase().includes(search.toLowerCase()) && !(log.details ?? "").toLowerCase().includes(search.toLowerCase())) return false; // parse-only: the admin's own search box: shows every row holding the typed text; picks nothing
    return true;
  });

  const actorColor = (type: string) =>
    type === "ai" ? "bg-purple-400" : type === "human" ? "bg-blue-400" : "bg-gray-400";

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Activity className="w-4 h-4" />
          Platform Activity Log
          <Badge variant="secondary" className="ml-auto">{filtered.length} events</Badge>
        </CardTitle>
        <div className="flex gap-2 flex-wrap mt-2">
          <Input
            placeholder="Search actions..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="h-8 text-sm w-48"
          />
          <Select value={actorFilter} onValueChange={setActorFilter}>
            <SelectTrigger className="h-8 text-sm w-36">
              <SelectValue placeholder="Actor type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Actors</SelectItem>
              <SelectItem value="ai">AI</SelectItem>
              <SelectItem value="human">Human</SelectItem>
              <SelectItem value="system">System</SelectItem>
            </SelectContent>
          </Select>
          <Select value={bizFilter} onValueChange={setBizFilter}>
            <SelectTrigger className="h-8 text-sm w-44">
              <SelectValue placeholder="Business" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Businesses</SelectItem>
              {businesses.map(b => (
                <SelectItem key={b.id} value={String(b.id)}>{b.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent>
        {filtered.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            <Activity className="w-8 h-8 mx-auto mb-3 opacity-20" />
            <p className="text-sm">No activity logged yet</p>
          </div>
        ) : (
          <div className="divide-y divide-border max-h-[600px] overflow-y-auto">
            {filtered.map(log => {
              const biz = businesses.find(b => b.id === log.businessId);
              return (
                <div key={log.id} className="py-3 flex items-start gap-3">
                  <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${actorColor(log.actorType)}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm">{log.actorName ?? log.actorType}</span>
                      <Badge variant="outline" className="text-xs capitalize">{log.actorType}</Badge>
                      {biz && (
                        <button className="text-xs text-blue-500 hover:underline" onClick={() => onSelectBusiness(biz.id)}>
                          {biz.name}
                        </button>
                      )}
                    </div>
                    <p className="text-sm mt-0.5">{log.action}</p>
                    {log.details && <p className="text-xs text-muted-foreground mt-0.5">{log.details}</p>}
                  </div>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
