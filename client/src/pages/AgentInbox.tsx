import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { MessageCircle, User, Bot, Headphones, Send, X, Clock } from "lucide-react";
import { useLocation } from "wouter";

export default function AgentInbox() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [reply, setReply] = useState("");
  const utils = trpc.useUtils();

  if (user?.role !== "admin" && !(user as any)?.isSuperAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <MessageCircle className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
          <h1 className="text-xl font-bold">Access Denied</h1>
          <Button className="mt-4" onClick={() => navigate("/dashboard")}>Back</Button>
        </div>
      </div>
    );
  }

  const { data: sessions = [], isLoading } = trpc.supportChat.listActiveSessions.useQuery(undefined, {
    refetchInterval: 10000,
  });

  const { data: sessionData } = trpc.supportChat.getSessionWithMessages.useQuery(
    { sessionId: selectedSessionId! },
    { enabled: !!selectedSessionId, refetchInterval: 5000 }
  );

  const agentReply = trpc.supportChat.agentReply.useMutation({
    onSuccess: () => {
      utils.supportChat.getSessionWithMessages.invalidate({ sessionId: selectedSessionId! });
      setReply("");
      toast.success("Reply sent");
    },
    onError: (e) => toast.error(e.message),
  });

  const closeSession = trpc.supportChat.closeSession.useMutation({
    onSuccess: () => {
      utils.supportChat.listActiveSessions.invalidate();
      setSelectedSessionId(null);
      toast.success("Session closed");
    },
  });

  const statusColor = (status: string) => {
    if (status === "escalated") return "bg-yellow-100 text-yellow-700 border-yellow-200";
    if (status === "closed") return "bg-gray-100 text-gray-600 border-gray-200";
    return "bg-green-100 text-green-700 border-green-200";
  };

  const activeSessions = sessions.filter(s => s.status !== "closed");
  const closedSessions = sessions.filter(s => s.status === "closed");

  return (
    <div className="min-h-screen bg-background">
      <div className="border-b bg-card px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center gap-3">
          <MessageCircle className="w-6 h-6 text-primary" />
          <div>
            <h1 className="text-xl font-bold">Agent Inbox</h1>
            <p className="text-xs text-muted-foreground">Live chat sessions from example.com visitors</p>
          </div>
          <Badge className="ml-auto" variant={activeSessions.filter(s => s.status === "escalated").length > 0 ? "destructive" : "secondary"}>
            {activeSessions.filter(s => s.status === "escalated").length} needs attention
          </Badge>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Session List */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Sessions ({activeSessions.length})</CardTitle>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <p className="text-center text-muted-foreground py-6 text-sm">Loading...</p>
              ) : sessions.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <MessageCircle className="w-8 h-8 mx-auto mb-2 opacity-30" />
                  <p className="text-sm">No chat sessions yet</p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[500px] overflow-y-auto">
                  {[...activeSessions, ...closedSessions].map(s => (
                    <button
                      key={s.id}
                      onClick={() => setSelectedSessionId(s.id)}
                      className={`w-full flex items-start gap-3 p-3 rounded-lg border text-left transition-colors ${
                        selectedSessionId === s.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
                      }`}
                    >
                      <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center shrink-0">
                        <User className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-sm truncate">{s.visitorName ?? "Anonymous"}</span>
                          <span className={`text-xs px-1.5 py-0.5 rounded-full border capitalize ${statusColor(s.status)}`}>{s.status}</span>
                        </div>
                        <div className="text-xs text-muted-foreground truncate">{s.visitorEmail ?? "No email"}</div>
                        <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                          <Clock className="w-3 h-3" />
                          {new Date(s.createdAt).toLocaleString()}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Chat View */}
          <div className="lg:col-span-2">
            {selectedSessionId && sessionData ? (
              <Card className="flex flex-col" style={{ height: "600px" }}>
                <CardHeader className="pb-3 shrink-0">
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-base">{sessionData.session.visitorName ?? "Anonymous"}</CardTitle>
                      <p className="text-xs text-muted-foreground">{sessionData.session.visitorEmail ?? "No email"}</p>
                    </div>
                    <div className="flex gap-2">
                      <Badge className={`capitalize ${statusColor(sessionData.session.status)}`}>{sessionData.session.status}</Badge>
                      {sessionData.session.status !== "closed" && (
                        <Button variant="outline" size="sm" onClick={() => closeSession.mutate({ sessionId: selectedSessionId })}>
                          <X className="w-3 h-3 mr-1" />
                          Close
                        </Button>
                      )}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="flex-1 overflow-y-auto space-y-3 pb-0">
                  {sessionData.messages.map((m, i) => (
                    <div key={i} className={`flex gap-2 ${m.role === "visitor" ? "flex-row-reverse" : ""}`}>
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                        m.role === "visitor" ? "bg-primary text-primary-foreground" :
                        m.role === "agent" ? "bg-green-500 text-white" : "bg-muted"
                      }`}>
                        {m.role === "visitor" ? <User className="w-3.5 h-3.5" /> :
                         m.role === "agent" ? <Headphones className="w-3.5 h-3.5" /> :
                         <Bot className="w-3.5 h-3.5" />}
                      </div>
                      <div className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm ${
                        m.role === "visitor" ? "bg-primary text-primary-foreground rounded-tr-sm" : "bg-muted rounded-tl-sm"
                      }`}>
                        {m.role === "agent" && <div className="text-xs font-semibold text-green-600 mb-1">You</div>}
                        {m.role === "ai" && <div className="text-xs font-semibold text-blue-500 mb-1">Cram AI</div>}
                        {m.content}
                        <div className="text-xs opacity-60 mt-1">{new Date(m.createdAt).toLocaleTimeString()}</div>
                      </div>
                    </div>
                  ))}
                </CardContent>
                {sessionData.session.status !== "closed" && (
                  <div className="p-4 border-t flex gap-2 shrink-0">
                    <Input
                      placeholder="Type your reply..."
                      value={reply}
                      onChange={e => setReply(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (reply.trim()) agentReply.mutate({ sessionId: selectedSessionId, message: reply }); }}}
                      className="text-sm"
                    />
                    <Button
                      disabled={!reply.trim() || agentReply.isPending}
                      onClick={() => agentReply.mutate({ sessionId: selectedSessionId, message: reply })}
                    >
                      <Send className="w-4 h-4" />
                    </Button>
                  </div>
                )}
              </Card>
            ) : (
              <Card>
                <CardContent className="py-20 text-center text-muted-foreground">
                  <MessageCircle className="w-10 h-10 mx-auto mb-3 opacity-30" />
                  <p>Select a session to view the conversation</p>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
