import { useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

const maxClipBytes = 1024 * 1024;
/** The longest single clip. Recording from the board saves each clip and carries on in a new one. */
export const clipLimitMs = 30_000;
// Browsers stop recognising after a long pause. While the microphone still records, listening resumes up to this many times.
const maxRestarts = 20;

/** Why the last recording ended: the teacher stopped it, it reached the clip limit, or the microphone failed. */
export type CaptureEnd = "stop" | "limit" | "error";

function asDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Could not read the recording."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Records one spoken explanation with its transcript. onWords receives each finished phrase and
 * returns true when the phrase was an instruction, such as "undo", that should not join the transcript.
 */
export function useExplanationCapture(now: () => number, language: "en" | "ta", onWords?: (words: string) => boolean) {
  const [phase, setPhase] = useState<"idle" | "requesting" | "recording" | "finishing">("idle");
  const [transcript, setTranscript] = useState("");
  // Words the browser has heard but not yet finished recognising.
  const [interim, setInterim] = useState("");
  const [audioUrl, setAudioUrl] = useState<string>();
  const [notice, setNotice] = useState("");
  // When the current recording began, by performance.now(), for its clock.
  const [since, setSince] = useState<number | null>(null);
  const startTime = useRef<number | null>(null);
  const endTime = useRef<number | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const recognizer = useRef<Recognition | null>(null);
  const dictationDone = useRef<Promise<void> | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const generation = useRef(0);
  const live = useRef(false);
  const stopping = useRef(false);
  const ending = useRef<CaptureEnd>("stop");
  const restarts = useRef(0);
  const clock = useRef(now);
  clock.current = now;
  const wordsHandler = useRef(onWords);
  wordsHandler.current = onWords;
  const speechWindow = window as SpeechWindow;
  const RecognitionApi = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
  const canRecord = typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

  function dispose() {
    clearTimeout(timer.current);
    if (recognizer.current) {
      recognizer.current.onresult = null;
      recognizer.current.onerror = null;
      recognizer.current.onend = null;
      try { recognizer.current.abort(); } catch { /* Already stopped. */ }
    }
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    stream.current?.getTracks().forEach(track => track.stop());
    recognizer.current = null;
    dictationDone.current = null;
    recorder.current = null;
    stream.current = null;
  }

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      generation.current++;
      dispose();
    };
  }, []);

  function reset() {
    generation.current++;
    dispose();
    startTime.current = null;
    endTime.current = null;
    stopping.current = false;
    setPhase("idle");
    setTranscript("");
    setInterim("");
    setSince(null);
    setAudioUrl(undefined);
    setNotice("");
  }

  function editTranscript(value: string) {
    if (startTime.current === null && value.trim()) startTime.current = clock.current();
    setTranscript(value);
  }

  function cancelRequest() {
    generation.current++;
    dispose();
    ending.current = "stop";
    setPhase("idle");
    setNotice("Microphone request cancelled.");
  }

  async function finishDictation() {
    const recognition = recognizer.current;
    if (!recognition) return;
    const done = dictationDone.current;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      recognition.stop();
      // stop() can deliver the final words asynchronously, before the end event.
      if (done) await Promise.race([done, new Promise<void>(resolve => { deadline = setTimeout(resolve, 1500); })]);
    } catch { /* The provider may already be disconnected. */ }
    finally {
      clearTimeout(deadline);
      if (recognizer.current === recognition) {
        recognition.onresult = recognition.onerror = recognition.onend = null;
        recognizer.current = null;
        dictationDone.current = null;
        try { recognition.abort(); } catch { /* Already ended. */ }
      }
    }
  }

  function stop(reason: "stop" | "limit" = "stop") {
    if (stopping.current) return;
    stopping.current = true;
    ending.current = reason;
    clearTimeout(timer.current);
    endTime.current = clock.current();
    setPhase("finishing");
    setInterim("");
    if (recorder.current && recorder.current.state !== "inactive") {
      recorder.current.stop();
    } else {
      const attempt = generation.current;
      void finishDictation().then(() => { if (live.current && attempt === generation.current) setPhase("idle"); });
    }
  }

  function listenForTranscript(recognition: Recognition, isCurrent: () => boolean) {
    recognizer.current = recognition;
    recognition.lang = language === "ta" ? "ta-IN" : "en-IN";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = event => {
      if (!isCurrent() || recognizer.current !== recognition) return;
      const words: string[] = [];
      let unfinished = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const phrase = event.results[i][0].transcript.trim();
        if (!event.results[i].isFinal) {
          unfinished = [unfinished, phrase].filter(Boolean).join(" ");
          continue;
        }
        if (phrase && !wordsHandler.current?.(phrase)) words.push(phrase);
      }
      setInterim(unfinished);
      if (words.length) setTranscript(old => [old, ...words].filter(Boolean).join(" ").slice(0, 4000));
    };
    dictationDone.current = new Promise<void>(resolve => {
      const ended = (canResume: boolean) => {
        resolve();
        if (recognizer.current !== recognition) return;
        recognizer.current = null;
        dictationDone.current = null;
        if (!isCurrent()) return;
        setInterim("");
        // A pause ended recognition while the microphone still records: listen again.
        if (canResume && RecognitionApi && !stopping.current && recorder.current?.state === "recording" && restarts.current < maxRestarts) {
          restarts.current++;
          try { listenForTranscript(new RecognitionApi(), isCurrent); } catch { /* The audio clip still records. */ }
          return;
        }
        if (!canRecord) {
          clearTimeout(timer.current);
          endTime.current ??= clock.current();
          setPhase("idle");
        }
      };
      recognition.onend = () => ended(true);
      recognition.onerror = event => {
        // Silence is not a failure. The end event follows, and listening resumes.
        if (event.error === "no-speech") return;
        if (isCurrent() && recognizer.current === recognition && event.error !== "aborted") {
          setNotice("Live transcription is unavailable. Type the explanation before saving.");
        }
        ended(false);
      };
    });
    recognition.start();
  }

  async function start() {
    const attempt = ++generation.current;
    stopping.current = false;
    ending.current = "stop";
    restarts.current = 0;
    setPhase("requesting");
    setNotice("");
    setInterim("");
    const isCurrent = () => attempt === generation.current && live.current;
    try {
      if (canRecord) {
        const input = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!isCurrent()) {
          input.getTracks().forEach(track => track.stop());
          return;
        }
        stream.current = input;
        const mime = ["audio/webm", "audio/ogg", "audio/mp4"].find(type => MediaRecorder.isTypeSupported(type));
        const recording = new MediaRecorder(input, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64000 });
        const pieces: Blob[] = [];
        recording.ondataavailable = event => { if (event.data.size) pieces.push(event.data); };
        recording.onstop = async () => {
          input.getTracks().forEach(track => track.stop());
          if (!isCurrent()) return;
          clearTimeout(timer.current);
          stopping.current = true;
          if (endTime.current === null) endTime.current = clock.current();
          setPhase("finishing");
          const finalWords = finishDictation();
          const type = recording.mimeType.split(";")[0].toLowerCase();
          const clip = new Blob(pieces, { type });
          try {
            if (!clip.size || clip.size > maxClipBytes || !["audio/webm", "audio/ogg", "audio/mp4"].includes(type)) {
              throw new Error("The browser could not save this audio clip. You can still save its transcript.");
            }
            const url = await asDataUrl(clip);
            if (isCurrent()) setAudioUrl(url);
          } catch (error) {
            if (isCurrent()) setNotice(error instanceof Error ? error.message : "Audio could not be saved.");
          } finally {
            await finalWords;
            if (isCurrent()) setPhase("idle");
          }
        };
        recorder.current = recording;
        recording.start();
      }
      startTime.current = clock.current();
      endTime.current = null;
      setSince(performance.now());
      setPhase("recording");
      timer.current = setTimeout(() => stop("limit"), clipLimitMs);
      if (RecognitionApi) {
        try {
          listenForTranscript(new RecognitionApi(), isCurrent);
        } catch {
          recognizer.current = null;
          dictationDone.current = null;
          if (!canRecord) throw new Error("Voice input is unavailable. Type the explanation below.");
          setNotice("Live transcription is unavailable. Type the explanation before saving.");
        }
      } else {
        setNotice("Audio capture is available. Type the transcript for this recording.");
      }
    } catch (error) {
      if (!isCurrent()) return;
      ending.current = "error";
      dispose();
      setPhase("idle");
      setNotice(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Microphone access was declined. You can type your explanation below."
        : "The microphone could not start. You can type your explanation below.");
    }
  }

  return {
    transcript, interim, audioUrl, notice, phase, since, canRecord, canDictate: Boolean(RecognitionApi),
    canCapture: canRecord || Boolean(RecognitionApi),
    editTranscript, start, stop: () => stop("stop"), reset, cancelRequest,
    /** Why the last recording ended. */
    endedBy: () => ending.current,
    times: () => {
      const end = endTime.current ?? clock.current();
      return { start: startTime.current ?? end, end };
    },
  };
}
