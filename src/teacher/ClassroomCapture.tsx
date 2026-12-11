import { useEffect, useRef, useState } from "react";
import { Camera, Download, ImagePlus, Square, Trash2, Video } from "lucide-react";
import { formatTime, newId, type ClassroomFrame } from "../core";
import { problemText, useWords } from "../i18n";
import { captureBoardImage, maxFrames, maxVideoBytes, validateLocalVideo } from "./classroomMedia";
import StudioDialog from "./StudioDialog";
import "./classroom.css";

type Mode = "idle" | "requesting" | "camera" | "recording" | "finishing" | "clip";
interface Props {
  frames: ClassroomFrame[];
  now: () => number;
  onSave: (frame: ClassroomFrame) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  close: () => void;
}

export default function ClassroomCapture({ frames, now, onSave, onRemove, close }: Props) {
  const { t, tamil } = useWords();
  const [mode, setMode] = useState<Mode>("idle");
  const [cameraConsent, setCameraConsent] = useState(false);
  const [microphone, setMicrophone] = useState(false);
  const [ready, setReady] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [download, setDownload] = useState<{ url: string; name: string } | null>(null);
  const [viewId, setViewId] = useState("");
  const [removeId, setRemoveId] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const objectUrl = useRef("");
  const generation = useRef(0);
  const pendingFile = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const deadline = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);
  const hasCamera = Boolean(navigator.mediaDevices?.getUserMedia);
  const isLive = mode === "camera" || mode === "recording" || mode === "finishing";
  const busy = mode === "requesting" || mode === "finishing" || mode === "recording";
  const selectedFrame = frames.find(frame => frame.id === viewId);

  function release() {
    generation.current++;
    pendingFile.current?.abort();
    clearInterval(timer.current);
    clearTimeout(deadline.current);
    const recording = recorder.current;
    if (recording) {
      recording.ondataavailable = recording.onstop = recording.onerror = null;
      if (recording.state !== "inactive") recording.stop();
    }
    recorder.current = null;
    stream.current?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    stream.current = null;
    if (video.current) {
      video.current.pause();
      video.current.srcObject = null;
      video.current.removeAttribute("src");
      video.current.load();
    }
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = "";
  }

  function clearSource() {
    release();
    setReady(false);
    setDownload(null);
    setMode("idle");
  }

  function finishRecording() {
    const current = recorder.current;
    if (!current || current.state === "inactive") return;
    clearInterval(timer.current);
    clearTimeout(deadline.current);
    setMode("finishing");
    current.stop();
    stream.current?.getTracks().forEach(track => track.stop());
  }

  useEffect(() => {
    alive.current = true;
    function stopHiddenCamera() {
      if (!document.hidden) return;
      if (recorder.current?.state === "recording") finishRecording();
      else if (stream.current) { clearSource(); setNotice(t("Camera stopped while this tab was hidden.", "இந்தத் தாவல் மறைந்திருந்ததால் கேமரா நிறுத்தப்பட்டது.")); }
    }
    document.addEventListener("visibilitychange", stopHiddenCamera);
    return () => {
      alive.current = false;
      document.removeEventListener("visibilitychange", stopHiddenCamera);
      release();
    };
  }, []);

  function showClip(blob: Blob, isRecording: boolean) {
    clearSource();
    const url = URL.createObjectURL(blob);
    objectUrl.current = url;
    if (video.current) {
      video.current.muted = false;
      video.current.src = url;
      video.current.load();
    }
    if (isRecording) setDownload({ url, name: "classroom-recording." + (blob.type.startsWith("video/mp4") ? "mp4" : "webm") });
    setMode("clip");
    setViewId("");
  }

  async function enableCamera() {
    if (!cameraConsent || !hasCamera) return;
    clearSource();
    setMode("requesting"); setNotice(""); setViewId("");
    const ticket = generation.current;
    try {
      const input = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: { ideal: "environment" } },
        audio: microphone,
      });
      if (generation.current !== ticket || !alive.current || document.hidden) {
        input.getTracks().forEach(track => track.stop());
        if (generation.current === ticket && alive.current) { setMode("idle"); setNotice(t("Reopen the camera when this tab is visible.", "இந்தத் தாவல் தெரியும்போது கேமராவை மீண்டும் திறங்கள்.")); }
        return;
      }
      stream.current = input;
      const element = video.current;
      if (!element) { release(); return; }
      input.getVideoTracks().forEach(track => {
        track.onended = () => {
          if (recorder.current?.state === "recording") finishRecording();
          else { clearSource(); setNotice(t("The camera disconnected. You can reconnect or choose a video.", "கேமரா துண்டிக்கப்பட்டது. மீண்டும் இணைக்கலாம், அல்லது ஒரு வீடியோவைத் தேர்ந்தெடுக்கலாம்.")); }
        };
      });
      element.muted = true;
      element.srcObject = input;
      setMode("camera");
      await element.play();
    } catch (error) {
      if (generation.current !== ticket || !alive.current) return;
      clearSource();
      setNotice(error instanceof DOMException && error.name === "NotAllowedError"
        ? t("Camera or microphone access was declined. You can choose a local video.", "கேமரா அல்லது மைக்ரோஃபோன் அனுமதி மறுக்கப்பட்டது. இந்தச் சாதனத்தில் உள்ள வீடியோவைத் தேர்ந்தெடுக்கலாம்.")
        : t("Could not open the camera with these settings. Check the device or choose a local video.", "இந்த அமைப்புகளுடன் கேமராவைத் திறக்க முடியவில்லை. சாதனத்தைச் சரிபாருங்கள், அல்லது இந்தச் சாதனத்தில் உள்ள வீடியோவைத் தேர்ந்தெடுங்கள்."));
    }
  }

  function record() {
    if (!stream.current || typeof MediaRecorder === "undefined") return;
    pendingFile.current?.abort();
    const ticket = generation.current;
    try {
      const mime = ["video/webm", "video/mp4"].find(kind => MediaRecorder.isTypeSupported(kind));
      if (!mime) throw new Error("This browser cannot record WebM or MP4. You can still capture camera images.");
      const session = new MediaRecorder(stream.current, { mimeType: mime, videoBitsPerSecond: 1200000, audioBitsPerSecond: 64000 });
      const parts: Blob[] = [];
      let size = 0;
      session.ondataavailable = event => {
        size += event.data.size;
        if (size <= maxVideoBytes && event.data.size) parts.push(event.data);
        if (size > maxVideoBytes) finishRecording();
      };
      session.onerror = () => {
        if (ticket !== generation.current) return;
        clearSource(); setNotice(t("Recording failed. Reopen the camera or choose a local video.", "பதிவு தோல்வியடைந்தது. கேமராவை மீண்டும் திறங்கள், அல்லது இந்தச் சாதனத்தில் உள்ள வீடியோவைத் தேர்ந்தெடுங்கள்."));
      };
      session.onstop = () => {
        if (ticket !== generation.current || !alive.current) return;
        if (!parts.length || size > maxVideoBytes) {
          clearSource(); setNotice(t("The clip could not be saved within the 20 MiB limit.", "20 MiB வரம்புக்குள் இந்தத் துண்டைச் சேமிக்க முடியவில்லை.")); return;
        }
        showClip(new Blob(parts, { type: mime }), true);
        setNotice(t("Recording ready. Play the clip, save a board image, or download the video before closing.", "பதிவு தயார். மூடும் முன் துண்டை இயக்கலாம், பலகைப் படத்தைச் சேமிக்கலாம், அல்லது வீடியோவைப் பதிவிறக்கலாம்."));
      };
      recorder.current = session;
      session.start(250);
      const started = performance.now();
      setElapsed(0); setMode("recording"); setNotice("");
      timer.current = setInterval(() => setElapsed(Math.min(30000, performance.now() - started)), 250);
      deadline.current = setTimeout(finishRecording, 30000);
    } catch (error) {
      setNotice(problemText(error, t("This browser could not start the recording.", "இந்த உலாவியால் பதிவைத் தொடங்க முடியவில்லை."), tamil));
    }
  }

  async function chooseVideo(file: File) {
    pendingFile.current?.abort();
    const request = new AbortController();
    pendingFile.current = request;
    setNotice("");
    try {
      await validateLocalVideo(file, request.signal);
      if (!request.signal.aborted && alive.current) showClip(file, false);
    } catch (error) {
      if (!request.signal.aborted && alive.current) setNotice(problemText(error, t("Could not read the selected file.", "தேர்ந்தெடுத்த கோப்பைப் படிக்க முடியவில்லை."), tamil));
    } finally {
      if (pendingFile.current === request) pendingFile.current = null;
    }
  }

  async function saveFrame() {
    if (!video.current || !ready || saving || frames.length >= maxFrames) return;
    setSaving(true);
    try {
      const at = now();
      const frame: ClassroomFrame = {
        id: newId(), at, source: mode === "clip" ? "video" : "camera", ...captureBoardImage(video.current),
        ...(mode === "clip" ? { sourceTimeMs: Math.round(video.current.currentTime * 1000) } : {}),
      };
      await onSave(frame);
      if (alive.current) setNotice(t("Board image saved at " + formatTime(at) + ".", formatTime(at) + "-இல் பலகைப் படம் சேமிக்கப்பட்டது."));
    } catch (error) {
      if (alive.current) setNotice(problemText(error, t("Could not save this image.", "இந்தப் படத்தைச் சேமிக்க முடியவில்லை."), tamil));
    } finally { if (alive.current) setSaving(false); }
  }

  async function removeFrame(id: string) {
    setSaving(true);
    try {
      await onRemove(id);
      if (alive.current) { setRemoveId(""); setViewId(""); setNotice(t("Board image removed.", "பலகைப் படம் நீக்கப்பட்டது.")); }
    } catch (error) {
      if (alive.current) setNotice(problemText(error, t("Could not remove this image.", "இந்தப் படத்தை நீக்க முடியவில்லை."), tamil));
    } finally { if (alive.current) setSaving(false); }
  }

  return <StudioDialog title={t("Classroom capture", "வகுப்பறைப் படப்பிடிப்பு")} close={close}>
    <div className="cc-body">
      <p>{t("Review a camera or video on this device. Save selected images to the lesson and publish to share them with students. Source videos stay in your browser. Handwriting and gestures require teacher interpretation.",
        "இந்தச் சாதனத்தின் கேமராவையோ வீடியோவையோ பாருங்கள். தேர்ந்தெடுத்த படங்களைப் பாடத்தில் சேமித்து, வெளியிட்டு மாணவர்களுடன் பகிருங்கள். மூல வீடியோக்கள் உங்கள் உலாவியிலேயே இருக்கும். கையெழுத்தையும் சைகைகளையும் ஆசிரியர்தான் விளக்க வேண்டும்.")}</p>
      <div className="cc-sources">
        {hasCamera ? <>
          <label className="ts-consent"><input type="checkbox" checked={cameraConsent} disabled={busy || isLive}
            onChange={e => setCameraConsent(e.target.checked)}/><span>{t("I consent to camera use for this lesson.", "இந்தப் பாடத்துக்குக் கேமராவைப் பயன்படுத்த ஒப்புக்கொள்கிறேன்.")}</span></label>
          <label className="ts-consent"><input type="checkbox" checked={microphone} disabled={busy || isLive}
            onChange={e => setMicrophone(e.target.checked)}/><span>{t("Include microphone audio. I consent to recording speech.", "மைக்ரோஃபோன் ஒலியையும் சேர். பேச்சைப் பதிவுசெய்ய ஒப்புக்கொள்கிறேன்.")}</span></label>
          {!isLive && <button className="ts-btn" onClick={mode === "requesting" ? clearSource : enableCamera}
            disabled={mode !== "requesting" && !cameraConsent}><Camera size={15}/>{mode === "requesting" ? t("Cancel camera request", "கேமரா கோரிக்கையை ரத்துசெய்") : t("Enable camera", "கேமராவை இயக்கு")}</button>}
        </> : <p>{t("Camera access is unavailable here. Choose a local video for board capture.", "இங்கே கேமராவைப் பயன்படுத்த முடியாது. பலகைப் படத்துக்கு இந்தச் சாதனத்தில் உள்ள வீடியோவைத் தேர்ந்தெடுங்கள்.")}</p>}
        <label className="cc-file">{t("Choose local video", "சாதனத்தில் உள்ள வீடியோவைத் தேர்ந்தெடு")} <span>{t("MP4 or WebM, up to 20 MiB", "MP4 அல்லது WebM, 20 MiB வரை")}</span>
          <input type="file" accept="video/webm,video/mp4" disabled={busy} onChange={e => {
            const file = e.target.files?.[0]; e.target.value = ""; if (file) void chooseVideo(file);
          }}/></label>
      </div>
      <video ref={video} className="cc-video" hidden={!isLive && mode !== "clip"} controls={mode === "clip"} playsInline
        aria-label={isLive ? t("Live classroom camera", "நேரடி வகுப்பறைக் கேமரா") : t("Local classroom video", "சாதனத்தில் உள்ள வகுப்பறை வீடியோ")}
        onLoadedData={() => {
          const element = video.current;
          if (element?.videoWidth && element?.videoHeight) setReady(true);
          else { clearSource(); setNotice(t("This file has no playable video image.", "இந்தக் கோப்பில் இயக்கக்கூடிய வீடியோ படம் இல்லை.")); }
        }}
        onError={() => { if (video.current?.error) { clearSource(); setNotice(t("This browser could not decode the video.", "இந்த உலாவியால் வீடியோவை இயக்க முடியவில்லை.")); } }}/>
      {isLive && <div className="cc-live" role="status"><i/>{mode === "recording" ? t("Recording ", "பதிவாகிறது ") + formatTime(elapsed) + " / 00:30" : mode === "finishing" ? t("Finishing recording…", "பதிவை முடிக்கிறது…") : t("Camera active", "கேமரா இயங்குகிறது")}
        {microphone && t(" · Microphone active", " · மைக்ரோஃபோன் இயங்குகிறது")}</div>}
      <div className="cc-actions">
        {mode === "camera" && <>
          {typeof MediaRecorder !== "undefined" && <button className="ts-btn" disabled={!ready} onClick={record}><Video size={15}/>{t("Record video", "வீடியோ பதிவுசெய்")}</button>}
          <button className="ts-btn" onClick={clearSource}>{t("Turn camera off", "கேமராவை நிறுத்து")}</button>
        </>}
        {mode === "recording" && <button className="ts-btn" onClick={finishRecording}><Square size={13}/>{t("Stop recording", "பதிவை நிறுத்து")}</button>}
        {(isLive || mode === "clip") && <button className="ts-btn ts-primary" disabled={!ready || saving || mode === "finishing" || frames.length >= maxFrames}
          onClick={saveFrame}><ImagePlus size={15}/>{saving ? t("Saving…", "சேமிக்கிறது…") : t("Save board image", "பலகைப் படத்தைச் சேமி")}</button>}
        {download && <a className="ts-btn" href={download.url} download={download.name}><Download size={15}/>{t("Download recording", "பதிவைப் பதிவிறக்கு")}</a>}
      </div>
      {mode === "camera" && <p className="ts-hint">{typeof MediaRecorder !== "undefined" ? t("Record up to 30 seconds. The camera switches off when the recording ends.", "30 வினாடி வரை பதிவுசெய்யலாம். பதிவு முடிந்ததும் கேமரா நின்றுவிடும்.") : t("Video recording is unavailable in this browser. You can save board images.", "இந்த உலாவியில் வீடியோ பதிவுசெய்ய முடியாது. பலகைப் படங்களைச் சேமிக்கலாம்.")}</p>}
      {notice && <p className="ts-inline-notice" role="status">{notice}</p>}
      <div className="cc-frame-head"><h3>{t("Saved board images", "சேமித்த பலகைப் படங்கள்")}</h3><small>{frames.length} / {maxFrames}</small></div>
      {frames.length === maxFrames && <p>{t("Remove an image to save another.", "இன்னொரு படத்தைச் சேமிக்க, ஒரு படத்தை நீக்குங்கள்.")}</p>}
      {frames.length ? <ul className="cc-frames" aria-label={t("Saved board images", "சேமித்த பலகைப் படங்கள்")}>{frames.map((frame, i) =>
        <li key={frame.id}><button className="cc-thumb" aria-label={t("View board image " + (i + 1) + " at " + formatTime(frame.at), formatTime(frame.at) + "-இல் உள்ள பலகைப் படம் " + (i + 1) + "-ஐப் பார்")}
          aria-pressed={viewId === frame.id} onClick={() => { setViewId(viewId === frame.id ? "" : frame.id); setRemoveId(""); }}>
          <img src={frame.imageUrl} alt=""/><span>{t("Lesson", "பாடம்")} {formatTime(frame.at)}</span></button></li>)}</ul> :
        <p>{t("Your saved board images will appear here with lesson timestamps.", "நீங்கள் சேமிக்கும் பலகைப் படங்கள் பாட நேரத்துடன் இங்கே தோன்றும்.")}</p>}
      {selectedFrame && <figure className="cc-frame-view"><img src={selectedFrame.imageUrl} alt={t("Teacher-selected classroom board at lesson time " + formatTime(selectedFrame.at), "பாட நேரம் " + formatTime(selectedFrame.at) + "-இல் ஆசிரியர் தேர்ந்தெடுத்த வகுப்பறைப் பலகை")}/>
        <figcaption>{t("Lesson", "பாடம்")} {formatTime(selectedFrame.at)} · {selectedFrame.source === "camera" ? t("Live camera", "நேரடிக் கேமரா") : t("Video ", "வீடியோ ") + formatTime(selectedFrame.sourceTimeMs ?? 0)}</figcaption>
        {removeId === selectedFrame.id ? <div className="cc-actions"><button className="ts-btn" onClick={() => setRemoveId("")}>{t("Keep image", "படத்தை வைத்திரு")}</button>
          <button className="ts-btn ts-danger" disabled={saving} onClick={() => void removeFrame(selectedFrame.id)}>{t("Confirm removal", "நீக்குவதை உறுதிசெய்")}</button></div> :
          <button className="ts-text-btn" disabled={saving} onClick={() => setRemoveId(selectedFrame.id)}><Trash2 size={13}/>{t("Remove image", "படத்தை நீக்கு")}</button>}
      </figure>}
    </div>
  </StudioDialog>;
}
