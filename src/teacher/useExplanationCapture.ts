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
  const [audioUrl, setAudioUrl] = useState<string>();
  const [notice, setNotice] = useState("");
  const startTime = useRef<number | null>(null);
  const endTime = useRef<number | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const recognizer = useRef<Recognition | null>(null);
  const dictationDone = useRef<Promise<void> | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const generation = useRef(0);
  const live = useRef(false);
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
    setPhase("idle");
    setTranscript("");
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

  function stop() {
    clearTimeout(timer.current);
    endTime.current = clock.current();
    setPhase("finishing");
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
    recognition.interimResults = false;
    recognition.onresult = event => {
      if (!isCurrent() || recognizer.current !== recognition) return;
      const words: string[] = [];
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (!event.results[i].isFinal) continue;
        const phrase = event.results[i][0].transcript.trim();
        if (phrase && !wordsHandler.current?.(phrase)) words.push(phrase);
      }
      if (words.length) setTranscript(old => [old, ...words].filter(Boolean).join(" ").slice(0, 4000));
    };
    dictationDone.current = new Promise<void>(resolve => {
      const ended = () => {
        resolve();
        if (recognizer.current !== recognition) return;
        recognizer.current = null;
        dictationDone.current = null;
        if (isCurrent() && !canRecord) {
          clearTimeout(timer.current);
          endTime.current ??= clock.current();
          setPhase("idle");
        }
      };
      recognition.onend = ended;
      recognition.onerror = () => {
        if (isCurrent() && recognizer.current === recognition) {
          setNotice("Live transcription is unavailable. Type the explanation before saving.");
        }
        ended();
      };
    });
    recognition.start();
  }

  async function start() {
    const attempt = ++generation.current;
    setPhase("requesting");
    setNotice("");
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
      setPhase("recording");
      timer.current = setTimeout(stop, 30000);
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
      dispose();
      setPhase("idle");
      setNotice(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Microphone access was declined. You can type your explanation below."
        : "The microphone could not start. You can type your explanation below.");
    }
  }

  return {
    transcript, audioUrl, notice, phase, canRecord, canDictate: Boolean(RecognitionApi), canCapture: canRecord || Boolean(RecognitionApi),
    editTranscript, start, stop, reset, cancelRequest,
    times: () => {
      const end = endTime.current ?? clock.current();
      return { start: startTime.current ?? end, end };
    },
  };
}
