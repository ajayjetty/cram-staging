import { useCallback, useEffect, useRef, useState } from "react";

// Browser voice, no backend. Speech-to-text (SpeechRecognition) so owners can
// SPEAK their tasks/strategies to the crew, plus text-to-speech to hear replies.
// Works in Chrome/Edge/Safari; degrades gracefully (supported=false) elsewhere.

type SR = any;

function getRecognition(): SR | null {
  if (typeof window === "undefined") return null;
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

export function useSpeechToText(opts?: { lang?: string; onFinal?: (text: string) => void }) {
  const [supported] = useState(() => !!getRecognition());
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const recRef = useRef<SR | null>(null);
  const onFinalRef = useRef(opts?.onFinal);
  onFinalRef.current = opts?.onFinal;
  // Committed (finalized) speech accumulated across the whole session, so pauses
  // and browser auto-restarts don't lose earlier words.
  const finalTextRef = useRef("");
  // The latest full transcript (committed + current interim), committed on stop.
  const fullRef = useRef("");
  // True once the USER explicitly stops, so onend knows not to auto-restart.
  const manualStopRef = useRef(false);

  const stop = useCallback(() => {
    manualStopRef.current = true;
    try { recRef.current?.stop(); } catch { /* ignore */ }
    if (fullRef.current) onFinalRef.current?.(fullRef.current);
    setListening(false);
  }, []);

  const start = useCallback(() => {
    const rec = getRecognition();
    if (!rec) return;
    recRef.current = rec;
    rec.lang = opts?.lang ?? "en-US";
    rec.interimResults = true;
    // Keep the mic open through natural pauses, the owner should be able to
    // finish a full thought (or several sentences) before it stops.
    rec.continuous = true;
    manualStopRef.current = false;
    finalTextRef.current = "";
    fullRef.current = "";
    setTranscript("");
    rec.onresult = (e: any) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalTextRef.current += (finalTextRef.current ? " " : "") + t.trim();
        else interim += t;
      }
      const full = (finalTextRef.current + (interim ? " " + interim : "")).trim();
      fullRef.current = full;
      setTranscript(full);
      onFinalRef.current?.(full); // keep the input mirrored to live speech
    };
    rec.onerror = (ev: any) => {
      // A denied mic or unavailable service should end the session; transient
      // errors like "no-speech" are left to onend, which will auto-restart.
      const err = ev?.error;
      if (err === "not-allowed" || err === "service-not-allowed" || err === "audio-capture") {
        manualStopRef.current = true;
        setListening(false);
      }
    };
    rec.onend = () => {
      // Browsers (esp. Chrome) end recognition after a short silence even with
      // continuous=true. Restart automatically until the user actually stops.
      if (!manualStopRef.current) {
        try { rec.start(); return; } catch { /* fall through to stop */ }
      }
      setListening(false);
    };
    try { rec.start(); setListening(true); } catch { setListening(false); }
  }, [opts?.lang]);

  useEffect(() => () => { manualStopRef.current = true; try { recRef.current?.abort?.(); } catch { /* ignore */ } }, []);

  return { supported, listening, transcript, start, stop, toggle: () => (listening ? stop() : start()) };
}

// ── Text-to-speech ────────────────────────────────────────────────────────────
let cachedVoice: SpeechSynthesisVoice | null = null;

function pickVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !window.speechSynthesis) return null;
  if (cachedVoice) return cachedVoice;
  const voices = window.speechSynthesis.getVoices();
  // Prefer a natural en-US voice (Google/Samantha/Natural), else first en, else any.
  // parse-only: browser speech voice names and language codes
  const pref = voices.find((v) => /google us english|samantha|natural|aria|jenny/i.test(v.name) && /en/i.test(v.lang))
    // parse-only: browser speech language codes
    || voices.find((v) => /en-US/i.test(v.lang))
    // parse-only: browser speech language codes
    || voices.find((v) => /^en/i.test(v.lang))
    || voices[0] || null;
  cachedVoice = pref;
  return pref;
}

/** Replies are MARKDOWN. Spoken raw, the synthesizer literally reads "asterisk asterisk"
 *  and every bullet/URL, so strip the syntax down to what a human would actually say. */
export function toSpeech(md: string): string {
  return (md ?? "")
    // parse-only: markdown syntax before speaking
    .replace(/```[\s\S]*?```/g, " ")            // code blocks: skip entirely
    // parse-only: markdown syntax before speaking
    .replace(/`([^`]+)`/g, "$1")                 // inline code
    // parse-only: markdown syntax before speaking
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")       // images
    // parse-only: markdown syntax before speaking
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")     // links → just the label, never the URL
    // parse-only: markdown syntax before speaking
    .replace(/^#{1,6}\s*/gm, "")                 // headings
    // parse-only: markdown syntax before speaking
    .replace(/^\s*[-*+]\s+/gm, "")               // bullets
    // parse-only: markdown syntax before speaking
    .replace(/^\s*\d+\.\s+/gm, "")               // numbered lists
    // parse-only: markdown syntax before speaking
    .replace(/\*\*([^*]+)\*\*/g, "$1")           // bold
    // parse-only: markdown syntax before speaking
    .replace(/(^|\W)\*([^*]+)\*(?=\W|$)/g, "$1$2") // italics
    // parse-only: markdown syntax before speaking
    .replace(/^\s*>\s?/gm, "")                   // blockquotes
    // parse-only: markdown syntax before speaking
    .replace(/^\s*[-–—_]{3,}\s*$/gm, " ")        // rules
    // parse-only: URLs before speaking
    .replace(/https?:\/\/\S+/g, " ")             // bare URLs are unspeakable
    // parse-only: whitespace
    .replace(/\s+/g, " ")
    .trim();
}

export function speak(text: string) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  const say = toSpeech(text);
  if (!say) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(say);
  const v = pickVoice();
  if (v) u.voice = v;
  u.rate = 1.03; u.pitch = 1;
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
}

export function ttsSupported() {
  return typeof window !== "undefined" && !!window.speechSynthesis;
}
