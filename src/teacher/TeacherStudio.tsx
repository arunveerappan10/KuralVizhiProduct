import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowRight, AudioLines, Camera, Check, CheckCheck, ChevronLeft, ChevronRight, Clock3,
  Eraser, FolderOpen, Hash, History, Layers3, Mic, Monitor, MousePointer2, Move,
  Pencil, Plus, Radio, Send, Shapes, Sigma, Square, Trash2, Type, Volume2,
} from "lucide-react";
import Board from "../components/Board";
import { addSegment, addWrittenSegment, appendSnapshot, confirmBinding, createLesson, formatTime, gradeName, newId, placeWriting, readBoardSpeech,
  subjectName, type BoardObject, type Language, type Lesson, type SubjectId } from "../core";
import { subjectOf } from "../auth/access";
import { teacherGrades, teacherClassList, type Teacher } from "../auth/accounts";
import BindingReview from "./BindingReview";
import ClassroomCapture from "./ClassroomCapture";
import { maxFrames } from "./classroomMedia";
import ObjectEditor from "./ObjectEditor";
import StudioDialog from "./StudioDialog";
import { clipLimitMs, useExplanationCapture } from "./useExplanationCapture";
import { useNotebook } from "./useNotebook";
import "./teacher.css";

type Dialog = "new" | "details" | "library" | "delete" | "clear" | "discard" | "classroom" | "consent" | null;
type Editor = { type: BoardObject["type"]; initial?: BoardObject };
/** Where a recording was started: the Voice button on the board, or the explanation panel. */
type VoiceSource = "board" | "panel";

interface Details { title: string; subjectId: SubjectId; grade: number; language: Language }

/** The last words of a transcript, short enough for one line under the board. */
function lastWords(text: string, length = 140): string {
  if (text.length <= length) return text;
  const tail = text.slice(-length);
  return "…" + tail.slice(tail.indexOf(" ") + 1);
}

/** A lesson's title, class and subject. Teachers choose only their own subjects and classes. */
function LessonDetails({ teacher, initial, isNew, close, submit }: {
  teacher: Teacher; initial: Lesson; isNew: boolean; close: () => void; submit: (details: Details) => void;
}) {
  const current = subjectOf(initial);
  const [title, setTitle] = useState(isNew ? "" : initial.title);
  const [subjectId, setSubjectId] = useState<SubjectId | "">(
    !isNew && current && teacher.subjects.includes(current) ? current : teacher.subjects.length === 1 ? teacher.subjects[0] : "");
  const [grade, setGrade] = useState<number | "">(isNew ? "" : initial.grade ?? "");
  const [language, setLanguage] = useState<Language>(isNew ? teacher.language : initial.language);
  const classHint = useId();
  const ready = Boolean(title.trim() && subjectId && grade);
  return <StudioDialog close={close} title={isNew ? "Create a lesson" : "Lesson details"}>
    <form className="ts-form" onSubmit={e => { e.preventDefault(); if (ready) submit({ title: title.trim(), subjectId: subjectId as SubjectId, grade: grade as number, language }); }}>
      <label>Lesson title<input required autoFocus value={title} maxLength={120} placeholder="e.g. Solving linear equations" onChange={e => setTitle(e.target.value)}/></label>
      <label>Class<select required value={grade} aria-describedby={classHint} onChange={e => setGrade(Number(e.target.value))}>
        <option value="" disabled>Choose a class</option>
        {teacherGrades(teacher).map(value => <option key={value} value={value}>{gradeName(value)}</option>)}</select></label>
      <p className="ts-hint ts-field-hint" id={classHint}>Only the classes you teach are listed: {teacherClassList(teacher)}.</p>
      <label>Subject<select required value={subjectId} onChange={e => setSubjectId(e.target.value as SubjectId)}>
        <option value="" disabled>Choose a subject</option>
        {teacher.subjects.map(id => <option key={id} value={id}>{subjectName(id)}</option>)}</select></label>
      <label>Lesson language<select value={language} onChange={e => setLanguage(e.target.value as Language)}><option value="en">English</option><option value="ta">தமிழ் · Tamil</option></select></label>
      <p className="ts-hint">Students in this class see the lesson after you publish it.</p>
      <footer><button type="button" className="ts-btn" onClick={close}>Cancel</button><button className="ts-btn ts-primary" disabled={!ready}>{isNew ? "Create lesson" : "Save details"}</button></footer>
    </form>
  </StudioDialog>;
}

export default function TeacherStudio({ account, onOpenStudent }: { account: Teacher; onOpenStudent: (id: string) => void }) {
  const notebook = useNotebook(account);
  const { lesson, now } = notebook;
  const boardSpeech = useRef<(words: string) => boolean>(() => false);
  const capture = useExplanationCapture(now, lesson.language, words => boardSpeech.current(words));
  const [writeBySpeech, setWriteBySpeech] = useState(() => {
    try { return localStorage.getItem("kuralvizhi.writeBySpeech") === "on"; } catch { return false; }
  });
  // Objects written by voice during the current explanation, newest last.
  const writtenBySpeech = useRef<string[]>([]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>();
  const [moving, setMoving] = useState(false);
  // The teacher agrees to voice recording once for each lesson, when they first start recording.
  const [consent, setConsent] = useState(false);
  const [notice, setNotice] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [removing, setRemoving] = useState(false);
  // The lesson chosen for deletion in My lessons. Without one, Delete removes the open lesson.
  const [deleting, setDeleting] = useState<Lesson | null>(null);
  // The recording in progress and where it was started.
  const [voiceSource, setVoiceSource] = useState<VoiceSource | null>(null);
  // Recording from the board carries on in a new clip at the clip limit, until the teacher presses Stop.
  const continuing = useRef(false);
  const consentFor = useRef<VoiceSource>("panel");
  const sessionStart = useRef(0);
  const [tick, setTick] = useState(0);
  const lastPhase = useRef(capture.phase);
  const boardRef = useRef<HTMLDivElement>(null);
  const latest = lesson.snapshots[lesson.snapshots.length - 1];
  const snapshot = lesson.snapshots.find(s => s.id === historyId) ?? latest;
  const snapshotIndex = lesson.snapshots.indexOf(snapshot);
  const historical = snapshot.id !== latest.id;
  const selected = snapshot.objects.find(object => object.id === selectedId);
  const captureBusy = capture.phase !== "idle";
  const recording = capture.phase === "recording";
  const boardVoice = voiceSource === "board" && captureBusy;
  const hasDraft = Boolean(capture.transcript.trim() || capture.audioUrl || captureBusy);
  const locked = notebook.loading || removing;
  // Why recording cannot start right now, in words the teacher can act on.
  const voiceBlocked = locked ? "Wait for the lesson to load." : historical ? "Return to the live board to record."
    : capture.audioUrl ? "Add or discard the recorded explanation first." : "";
  const clipMs = recording && capture.since !== null ? Math.max(0, tick - capture.since) : 0;
  const sessionMs = Math.max(0, tick - sessionStart.current);

  // The recording clock runs only while a recording is in progress.
  useEffect(() => {
    if (!voiceSource) return;
    setTick(performance.now());
    const id = setInterval(() => setTick(performance.now()), 250);
    return () => clearInterval(id);
  }, [voiceSource]);
  useEffect(() => () => { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); }, []);

  // When a recording from the board ends, save what was said. At the clip limit, carry on recording.
  useEffect(() => {
    const before = lastPhase.current;
    lastPhase.current = capture.phase;
    if (capture.phase !== "idle" || before === "idle" || !voiceSource) return;
    if (voiceSource === "panel") { setVoiceSource(null); return; }
    const endedBy = capture.endedBy();
    if (endedBy === "error") { continuing.current = false; setVoiceSource(null); return; }
    let carryOn = continuing.current && endedBy === "limit";
    if (capture.transcript.trim()) {
      saveExplanation(carryOn ? "Saved what you said to the lesson. Still recording." : "Saved what you said to the lesson. Its board reference is below.");
    } else if (capture.audioUrl && !capture.canDictate) {
      carryOn = false;
      setNotice("This browser cannot turn speech into text. Type what you said under Explanation capture, then add it.");
    } else {
      capture.reset();
      if (!carryOn) setNotice("Nothing was heard, so nothing was added.");
    }
    if (carryOn) { void capture.start(); return; }
    continuing.current = false;
    setVoiceSource(null);
  }, [capture.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  function resetView() {
    setHistoryId(null); setSelectedId(undefined); setMoving(false); setConsent(false);
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeaking(false); setNotice(""); capture.reset(); writtenBySpeech.current = [];
    continuing.current = false; setVoiceSource(null);
  }

  function viewState(id: string, objectId?: string) {
    setHistoryId(id === latest.id ? null : id); setSelectedId(objectId); setMoving(false);
  }

  function changeBoard(objects: BoardObject[], label: string) {
    notebook.update(existing => appendSnapshot(existing, objects, now(), label));
    setHistoryId(null);
    setNotice(label + ".");
  }

  /** Recording asks for the teacher's agreement once for each lesson. */
  function startVoice(source: VoiceSource) {
    if (!consent) { consentFor.current = source; setDialog("consent"); return; }
    beginVoice(source);
  }

  function beginVoice(source: VoiceSource) {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeaking(false);
    writtenBySpeech.current = [];
    sessionStart.current = performance.now();
    continuing.current = source === "board";
    setVoiceSource(source);
    void capture.start();
  }

  function stopVoice() {
    continuing.current = false;
    if (capture.phase === "requesting") { capture.cancelRequest(); setVoiceSource(null); }
    else capture.stop();
  }

  /**
   * Spoken maths is written on the board, and "undo" and "clear the board" work by voice. This happens while
   * recording from the board's Voice button, or from the panel when the teacher has turned the option on.
   */
  function handleBoardSpeech(words: string): boolean {
    if (!(writeBySpeech || voiceSource === "board") || historical || locked) return false;
    const heard = readBoardSpeech(words);
    if (heard.command === "clear") {
      const board = notebook.current.current.snapshots;
      if (board[board.length - 1].objects.length) {
        notebook.update(existing => appendSnapshot(existing, [], now(), "Cleared board by voice"));
        setSelectedId(undefined); setHistoryId(null); setNotice("Cleared the board.");
      }
      return true;
    }
    if (heard.command === "undo") {
      const id = writtenBySpeech.current.pop();
      if (id) {
        notebook.update(existing => {
          const objects = existing.snapshots[existing.snapshots.length - 1].objects;
          const removed = objects.find(object => object.id === id);
          return removed ? appendSnapshot(existing, objects.filter(object => object.id !== id), now(), "Removed " + removed.label) : existing;
        });
        setSelectedId(undefined); setNotice("Removed the last writing.");
      }
      return true;
    }
    if (!heard.writings.length) return heard.instruction;
    const labels: string[] = [];
    let lastId = "";
    notebook.update(existing => {
      let next = existing;
      for (const writing of heard.writings) {
        const objects = next.snapshots[next.snapshots.length - 1].objects;
        const object = placeWriting(objects, writing, newId());
        next = appendSnapshot(next, [...objects, object], now(), "Wrote " + object.label);
        writtenBySpeech.current.push(object.id);
        labels.push(object.label);
        lastId = object.id;
      }
      return next;
    });
    setHistoryId(null); setSelectedId(lastId); setNotice("Wrote " + labels.join(", ") + " on the board.");
    return heard.instruction;
  }
  boardSpeech.current = handleBoardSpeech;

  function point(x: number, y: number, objectId?: string) {
    if (historical || locked) { setSelectedId(objectId); return; }
    if (moving && selected) {
      const placement = { ...selected,
        x: Math.round(Math.max(0, Math.min(760 - selected.width, x - selected.width / 2))),
        y: Math.round(Math.max(0, Math.min(360 - selected.height, y - selected.height / 2))) };
      changeBoard(latest.objects.map(object => object.id === selected.id ? placement : object), "Moved " + selected.label);
      setMoving(false); return;
    }
    setSelectedId(objectId);
    const pointer = { id: newId(), at: now(), x, y, kind: objectId ? "select" as const : "point" as const, ...(objectId ? { objectId } : {}) };
    notebook.update(existing => ({ ...existing, pointerEvents: [...existing.pointerEvents, pointer] }));
    setNotice(objectId ? "Recorded selection of " + latest.objects.find(o => o.id === objectId)?.label + "." : "Recorded board pointer.");
  }

  function saveExplanation(message = "Explanation added. Its board reference is available below.") {
    const text = capture.transcript.trim();
    if (!text || captureBusy || historical) return;
    const segment = { id: newId(), ...capture.times(), text, language: lesson.language, ...(capture.audioUrl ? { audioUrl: capture.audioUrl } : {}) };
    // An explanation given while writing by voice is about that writing, unless gestures say otherwise.
    const written = writtenBySpeech.current[writtenBySpeech.current.length - 1];
    notebook.update(existing => written ? addWrittenSegment(existing, segment, written) : addSegment(existing, segment));
    writtenBySpeech.current = [];
    capture.reset();
    setNotice(message);
  }

  function describeBoard() {
    if (speaking) { window.speechSynthesis.cancel(); setSpeaking(false); return; }
    const targets = selected ? [selected] : snapshot.objects;
    if (!targets.length) return;
    const speech = new SpeechSynthesisUtterance(targets.map(object => object.description || object.label).join(". "));
    speech.lang = lesson.language === "ta" ? "ta-IN" : "en-IN";
    speech.onend = speech.onerror = () => setSpeaking(false);
    window.speechSynthesis.cancel(); setSpeaking(true); window.speechSynthesis.speak(speech);
  }

  const savedText = { new: "New draft", saving: "Saving…", saved: "Saved locally", error: "Save failed" }[notebook.saveState];
  const panelState = capture.phase === "requesting" ? "Starting the microphone…" : capture.phase === "finishing" ? "Saving the recording…"
    : recording ? (voiceSource === "board" ? "Recording from the board" : "Recording") : "Record one explanation";
  const heard = capture.interim || lastWords(capture.transcript);
  return <div className="teacher-studio">
    <header className="ts-page-head">
      <div><div className="ts-kicker"><span/> TEACHING WORKSPACE</div>
        <h1>Teacher Studio</h1><p>Connect each explanation to the moment on your board. You see lessons in {account.subjects.map(id => subjectName(id)).join(", ")}.</p></div>
      <div className="ts-page-actions"><button className="ts-btn" disabled={locked || hasDraft || notebook.saveState === "saving"} onClick={() => setDialog("library")}><FolderOpen size={16}/>My lessons{notebook.library.length > 0 && <span className="ts-count" aria-hidden="true">{notebook.library.length}</span>}</button>
        <button className="ts-btn ts-primary" disabled={locked || hasDraft || notebook.saveState === "saving"} onClick={() => setDialog("new")}><Plus size={16}/>New lesson</button></div>
    </header>

    {notebook.error && <p className="ts-alert" role="alert">{notebook.error} {notebook.saveState === "error" && <button className="ts-text-btn" onClick={() => notebook.update(existing => existing)}>Retry save</button>}</p>}
    <section className="ts-lesson-bar" aria-label="Current lesson">
      <div className="ts-title-box"><span className="ts-lesson-icon"><Layers3 size={22}/></span>
        <div><span className="ts-subject">{lesson.subject} <span>·</span> {lesson.grade ? gradeName(lesson.grade) : "No class yet"} <span>·</span> {lesson.language === "ta" ? "தமிழ்" : "English"}</span>
          <div className="ts-edit-title"><h2>{lesson.title}</h2><button className="ts-icon" disabled={locked || hasDraft} aria-label="Edit lesson details" onClick={() => setDialog("details")}><Pencil size={14}/></button></div></div>
      </div>
      <div className="ts-lesson-actions"><span className="ts-save-state"><CheckCheck size={15}/>{notebook.loading ? "Loading…" : savedText}</span>
        {lesson.published ? <><button className="ts-btn" disabled={locked || hasDraft} onClick={() => notebook.update(existing => ({ ...existing, published: false }))}>Unpublish</button>
          <button className="ts-btn ts-primary" disabled={hasDraft || notebook.saveState !== "saved"} onClick={() => onOpenStudent(lesson.id)}>Student view<ArrowRight size={15}/></button></> :
          <button className="ts-btn ts-publish" disabled={locked || hasDraft}
            title="Make this lesson available in Student Workspace"
            onClick={() => {
              if (lesson.grade === undefined) { setDialog("details"); setNotice("Choose the class for this lesson, then publish it."); return; }
              notebook.update(existing => ({ ...existing, published: true })); setNotice("Lesson published for " + gradeName(lesson.grade) + ".");
            }}><Send size={15}/>Publish lesson</button>}
      </div>
    </section>
    <div className="ts-columns">
      <section className="ts-card ts-board-card" ref={boardRef} aria-label="Whiteboard studio">
        <div className="ts-card-head"><div className="ts-heading-group"><span className="ts-card-icon"><Monitor size={18}/></span>
          <h2>Whiteboard</h2></div><span className={historical ? "ts-version ts-past" : "ts-version"}><i/>{historical ? "Saved state" : "Live board"}</span></div>
        <div className="ts-tools" aria-label="Board tools">
          <button className="ts-tool ts-select" aria-pressed={!moving} disabled={locked || historical} onClick={() => setMoving(false)}><MousePointer2 size={16}/>Select</button>
          <span className="ts-tool-rule"/>
          {([{ type: "text", label: "Text", Icon: Type }, { type: "equation", label: "Equation", Icon: Sigma },
            { type: "number", label: "Number", Icon: Hash }, { type: "triangle", label: "Shape", Icon: Shapes }] as const)
            .map(({ type, label, Icon }) => <button key={type} className="ts-tool" disabled={locked || historical || captureBusy} aria-label={"Add " + label.toLowerCase()} onClick={() => setEditor({ type })}><Icon size={16}/><span>{label}</span></button>)}
          {capture.canCapture && <><span className="ts-tool-rule"/>
            <button className={"ts-tool ts-voice" + (boardVoice ? " is-live" : "")} aria-pressed={boardVoice}
              disabled={boardVoice ? capture.phase === "finishing" : captureBusy || voiceSource !== null || Boolean(voiceBlocked)}
              aria-label={boardVoice ? "Stop voice recording" : "Record voice on the board"}
              title={boardVoice ? "Stop recording and save what you said" : voiceBlocked || "Speak to write on the board and record your explanation"}
              onClick={() => boardVoice ? stopVoice() : startVoice("board")}>
              {boardVoice ? <><span className="ts-live-dot" aria-hidden="true"/><span>{capture.phase === "finishing" ? "Saving…" : capture.phase === "requesting" ? "Starting…" : "Stop"}</span>
                {recording && <span className="ts-voice-time">{formatTime(sessionMs)}</span>}</> : <><Mic size={16}/><span>Voice</span></>}
            </button></>}
          <button className="ts-tool ts-clear" aria-label="Clear board" title="Clear board" disabled={locked || historical || captureBusy || !latest.objects.length} onClick={() => setDialog("clear")}><Eraser size={16}/></button>
        </div>
        <div className={"ts-board-area" + (moving ? " is-moving" : "")}>
          <Board snapshot={snapshot} highlightId={selectedId} onPoint={point}/>
          {!snapshot.objects.length && <div className="ts-empty-board"><span className="ts-board-empty-icon"><Shapes size={24}/></span>
            <strong>{historical ? "Empty board" : "Your board is ready"}</strong>
            <span>{historical ? "No objects in this saved state." : capture.canCapture ? "Add an object, or press Voice and say “3x plus 7 equals 22”." : "Add an object to start your explanation."}</span>
            {!historical && <button className="ts-btn" disabled={locked || captureBusy} onClick={() => setEditor({ type: "equation" })}><Plus size={14}/>Add object</button>}
          </div>}
        </div>
        {boardVoice && <div className="ts-voice-strip" role="group" aria-label="Voice recording">
          <span className="ts-voice-state"><span className="ts-live-dot" aria-hidden="true"/>
            {capture.phase === "requesting" ? "Starting the microphone…" : capture.phase === "finishing" ? "Saving what you said…" : "Recording " + formatTime(sessionMs)}</span>
          <p className={"ts-voice-words" + (capture.interim ? " is-interim" : "")}>{heard || "Speak now. Maths you say is written on the board."}</p>
          <span className="ts-voice-tip">Say “write …” to add text, “undo” to remove the last writing, or “clear the board”. Press Stop to save.</span>
        </div>}
        <div className="ts-selection-bar">
          <span><MousePointer2 size={14}/>{moving ? "Choose the new position on the board." : selected ? selected.label : historical ? "Viewing saved board" : "Select an object to point at it."}</span>
          <div>{selected && !historical && <><button className="ts-icon" aria-label="Edit selected object" title="Edit selected object" disabled={captureBusy} onClick={() => setEditor({ type: selected.type, initial: selected })}><Pencil size={14}/></button>
            <button className="ts-icon" aria-label="Move selected object" aria-pressed={moving} title="Move selected object" disabled={captureBusy} onClick={() => setMoving(value => !value)}><Move size={15}/></button>
            <button className="ts-icon" aria-label="Remove selected object" title="Remove selected object" disabled={captureBusy} onClick={() => {
              changeBoard(latest.objects.filter(o => o.id !== selected.id), "Removed " + selected.label); setSelectedId(undefined);
            }}><Trash2 size={14}/></button></>}
            {"speechSynthesis" in window && <button className="ts-icon" disabled={!snapshot.objects.length || captureBusy} onClick={describeBoard}
              aria-label={speaking ? "Stop board description" : "Speak board description"} title={speaking ? "Stop description" : "Speak board description"}>{speaking ? <Square size={14}/> : <Volume2 size={15}/>}</button>}
          </div>
        </div>
        <div className="ts-timeline"><div className="ts-timeline-head"><strong><History size={16}/>Board history</strong><span>Version {snapshotIndex + 1} of {lesson.snapshots.length}</span></div>
          <div className="ts-history-control"><button className="ts-icon" disabled={snapshotIndex <= 0 || captureBusy} onClick={() => viewState(lesson.snapshots[snapshotIndex - 1].id)} aria-label="Previous board state"><ChevronLeft size={17}/></button>
            <select aria-label="Board version" value={snapshot.id} disabled={captureBusy} onChange={e => viewState(e.target.value)}>{lesson.snapshots.map((s, index) =>
              <option key={s.id} value={s.id}>{formatTime(s.at)} · {s.label}{index === lesson.snapshots.length - 1 ? " (latest)" : ""}</option>)}</select>
            <button className="ts-icon" disabled={snapshotIndex === lesson.snapshots.length - 1 || captureBusy} onClick={() => viewState(lesson.snapshots[snapshotIndex + 1].id)} aria-label="Next board state"><ChevronRight size={17}/></button>
          </div>{historical && <button className="ts-text-btn ts-return" onClick={() => viewState(latest.id)}>Return to live board<ArrowRight size={14}/></button>}
        </div>
      </section>

      <section className="ts-card ts-capture" aria-label="Capture explanations">
        <div className="ts-card-head"><div className="ts-heading-group"><span className="ts-card-icon"><AudioLines size={19}/></span><h2>Explanation capture</h2></div></div>
        <div className="ts-capture-body"><div className={"ts-mic-panel" + (recording ? " ts-recording" : "")}>
          <div className="ts-mic-panel-top"><span><Radio size={15}/>{panelState}</span>
            {recording && <span className="ts-clock" aria-label={"Recorded " + formatTime(clipMs) + " of " + formatTime(clipLimitMs)}><Clock3 size={12}/>{formatTime(clipMs)} / {formatTime(clipLimitMs)}</span>}</div>
          <div className="ts-soundline" aria-hidden="true">{Array.from({ length: 49 }, (_, i) =>
            <i key={i} style={{ height: (7 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * .34)) * 26) + "px" }}/>)}</div>
          {recording ? <button className="ts-record-btn" onClick={stopVoice}><Square size={14} fill="currentColor"/>Stop capture</button> :
            capture.phase === "requesting" ? <button className="ts-record-btn" onClick={stopVoice}><Square size={14}/>Cancel microphone request</button> :
            <button className="ts-record-btn" disabled={!capture.canCapture || captureBusy || voiceSource !== null || Boolean(voiceBlocked)} onClick={() => startVoice("panel")}>
              <Mic size={15}/>{capture.phase === "finishing" ? "Saving clip…" : "Start capture"}</button>}
          {capture.canCapture && !captureBusy && voiceBlocked && <p className="ts-mic-reason">{voiceBlocked}</p>}
        </div>
        {capture.canCapture ? <p className="ts-consent-note">{consent ? <><Check size={14}/>Voice recording is allowed for this lesson.</>
          : "When you start recording, you will be asked to allow it for this lesson."}</p> :
          <p className="ts-hint">Voice capture is unavailable in this browser. Type your explanation below.</p>}
        {capture.canDictate && <label className="ts-consent ts-board-speech"><input type="checkbox" checked={writeBySpeech} disabled={locked}
          onChange={e => {
            setWriteBySpeech(e.target.checked);
            try { localStorage.setItem("kuralvizhi.writeBySpeech", e.target.checked ? "on" : "off"); } catch { /* The choice still applies now. */ }
          }}/>
          <span><strong>Write maths on the board as I speak</strong>Say “3x plus 7 equals 22” or “ஒன்று கூட்டல் இரண்டு சமம் மூன்று” while capturing here. You can also say “write Pythagoras theorem”, “undo” or “clear the board”. The Voice button on the board always does this.</span></label>}
        {capture.notice && <p className="ts-inline-notice" role="status">{capture.notice}</p>}
        <label className="ts-transcript-label" htmlFor="ts-transcript">Explanation transcript<span>{lesson.language === "ta" ? "TA" : "EN"}</span></label>
        <textarea id="ts-transcript" maxLength={4000} disabled={locked || historical} value={capture.transcript} placeholder={lesson.language === "ta" ? "உங்கள் விளக்கத்தைப் பேசுங்கள் அல்லது உள்ளிடவும்…" : "Capture your voice, or type your explanation here…"} onChange={e => capture.editTranscript(e.target.value)}/>
        <p className="ts-hint">{historical ? "Return to the live board to capture an explanation." : "Point at the relevant object while speaking or typing."}</p>
        {capture.audioUrl && <audio controls src={capture.audioUrl} aria-label="Preview recorded explanation"/>}
        <div className="ts-add-capture"><button className="ts-btn ts-primary" disabled={locked || historical || !capture.transcript.trim() || captureBusy} onClick={() => saveExplanation()}><Plus size={16}/>Add explanation</button>
          {hasDraft && !captureBusy && <button className="ts-icon" aria-label="Discard unsaved explanation" title="Discard unsaved explanation" onClick={() => setDialog("discard")}><Trash2 size={15}/></button>}</div>
        </div>
      </section>
    </div>
    <section className="ts-card cc-entry"><div className="ts-heading-group"><span className="ts-card-icon"><Camera size={18}/></span>
      <div><h2>Physical classroom</h2><p>Save timestamped board images from a camera or video.</p></div></div>
      <button className="ts-btn" disabled={locked || captureBusy} onClick={() => setDialog("classroom")}>Open classroom capture<ChevronRight size={14}/></button>
    </section>
    <BindingReview lesson={lesson} onShow={(id, objectId) => {
      if (captureBusy) { setNotice("Stop voice capture to view a saved board."); return; }
      viewState(id, objectId); boardRef.current?.scrollIntoView({ block: "center" });
    }} onConfirm={(id, target) => { notebook.update(existing => confirmBinding(existing, id, target)); setNotice("Board reference confirmed."); }}/>
    <footer className="ts-studio-foot"><span role="status">{notice}</span>
      <button className="ts-text-btn ts-delete" disabled={locked || hasDraft || notebook.saveState === "saving" || notebook.saveState === "new"} onClick={() => { setDeleting(null); setDialog("delete"); }}><Trash2 size={13}/>Delete lesson</button></footer>
    {dialog === "consent" && <StudioDialog title="Record your voice for this lesson?" close={() => setDialog(null)}>
      <p>KuralVizhi records what you say and saves it with “{lesson.title}”.</p>
      <ul className="ts-consent-list">
        {capture.canRecord && <li>Audio is saved in parts of up to {clipLimitMs / 1000} seconds. Students can play them after you publish the lesson.</li>}
        {capture.canDictate && <li>Your browser turns your speech into text, and may use an online service to do it.</li>}
        <li>Recording stops whenever you press Stop.</li>
      </ul>
      <div className="ts-dialog-actions"><button className="ts-btn" onClick={() => setDialog(null)}>Cancel</button>
        <button className="ts-btn ts-primary" onClick={() => { setConsent(true); setDialog(null); beginVoice(consentFor.current); }}><Mic size={15}/>Allow and start</button></div>
    </StudioDialog>}
    {dialog === "classroom" && <ClassroomCapture frames={lesson.mediaFrames ?? []} now={now} close={() => setDialog(null)}
      onSave={async frame => {
        const existing = notebook.current.current;
        const frames = existing.mediaFrames ?? [];
        if (frames.length >= maxFrames) throw new Error("Remove an image to save another.");
        const next = { ...existing, mediaFrames: [...frames, frame] };
        if (new Blob([JSON.stringify(next)]).size > 12 * 1024 * 1024) throw new Error("This image would exceed the 12 MiB lesson limit.");
        await notebook.store(next);
      }}
      onRemove={async id => {
        const existing = notebook.current.current;
        await notebook.store({ ...existing, mediaFrames: existing.mediaFrames?.filter(frame => frame.id !== id) });
      }}/>}
    {(dialog === "new" || dialog === "details") && <LessonDetails teacher={account} isNew={dialog === "new"} initial={lesson} close={() => setDialog(null)}
      submit={({ title, subjectId, grade, language }) => {
        const filing = { subject: subjectName(subjectId), subjectId, grade };
        if (dialog === "new") {
          const next = { ...createLesson(title, filing.subject, language), ...filing }; resetView(); notebook.open(next); notebook.update(() => next);
        } else notebook.update(existing => ({ ...existing, title, language, ...filing }));
        setDialog(null);
      }}/>}
    {dialog === "library" && <StudioDialog title="My lessons" close={() => setDialog(null)}>
      {notebook.library.length ? <>
        <p className="ts-hint">Open a lesson to continue teaching it, change its title, class or subject, or delete it.</p>
        <ul className="ts-library">{notebook.library.map(entry => <li key={entry.id}>
          <button className="ts-library-open" aria-current={entry.id === lesson.id ? "true" : undefined} onClick={() => {
            if (entry.id !== lesson.id) { resetView(); notebook.open(entry); }
            setDialog(null);
          }}><span className="ts-card-icon"><Layers3 size={18}/></span><span><strong>{entry.title}</strong><small>{entry.subject} · {entry.grade ? gradeName(entry.grade) : "No class yet"} · {entry.published ? "Published" : "Draft"}</small></span>
            {entry.id === lesson.id ? <Check size={16}/> : <ChevronRight size={16}/>}</button>
          <button className="ts-icon" aria-label={"Edit details of " + entry.title} title="Edit title, class and subject" onClick={() => {
            if (entry.id !== lesson.id) { resetView(); notebook.open(entry); }
            setDialog("details");
          }}><Pencil size={15}/></button>
          <button className="ts-icon ts-icon-danger" aria-label={"Delete " + entry.title} title="Delete lesson" onClick={() => { setDeleting(entry); setDialog("delete"); }}><Trash2 size={15}/></button>
        </li>)}</ul></> :
        <p className="ts-hint">Create a lesson or add to your board to save your first draft.</p>}
    </StudioDialog>}
    {(dialog === "clear" || dialog === "delete" || dialog === "discard") && (() => {
      const target = deleting ?? lesson;
      const close = () => { if (!removing) { setDialog(deleting ? "library" : null); setDeleting(null); } };
      return <StudioDialog close={close}
        title={dialog === "clear" ? "Clear the live board?" : dialog === "delete" ? "Delete this lesson?" : "Discard this explanation?"}>
        <p>{dialog === "clear" ? "Earlier board versions and their bindings will remain available in board history." : dialog === "delete" ? "This permanently deletes “" + target.title + "”, including its recordings and board history. Students will no longer see it." : "This removes the unsaved transcript and any audio clip."}</p>
        <div className="ts-dialog-actions"><button className="ts-btn" disabled={removing} onClick={close}>Cancel</button>
          <button className="ts-btn ts-danger" disabled={removing} onClick={async () => {
            if (dialog === "delete") {
              setRemoving(true);
              try {
                const open = target.id === lesson.id;
                await notebook.remove(target.id);
                if (open) resetView();
                setNotice("Deleted “" + target.title + "”.");
              }
              catch (err) { setNotice(err instanceof Error ? err.message : "Could not delete the lesson."); }
              finally { setRemoving(false); setDeleting(null); }
            } else if (dialog === "clear") { changeBoard([], "Cleared board"); setSelectedId(undefined); }
            else { capture.reset(); writtenBySpeech.current = []; }
            setDialog(null);
          }}>{dialog === "clear" ? "Clear board" : dialog === "delete" ? "Delete lesson" : "Discard"}</button></div>
      </StudioDialog>;
    })()}
    {editor && <ObjectEditor initialType={editor.type} initial={editor.initial} count={latest.objects.length} close={() => setEditor(null)}
      onSave={object => {
        const objects = editor.initial ? latest.objects.map(item => item.id === object.id ? object : item) : [...latest.objects, object];
        changeBoard(objects, (editor.initial ? "Edited " : "Added ") + object.label); setSelectedId(object.id); setEditor(null);
      }}/>}
  </div>;
}
