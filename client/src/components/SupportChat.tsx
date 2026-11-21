import { useState, useRef, useEffect } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { MessageCircle, X, Send, User, Bot, Headphones, ChevronDown, Mail, ArrowRight } from "lucide-react";

interface Message {
  role: "visitor" | "ai" | "agent";
  content: string;
  timestamp: Date;
}

// Simple email validation
function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()); // parse-only: email syntax
}

export default function SupportChat() {
  const [open, setOpen] = useState(false);
  const [sessionId, setSessionId] = useState<number | null>(null);
  // The session's own key, handed back when the chat starts: its number alone opens nothing.
  const [sessionKey, setSessionKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [visitorName, setVisitorName] = useState("");
  const [visitorEmail, setVisitorEmail] = useState("");
  // "gate" = email capture screen, "intro" = quick-start, "chat" = active chat
  const [step, setStep] = useState<"gate" | "intro" | "chat">("gate");
  const [emailInput, setEmailInput] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [emailError, setEmailError] = useState("");
  const [sending, setSending] = useState(false);
  const [escalated, setEscalated] = useState(false);
  const [unread, setUnread] = useState(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);

  // Poll for new messages when escalated (human agent may reply)
  const { data: pollData } = trpc.supportChat.getMessages.useQuery(
    { sessionId: sessionId!, key: sessionKey ?? undefined },
    {
      enabled: !!sessionId && !!sessionKey && escalated,
      refetchInterval: 5000,
    }
  );

  useEffect(() => {
    if (!pollData) return;
    const serverMsgs = pollData.messages.map(m => ({
      role: m.role as "visitor" | "ai" | "agent",
      content: m.content,
      timestamp: new Date(m.createdAt),
    }));
    if (serverMsgs.length > messages.length) {
      setMessages(serverMsgs);
      if (!open) setUnread(prev => prev + (serverMsgs.length - messages.length));
    }
  }, [pollData]);

  useEffect(() => {
    if (open) {
      setUnread(0);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
      if (step === "gate") {
        setTimeout(() => emailInputRef.current?.focus(), 150);
      } else {
        setTimeout(() => inputRef.current?.focus(), 150);
      }
    }
  }, [open, messages, step]);

  const startSession = trpc.supportChat.startSession.useMutation({
    onSuccess: (data) => {
      setSessionId(data.sessionId);
      setSessionKey(data.key);
      setMessages([
        { role: "visitor", content: input, timestamp: new Date() },
        ...(data.aiReply ? [{ role: "ai" as const, content: data.aiReply, timestamp: new Date() }] : []),
      ]);
      setInput("");
      setStep("chat");
      setSending(false);
    },
    onError: (e) => { setSending(false); toast.error(e.message); },
  });

  const sendMessage = trpc.supportChat.sendMessage.useMutation({
    onSuccess: (data) => {
      if (data.aiReply) {
        setMessages(prev => [...prev, { role: "ai", content: data.aiReply!, timestamp: new Date() }]);
      }
      if (data.escalated) setEscalated(true);
      setSending(false);
    },
    // A message the server did not take is taken back off the screen, not left as if sent.
    onError: (e) => {
      setSending(false);
      setMessages(prev => (prev.length && prev[prev.length - 1].role === "visitor" ? prev.slice(0, -1) : prev));
      toast.error(e.message);
    },
  });

  const escalateToHuman = trpc.supportChat.escalateToHuman.useMutation({
    onSuccess: () => {
      setEscalated(true);
      setMessages(prev => [...prev, {
        role: "ai",
        content: "I've connected you with a member of our team. They'll be with you shortly!",
        timestamp: new Date(),
      }]);
    },
    onError: (e) => toast.error(e.message),
  });

  // Step 1: Validate email and advance to intro
  const handleEmailSubmit = () => {
    const email = emailInput.trim();
    const name = nameInput.trim();
    if (!email) {
      setEmailError("Please enter your email to continue.");
      return;
    }
    if (!isValidEmail(email)) {
      setEmailError("Please enter a valid email address.");
      return;
    }
    setEmailError("");
    setVisitorEmail(email);
    setVisitorName(name);
    setStep("intro");
  };

  const handleEmailKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") { e.preventDefault(); handleEmailSubmit(); }
  };

  const handleSend = () => {
    const msg = input.trim();
    if (!msg || sending) return;
    setSending(true);
    setMessages(prev => [...prev, { role: "visitor", content: msg, timestamp: new Date() }]);
    setInput("");

    if (!sessionId) {
      startSession.mutate({ initialMessage: msg, visitorName: visitorName || undefined, visitorEmail: visitorEmail || undefined });
    } else {
      sendMessage.mutate({ sessionId, key: sessionKey ?? undefined, message: msg, visitorName: visitorName || undefined, visitorEmail: visitorEmail || undefined });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  // Quick question click, go straight to chat
  const handleQuickQuestion = (q: string) => {
    setInput(q);
    // Use a small delay so input state is set before sending
    setTimeout(() => {
      const msg = q.trim();
      if (!msg || sending) return;
      setSending(true);
      setMessages(prev => [...prev, { role: "visitor", content: msg, timestamp: new Date() }]);
      setInput("");
      startSession.mutate({ initialMessage: msg, visitorName: visitorName || undefined, visitorEmail: visitorEmail || undefined });
    }, 50);
  };

  return (
    <>
      {/* Floating Button */}
      <div className="fixed bottom-6 right-6 z-50">
        {!open && (
          <button
            onClick={() => setOpen(true)}
            className="relative w-14 h-14 rounded-full bg-[#111111] text-white shadow-lg hover:shadow-xl transition-all hover:scale-105 active:scale-95 flex items-center justify-center"
          >
            <MessageCircle className="w-6 h-6" />
            {unread > 0 && (
              <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center font-bold">
                {unread}
              </span>
            )}
          </button>
        )}

        {/* Chat Window */}
        {open && (
          <div className="w-80 sm:w-96 bg-background border rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            style={{ height: "520px", animation: "slideUp 0.2s cubic-bezier(0.23,1,0.32,1)" }}>

            {/* Header */}
            <div className="bg-[#111111] text-white px-4 py-3 flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-primary-foreground/20 flex items-center justify-center">
                <Bot className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <div className="font-semibold text-sm">Cram AI</div>
                <div className="text-xs opacity-80 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-400 inline-block" />
                  {escalated ? "Connected to team" : "Online · Typically replies instantly"}
                </div>
              </div>
              <button onClick={() => setOpen(false)} className="opacity-80 hover:opacity-100 transition-opacity">
                <ChevronDown className="w-5 h-5" />
              </button>
            </div>

            {/* ── Gate Step: Email capture ── */}
            {step === "gate" && (
              <div className="flex-1 p-5 flex flex-col justify-between">
                <div>
                  <div className="bg-muted rounded-2xl rounded-tl-sm p-3 text-sm mb-5">
                    👋 Hi there! Before we chat, drop your email so we can follow up if we get disconnected.
                  </div>
                  <div className="space-y-3">
                    <div>
                      <label className="text-xs font-medium text-muted-foreground mb-1 block">Your name (optional)</label>
                      <Input
                        placeholder="Jane Smith"
                        value={nameInput}
                        onChange={e => setNameInput(e.target.value)}
                        onKeyDown={handleEmailKeyDown}
                        className="text-sm"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-muted-foreground mb-1 block">
                        Email address <span className="text-red-500">*</span>
                      </label>
                      <Input
                        ref={emailInputRef}
                        type="email"
                        placeholder="you@example.com"
                        value={emailInput}
                        onChange={e => { setEmailInput(e.target.value); setEmailError(""); }}
                        onKeyDown={handleEmailKeyDown}
                        className={`text-sm ${emailError ? "border-red-500 focus-visible:ring-red-500" : ""}`}
                      />
                      {emailError && (
                        <p className="text-xs text-red-500 mt-1">{emailError}</p>
                      )}
                    </div>
                  </div>
                </div>
                <Button
                  className="w-full mt-4 gap-2"
                  onClick={handleEmailSubmit}
                  disabled={!emailInput.trim()}
                >
                  Start Chat <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            )}

            {/* ── Intro Step: Quick questions ── */}
            {step === "intro" && (
              <div className="flex-1 p-4 flex flex-col justify-between">
                <div>
                  <div className="bg-muted rounded-2xl rounded-tl-sm p-3 text-sm mb-4">
                    👋 Hi{visitorName ? ` ${visitorName}` : ""}! I'm the Cram assistant. I can answer questions about Cram and how it runs the work of a business. What can I help you with?
                  </div>
                  <div className="space-y-2">
                    {["How does Cram work?", "What can it do for my business?", "I want to talk to someone"].map(q => (
                      <button
                        key={q}
                        onClick={() => handleQuickQuestion(q)}
                        className="w-full text-left text-sm px-3 py-2 rounded-lg border hover:bg-muted transition-colors"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex gap-2 mt-4">
                  <Input
                    ref={inputRef}
                    placeholder="Type a message..."
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    className="text-sm"
                  />
                  <Button size="sm" disabled={!input.trim() || sending} onClick={handleSend}>
                    <Send className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            )}

            {/* ── Chat Step ── */}
            {step === "chat" && (
              <>
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {messages.map((m, i) => (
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
                        m.role === "visitor"
                          ? "bg-primary text-primary-foreground rounded-tr-sm"
                          : "bg-muted rounded-tl-sm"
                      }`}>
                        {m.role === "agent" && <div className="text-xs font-semibold text-green-600 mb-1">Team</div>}
                        {m.content}
                      </div>
                    </div>
                  ))}
                  {sending && (
                    <div className="flex gap-2">
                      <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center">
                        <Bot className="w-3.5 h-3.5" />
                      </div>
                      <div className="bg-muted rounded-2xl rounded-tl-sm px-4 py-3">
                        <div className="flex gap-1">
                          {[0, 1, 2].map(i => (
                            <div key={i} className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50 animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                  <div ref={bottomRef} />
                </div>

                {/* Footer */}
                <div className="p-3 border-t space-y-2">
                  {!escalated && (
                    <button
                      onClick={() => escalateToHuman.mutate({ sessionId: sessionId!, key: sessionKey ?? undefined, visitorName: visitorName || undefined, visitorEmail: visitorEmail || undefined })}
                      className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center gap-1"
                    >
                      <Headphones className="w-3 h-3" />
                      Talk to a human
                    </button>
                  )}
                  <div className="flex gap-2">
                    <Input
                      ref={inputRef}
                      placeholder="Type a message..."
                      value={input}
                      onChange={e => setInput(e.target.value)}
                      onKeyDown={handleKeyDown}
                      className="text-sm"
                    />
                    <Button size="sm" disabled={!input.trim() || sending} onClick={handleSend}>
                      <Send className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <style>{`
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(16px) scale(0.97); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
    </>
  );
}
