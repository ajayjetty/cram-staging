import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Voice input via the browser's built-in Web Speech API (SpeechRecognition).
 * Zero cost, no backend, no API key, the browser transcribes locally/via its
 * own engine and hands us the text. Gracefully reports `supported: false` on
 * browsers without it (e.g. Firefox) so the caller can hide the mic.
 *
 * `onTranscript(text, isFinal)` fires as the user speaks: interim updates while
 * talking, then a final result. The caller decides what to do with the text
 * (e.g. drop it into the command bar).
 */
export type SpeechToText = {
  supported: boolean;
  listening: boolean;
  /** The browser refused the microphone (denied, or no device). Cleared on the next start. */
  blocked: boolean;
  start: () => void;
  stop: () => void;
};

export function useSpeechToText(onTranscript: (text: string, isFinal: boolean) => void): SpeechToText {
  const [listening, setListening] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const recRef = useRef<any>(null);
  const cbRef = useRef(onTranscript);
  cbRef.current = onTranscript;
  // Speech finalized so far this session, kept across natural pauses AND the
  // browser's auto-restarts, so earlier words are never lost.
  const finalTextRef = useRef("");
  // True once the USER explicitly stops, so onend knows not to auto-restart.
  const manualStopRef = useRef(false);

  const supported =
    typeof window !== "undefined" &&
    !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  const stop = useCallback(() => {
    manualStopRef.current = true;
    try { recRef.current?.stop(); } catch { /* already stopped */ }
    setListening(false);
  }, []);

  const start = useCallback(() => {
    if (!supported) return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = "en-US";
    rec.interimResults = true;
    // Keep the mic open through natural pauses, the owner should be able to
    // finish a full thought (or several sentences) before it stops. Was
    // `false`, which cut off at the first pause ("doesn't let me finish").
    rec.continuous = true;
    rec.maxAlternatives = 1;
    manualStopRef.current = false;
    finalTextRef.current = "";
    setBlocked(false);

    rec.onresult = (e: any) => {
      let interim = "";
      let gotFinal = false;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const chunk = e.results[i][0]?.transcript ?? "";
        if (e.results[i].isFinal) { finalTextRef.current += (finalTextRef.current ? " " : "") + chunk.trim(); gotFinal = true; }
        else interim += chunk;
      }
      // Always hand back the FULL accumulated transcript (committed + interim),
      // so the caller can mirror live speech without losing pre-pause words.
      const full = (finalTextRef.current + (interim ? " " + interim : "")).trim();
      if (full) cbRef.current(full, gotFinal);
    };
    rec.onerror = (ev: any) => {
      // Fatal errors (denied mic / no device) end the session; transient ones
      // like "no-speech" fall through to onend, which auto-restarts.
      const err = ev?.error;
      if (err === "not-allowed" || err === "service-not-allowed" || err === "audio-capture") {
        manualStopRef.current = true;
        setListening(false);
        setBlocked(true);
      }
    };
    rec.onend = () => {
      // Chrome ends recognition after a short silence even with continuous=true.
      // Restart automatically until the user actually stops.
      if (!manualStopRef.current) {
        try { rec.start(); return; } catch { /* fall through to stop */ }
      }
      setListening(false);
    };

    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  }, [supported]);

  // Stop any in-flight recognition when the component unmounts.
  useEffect(() => () => { manualStopRef.current = true; try { recRef.current?.abort?.(); } catch { /* noop */ } }, []);

  return { supported, listening, blocked, start, stop };
}
