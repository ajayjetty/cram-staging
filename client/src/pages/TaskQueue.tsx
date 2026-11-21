import { useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import DashboardLayout from "@/components/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import {
  ListTodo,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Search,
  Filter,
  Building2,
  ChevronDown,
  ChevronUp,
  Plus,
  MessageSquare,
  Mail,
  ExternalLink,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useFocusParam } from "@/hooks/useFocusParam";
import { computeTaskUrgency, type UrgencyLevel } from "@shared/urgency";
import { wholeRows, type RecordShown } from "@/lib/recordWhole";

const URGENCY_STYLES: Record<UrgencyLevel, { label: string; chip: string; dot: string }> = {
  urgent: { label: "Urgent", chip: "text-red-600 border-red-300 bg-red-50 dark:bg-red-900/20", dot: "bg-red-500" },
  soon: { label: "Soon", chip: "text-amber-600 border-amber-300 bg-amber-50 dark:bg-amber-900/20", dot: "bg-amber-500" },
  normal: { label: "Whenever", chip: "text-muted-foreground border-border bg-muted", dot: "bg-muted-foreground/40" },
};
const PRIORITY_OPTIONS = [
  { value: "auto", label: "Auto (by due date)" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const STATUS_COLORS: Record<string, string> = {
  pending: "text-yellow-600 border-yellow-300 bg-yellow-50 dark:bg-yellow-900/20",
  in_progress: "text-blue-600 border-blue-300 bg-blue-50 dark:bg-blue-900/20",
  done: "text-green-600 border-green-300 bg-green-50 dark:bg-green-900/20",
  escalated: "text-red-600 border-red-300 bg-red-50 dark:bg-red-900/20",
};

const STATUS_ICONS: Record<string, React.ReactNode> = {
  pending: <Clock className="w-3 h-3" />,
  in_progress: <AlertTriangle className="w-3 h-3" />,
  done: <CheckCircle2 className="w-3 h-3" />,
  escalated: <AlertTriangle className="w-3 h-3" />,
};

export default function TaskQueue() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [onlyUrgent, setOnlyUrgent] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [noteMap, setNoteMap] = useState<Record<number, string>>({});
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({
    businessId: "",
    title: "",
    description: "",
    platform: "",
    instructions: "",
  });

  const isSuperAdmin = (user as any)?.isSuperAdmin;

  const { data: allTasks = [], refetch } = trpc.taskQueue.listAll.useQuery(undefined, {
    enabled: !!isSuperAdmin,
  });
  const { data: myTasks = [], refetch: refetchMine } = trpc.taskQueue.listMine.useQuery(undefined, {
    enabled: !isSuperAdmin,
  });
  const { data: allBusinesses = [] } = trpc.superAdmin.listAllBusinesses.useQuery(undefined, {
    enabled: !!isSuperAdmin,
  });
  // Owner's campaigns, to show the actual email/SMS copy behind a scheduled task
  // (and a deep link to edit it in the Marketer).
  const { data: campaigns = [] } = trpc.marketer.getCampaigns.useQuery(undefined, {
    enabled: !isSuperAdmin,
  });
  const campaignById = new Map(campaigns.map((c) => [c.id, c]));

  const tasks = isSuperAdmin ? allTasks : myTasks;
  useFocusParam(tasks.length > 0); // ?focus=<taskId> from a feed deep-link → scroll to & flash it

  const updateTask = trpc.taskQueue.update.useMutation({
    onSuccess: () => {
      utils.taskQueue.listAll.invalidate();
      utils.taskQueue.listMine.invalidate();
      toast.success("Task updated");
    },
    onError: (e) => toast.error(e.message),
  });

  const createTask = trpc.taskQueue.create.useMutation({
    onSuccess: () => {
      utils.taskQueue.listAll.invalidate();
      setShowCreate(false);
      setCreateForm({ businessId: "", title: "", description: "", platform: "", instructions: "" });
      toast.success("Task created and business owner notified");
    },
    onError: (e) => toast.error(e.message),
  });

  // Owner (single-login), create a task for their own business
  const createMine = trpc.taskQueue.createForBusiness.useMutation({
    onSuccess: () => {
      utils.taskQueue.listMine.invalidate();
      setShowCreate(false);
      setCreateForm({ businessId: "", title: "", description: "", platform: "", instructions: "" });
      toast.success("Task added to your queue");
    },
    onError: (e) => toast.error(e.message),
  });

  // Owner, manage the status of their own tasks
  const updateMine = trpc.taskQueue.updateMineStatus.useMutation({
    onSuccess: () => {
      utils.taskQueue.listMine.invalidate();
      utils.dashboard.getFeed.invalidate();
      toast.success("Task updated");
    },
    onError: (e) => toast.error(e.message),
  });

  // Owner, manually override a task's priority (null = auto-computed urgency)
  // "Do it now", the crew takes the task off the owner's hands. The decision about HOW
  // happens server-side at press time, and a task it cannot honestly do comes back as
  // theirs rather than being marked done over nothing.
  const [runningId, setRunningId] = useState<number | null>(null);
  const runNow = trpc.taskQueue.runNow.useMutation({
    onSuccess: (r) => {
      setRunningId(null);
      refetchMine();
      if (r.ran && r.held) toast.success("Ready for you to approve.");
      else if (r.ran) toast.success(r.note || "Done.");
      else toast.info(r.note || "That one needs you.");
    },
    onError: (e) => { setRunningId(null); toast.error(e.message); },
  });

  const setPriority = trpc.taskQueue.setMinePriority.useMutation({
    onSuccess: () => {
      utils.taskQueue.listMine.invalidate();
      toast.success("Priority updated");
    },
    onError: (e) => toast.error(e.message),
  });

  // Delete a task, cancels a linked scheduled send too (server rejects the campaign).
  const deleteMine = trpc.taskQueue.deleteMine.useMutation({
    onSuccess: (d) => {
      utils.taskQueue.listMine.invalidate();
      utils.dashboard.getFeed.invalidate();
      utils.marketer.getCampaigns.invalidate();
      setConfirmDeleteId(null);
      toast.success(d?.cancelledCampaignId ? "Task deleted, scheduled send cancelled" : "Task deleted");
    },
    onError: (e) => toast.error(e.message),
  });
  const removeAdmin = trpc.taskQueue.remove.useMutation({
    onSuccess: () => {
      utils.taskQueue.listAll.invalidate();
      setConfirmDeleteId(null);
      toast.success("Task deleted");
    },
    onError: (e) => toast.error(e.message),
  });
  const deleteTask = (task: any) => {
    if (isSuperAdmin) removeAdmin.mutate({ taskId: task.id, businessId: task.businessId });
    else deleteMine.mutate({ taskId: task.id });
  };
  const deletePending = deleteMine.isPending || removeAdmin.isPending;


  // Unified helpers so the same UI works for owner and (optional) super-admin
  const setStatus = (task: any, status: "pending" | "in_progress" | "done" | "escalated") => {
    const notes = noteMap[task.id];
    if (isSuperAdmin) {
      updateTask.mutate({ taskId: task.id, businessId: task.businessId ?? undefined, status, notes });
    } else {
      updateMine.mutate({ taskId: task.id, status, notes });
    }
  };
  const statusPending = updateTask.isPending || updateMine.isPending;

  // Compute transparent urgency for every task, then sort hottest-first so the
  // top of the list is always "do this next". Done tasks sink to the bottom.
  const withUrgency = tasks.map((t) => ({ task: t, urgency: computeTaskUrgency(t as any) }));
  const filtered = withUrgency
    .filter(({ task: t, urgency }) => {
      const matchSearch = !search || t.title.toLowerCase().includes(search.toLowerCase()) || // parse-only: search over stored names; returns candidates with ids, never picks (his own search box)
        (t.description ?? "").toLowerCase().includes(search.toLowerCase()); // parse-only: search over stored names; returns candidates with ids, never picks (his own search box)
      const matchStatus = statusFilter === "all" || t.status === statusFilter;
      const matchUrgent = !onlyUrgent || (urgency.level === "urgent" && t.status !== "done");
      return matchSearch && matchStatus && matchUrgent;
    })
    .sort((a, b) => {
      if ((a.task.status === "done") !== (b.task.status === "done")) return a.task.status === "done" ? 1 : -1;
      return b.urgency.score - a.urgency.score;
    });

  const urgentCount = withUrgency.filter(({ task, urgency }) => task.status !== "done" && urgency.level === "urgent").length;

  const counts = {
    pending: tasks.filter(t => t.status === "pending").length,
    in_progress: tasks.filter(t => t.status === "in_progress").length,
    done: tasks.filter(t => t.status === "done").length,
    escalated: tasks.filter(t => t.status === "escalated").length,
  };

  const getBizName = (bizId: number | null) => {
    if (!bizId) return null;
    return allBusinesses.find(b => b.id === bizId)?.name ?? `Business #${bizId}`;
  };

  return (
    <DashboardLayout>
      <div className="p-6 max-w-5xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <ListTodo className="w-6 h-6 text-orange-500" />
              Task Queue
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              {isSuperAdmin ? "All client tasks across the platform" : "Tasks assigned to your business"}
            </p>
          </div>
          <Button onClick={() => setShowCreate(true)} size="sm">
            <Plus className="w-4 h-4 mr-1" />
            New Task
          </Button>
        </div>

        {/* Urgent banner, computed urgency, the "do this first" signal */}
        <button
          onClick={() => setOnlyUrgent(v => !v)}
          className={`w-full mb-3 rounded-lg border p-3 flex items-center gap-3 text-left transition-colors ${
            onlyUrgent ? "border-red-400 bg-red-50 dark:bg-red-900/20" : urgentCount > 0 ? "border-red-300 bg-red-50/60 dark:bg-red-900/10 hover:bg-red-50" : "border-border hover:bg-muted/40"
          }`}
        >
          <span className={`w-2.5 h-2.5 rounded-full ${urgentCount > 0 ? "bg-red-500 animate-pulse" : "bg-muted-foreground/40"}`} />
          <AlertTriangle className={`w-4 h-4 ${urgentCount > 0 ? "text-red-500" : "text-muted-foreground"}`} />
          <span className="text-sm font-medium">
            {urgentCount > 0
              ? `${urgentCount} urgent task${urgentCount !== 1 ? "s" : ""} need attention first`
              : "Nothing urgent right now, you're on top of it"}
          </span>
          {urgentCount > 0 && (
            <span className="ml-auto text-xs text-red-600 font-medium">{onlyUrgent ? "Showing urgent · clear filter" : "Show only urgent →"}</span>
          )}
        </button>

        {/* Status Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          {[
            { key: "pending", label: "Pending", icon: <Clock className="w-4 h-4 text-yellow-500" /> },
            { key: "in_progress", label: "In Progress", icon: <AlertTriangle className="w-4 h-4 text-blue-500" /> },
            { key: "done", label: "Done", icon: <CheckCircle2 className="w-4 h-4 text-green-500" /> },
            { key: "escalated", label: "Escalated", icon: <AlertTriangle className="w-4 h-4 text-red-500" /> },
          ].map(s => (
            <button
              key={s.key}
              onClick={() => setStatusFilter(statusFilter === s.key ? "all" : s.key)}
              className={`rounded-lg border p-3 text-left transition-colors ${
                statusFilter === s.key ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40"
              }`}
            >
              <div className="flex items-center gap-2">
                {s.icon}
                <span className="text-xl font-bold">{counts[s.key as keyof typeof counts]}</span>
              </div>
              <div className="text-xs text-muted-foreground mt-1">{s.label}</div>
            </button>
          ))}
        </div>

        {/* Filters */}
        <div className="flex gap-3 mb-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search tasks..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-36">
              <Filter className="w-3 h-3 mr-2" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="in_progress">In Progress</SelectItem>
              <SelectItem value="done">Done</SelectItem>
              <SelectItem value="escalated">Escalated</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Task List */}
        {filtered.length === 0 ? (
          <Card>
            <CardContent className="py-16 text-center text-muted-foreground">
              <ListTodo className="w-10 h-10 mx-auto mb-3 opacity-20" />
              <p>No tasks found</p>
              <p className="text-xs mt-1">Tasks are created when AI agents need human assistance</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {filtered.map(({ task, urgency }) => {
              const bizName = getBizName((task as any).businessId ?? null);
              const u = URGENCY_STYLES[urgency.level];
              const manualPriority = (task as any).priority ?? "auto";
              const sa = (task as any).scheduledAction as { action?: string; campaignId?: number } | null;
              const linkedCampaign = sa?.campaignId ? campaignById.get(sa.campaignId) : undefined;
              return (
                <Card key={task.id} data-focus-id={String(task.id)} className={`overflow-hidden scroll-mt-20 ${urgency.level === "urgent" && task.status !== "done" ? "border-l-2 border-l-red-500" : ""}`}>
                  <div
                    className="flex items-start gap-4 p-4 cursor-pointer hover:bg-muted/20 transition-colors"
                    onClick={() => setExpandedId(expandedId === task.id ? null : task.id)}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {task.status !== "done" && (
                          <Badge variant="outline" className={`text-xs flex items-center gap-1 ${u.chip}`} title={urgency.reason}>
                            <span className={`w-1.5 h-1.5 rounded-full ${u.dot}`} />
                            {u.label}
                          </Badge>
                        )}
                        <span className="font-medium">{task.title}</span>
                        <Badge
                          variant="outline"
                          className={`text-xs flex items-center gap-1 ${STATUS_COLORS[task.status]}`}
                        >
                          {STATUS_ICONS[task.status]}
                          {task.status.replace("_", " ")}
                        </Badge>
                        {linkedCampaign && (
                          <Badge variant="outline" className="text-xs flex items-center gap-1 text-sky-600 border-sky-300">
                            <Mail className="w-3 h-3" />
                            {linkedCampaign.campaignType} ready
                          </Badge>
                        )}
                      </div>
                      {task.status !== "done" && (
                        <p className="text-xs text-muted-foreground mt-1">Why: {urgency.reason}</p>
                      )}
                      <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground flex-wrap">
                        {bizName && isSuperAdmin && (
                          <span className="flex items-center gap-1 text-blue-600">
                            <Building2 className="w-3 h-3" />
                            {bizName}
                          </span>
                        )}
                        {task.dueAt && new Date(task.dueAt).getTime() < Date.now() && task.status !== "done" && (
                          <span className="flex items-center gap-1 text-red-600 font-medium"><Clock className="w-3 h-3" />Overdue</span>
                        )}
                      </div>
                    </div>
                    {expandedId === task.id ? (
                      <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0 mt-1" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0 mt-1" />
                    )}
                  </div>

                  {/* Expanded detail */}
                  {expandedId === task.id && (
                    <div className="border-t bg-muted/20 p-4 space-y-3">
                      {/* The task whole, every fact by its label as the server's display says it (the owner's order, 10-20). */}
                      {wholeRows((task as { shown?: RecordShown | null }).shown).length > 0 && (
                        <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                          {wholeRows((task as { shown?: RecordShown | null }).shown).map((r, i) => (
                            <div key={i} className="min-w-0">
                              <dt className="text-xs text-muted-foreground">{r.name}</dt>
                              <dd className="whitespace-pre-wrap break-words">{r.meta}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      {/* Linked scheduled campaign, show the actual copy + jump to edit it */}
                      {linkedCampaign && (
                        <div className="rounded-lg border border-sky-300/40 bg-sky-50/60 dark:bg-sky-900/10 p-3">
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <p className="text-xs font-medium text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
                              <Mail className="w-3.5 h-3.5" />
                              Scheduled {linkedCampaign.campaignType} campaign
                              <Badge variant="outline" className="text-[10px] ml-1 capitalize">{linkedCampaign.status}</Badge>
                            </p>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs text-sky-700 border-sky-300"
                              onClick={() => navigate("/marketer")}
                            >
                              Edit in Marketer <ExternalLink className="w-3 h-3 ml-1" />
                            </Button>
                          </div>
                          <p className="text-sm whitespace-pre-wrap leading-relaxed line-clamp-[12] text-foreground/90">{linkedCampaign.content}</p>
                          <p className="text-[11px] text-muted-foreground mt-2">
                            {linkedCampaign.status === "sent"
                              ? "Already sent."
                              : "This is the exact copy that will go out, edit it in the Marketer before the scheduled time."}
                          </p>
                        </div>
                      )}
                      {/* A task that keeps typed facts for the crew (a vacancy's prospects, a move-in's
                          checklist, a brief) is not instructions to read: it is not shown raw. */}
                      {task.instructions && !task.instructions.trimStart().startsWith("{") && (
                        <div>
                          <p className="text-xs font-medium text-muted-foreground mb-1">Instructions</p>
                          <p className="text-sm">{task.instructions}</p>
                        </div>
                      )}

                      {/* Manual priority override (owner), "auto" clears it back to auto-computed */}
                      {!isSuperAdmin && (
                        <div>
                          <Label className="text-xs text-muted-foreground">Priority</Label>
                          <Select
                            value={manualPriority}
                            onValueChange={(v) => setPriority.mutate({ taskId: task.id, priority: v === "auto" ? null : (v as "high" | "medium" | "low") })}
                          >
                            <SelectTrigger className="mt-1 h-8 w-52 text-sm"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {PRIORITY_OPTIONS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          <p className="text-[11px] text-muted-foreground mt-1">Auto ranks by due date, status and age. Override to pin it.</p>
                        </div>
                      )}

                      {/* Notes field */}
                      <div>
                        <Label className="text-xs text-muted-foreground">Note (optional)</Label>
                        <Textarea
                          className="mt-1 text-sm h-16 resize-none"
                          placeholder="Add a note..."
                          value={noteMap[task.id] ?? ""}
                          onChange={e => setNoteMap(prev => ({ ...prev, [task.id]: e.target.value }))}
                        />
                      </div>
                      <div className="flex gap-2 flex-wrap">
                        {!isSuperAdmin && task.status !== "done" && (
                          <Button
                            size="sm"
                            className="text-xs"
                            onClick={() => { setRunningId(task.id); runNow.mutate({ taskId: task.id }); }}
                            disabled={runningId === task.id}
                          >
                            {runningId === task.id ? "Working…" : "Do it now"}
                          </Button>
                        )}
                        {task.status !== "in_progress" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-blue-600 border-blue-300"
                            onClick={() => setStatus(task, "in_progress")}
                            disabled={statusPending}
                          >
                            Mark In Progress
                          </Button>
                        )}
                        {task.status !== "done" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-green-600 border-green-300"
                            onClick={() => setStatus(task, "done")}
                            disabled={statusPending}
                          >
                            <CheckCircle2 className="w-3 h-3 mr-1" />
                            Mark Done
                          </Button>
                        )}
                        {task.status !== "escalated" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-red-600 border-red-300"
                            onClick={() => setStatus(task, "escalated")}
                            disabled={statusPending}
                          >
                            Escalate
                          </Button>
                        )}
                        {/* Delete / stop, for a scheduled task this also cancels the send */}
                        {confirmDeleteId === task.id ? (
                          <div className="flex items-center gap-2 ml-auto">
                            <span className="text-xs text-muted-foreground">
                              {linkedCampaign && linkedCampaign.status === "scheduled" ? "Delete & cancel the scheduled send?" : "Delete this task?"}
                            </span>
                            <Button size="sm" variant="destructive" className="h-8" onClick={() => deleteTask(task)} disabled={deletePending}>
                              {deletePending ? "Deleting…" : "Yes, delete"}
                            </Button>
                            <Button size="sm" variant="ghost" className="h-8" onClick={() => setConfirmDeleteId(null)} disabled={deletePending}>
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-muted-foreground hover:text-red-600 ml-auto"
                            onClick={() => setConfirmDeleteId(task.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5 mr-1" />
                            {linkedCampaign && linkedCampaign.status === "scheduled" ? "Stop & delete" : "Delete"}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Task Modal (super admin only) */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create New Task</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {isSuperAdmin && (
              <div>
                <Label>Business</Label>
                <Select value={createForm.businessId} onValueChange={v => setCreateForm(f => ({ ...f, businessId: v }))}>
                  <SelectTrigger className="mt-1">
                    <SelectValue placeholder="Select business..." />
                  </SelectTrigger>
                  <SelectContent>
                    {allBusinesses.map(b => (
                      <SelectItem key={b.id} value={String(b.id)}>{b.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div>
              <Label>Title</Label>
              <Input
                className="mt-1"
                placeholder="e.g. Update Yelp business hours"
                value={createForm.title}
                onChange={e => setCreateForm(f => ({ ...f, title: e.target.value }))}
              />
            </div>
            <div>
              <Label>Platform (optional)</Label>
              <Input
                className="mt-1"
                placeholder="e.g. Yelp, Facebook, Google"
                value={createForm.platform}
                onChange={e => setCreateForm(f => ({ ...f, platform: e.target.value }))}
              />
            </div>
            <div>
              <Label>Description (optional)</Label>
              <Textarea
                className="mt-1 h-20 resize-none"
                placeholder="Describe what needs to be done..."
                value={createForm.description}
                onChange={e => setCreateForm(f => ({ ...f, description: e.target.value }))}
              />
            </div>
            <div>
              <Label>Instructions (optional)</Label>
              <Textarea
                className="mt-1 h-16 resize-none"
                placeholder="Step-by-step details..."
                value={createForm.instructions}
                onChange={e => setCreateForm(f => ({ ...f, instructions: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button
              onClick={() => {
                if (!createForm.title) {
                  toast.error("Title is required");
                  return;
                }
                if (isSuperAdmin) {
                  if (!createForm.businessId) {
                    toast.error("Select a business");
                    return;
                  }
                  createTask.mutate({
                    businessId: Number(createForm.businessId),
                    title: createForm.title,
                    description: createForm.description || undefined,
                    platform: createForm.platform || undefined,
                    instructions: createForm.instructions || undefined,
                  });
                } else {
                  createMine.mutate({
                    title: createForm.title,
                    description: createForm.description || undefined,
                    platform: createForm.platform || undefined,
                    instructions: createForm.instructions || undefined,
                  });
                }
              }}
              disabled={createTask.isPending || createMine.isPending}
            >
              {createTask.isPending || createMine.isPending ? "Creating..." : "Create Task"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
