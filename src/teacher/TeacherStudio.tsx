import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowRight, AudioLines, Camera, Check, CheckCheck, ChevronLeft, ChevronRight, Clock3,
  Eraser, FolderOpen, Hash, History, Layers3, Mic, Monitor, MousePointer2, Move,
  Pencil, Plus, Radio, Send, Shapes, Sigma, Square, Trash2, Type, Volume2,
} from "lucide-react";
import Board from "../components/Board";
import { addSegment, addWrittenSegment, appendSnapshot, confirmBinding, createLesson, formatTime, formulaWritings, gradeName, newId, placeDrawing,
  placeFormula, placeSentence, readBoardSpeech, subjectName, type BoardDrawing, type BoardObject, type Language, type Lesson, type SubjectId } from "../core";
import { subjectOf } from "../auth/access";
import { boardStepLabel, lessonTitle, localMessage, problemText, useWords } from "../i18n";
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
  const { t, tamil } = useWords();
  const ready = Boolean(title.trim() && subjectId && grade);
  return <StudioDialog close={close} title={isNew ? t("Create a lesson", "புதிய பாடம்") : t("Lesson details", "பாட விவரங்கள்")}>
    <form className="ts-form" onSubmit={e => { e.preventDefault(); if (ready) submit({ title: title.trim(), subjectId: subjectId as SubjectId, grade: grade as number, language }); }}>
      <label>{t("Lesson title", "பாடத் தலைப்பு")}<input required autoFocus value={title} maxLength={120} placeholder={t("e.g. Solving linear equations", "எ.கா. நேரியல் சமன்பாடுகளைத் தீர்த்தல்")} onChange={e => setTitle(e.target.value)}/></label>
      <label>{t("Class", "வகுப்பு")}<select required value={grade} aria-describedby={classHint} onChange={e => setGrade(Number(e.target.value))}>
        <option value="" disabled>{t("Choose a class", "வகுப்பைத் தேர்ந்தெடுங்கள்")}</option>
        {teacherGrades(teacher).map(value => <option key={value} value={value}>{gradeName(value, tamil)}</option>)}</select></label>
      <p className="ts-hint ts-field-hint" id={classHint}>{t(`Only the classes you teach are listed: ${teacherClassList(teacher)}.`, `நீங்கள் கற்பிக்கும் வகுப்புகள் மட்டுமே உள்ளன: ${teacherClassList(teacher, true)}.`)}</p>
      <label>{t("Subject", "பாடப்பிரிவு")}<select required value={subjectId} onChange={e => setSubjectId(e.target.value as SubjectId)}>
        <option value="" disabled>{t("Choose a subject", "பாடப்பிரிவைத் தேர்ந்தெடுங்கள்")}</option>
        {teacher.subjects.map(id => <option key={id} value={id}>{subjectName(id, tamil)}</option>)}</select></label>
      <label>{t("Lesson language", "பாட மொழி")}<select value={language} onChange={e => setLanguage(e.target.value as Language)}><option value="en">English</option><option value="ta">{t("தமிழ் · Tamil", "தமிழ்")}</option></select></label>
      <p className="ts-hint">{t("Students in this class see the lesson after you publish it.", "நீங்கள் வெளியிட்ட பிறகு இந்த வகுப்பின் மாணவர்கள் பாடத்தைப் பார்ப்பார்கள்.")}</p>
      <footer><button type="button" className="ts-btn" onClick={close}>{t("Cancel", "ரத்துசெய்")}</button><button className="ts-btn ts-primary" disabled={!ready}>{isNew ? t("Create lesson", "பாடத்தை உருவாக்கு") : t("Save details", "விவரங்களைச் சேமி")}</button></footer>
    </form>
  </StudioDialog>;
}

export default function TeacherStudio({ account, onOpenStudent }: { account: Teacher; onOpenStudent: (id: string) => void }) {
  const { t, tamil } = useWords();
  const notebook = useNotebook(account);
  const { lesson, now } = notebook;
  const boardSpeech = useRef<(words: string) => boolean>(() => false);
  const capture = useExplanationCapture(now, lesson.language, words => boardSpeech.current(words));
  const [writeBySpeech, setWriteBySpeech] = useState(() => {
    try { return localStorage.getItem("kuralvizhi.writeBySpeech") === "on"; } catch { return false; }
  });
  // What was written or drawn by voice during the current explanation, newest last: each entry is the objects one
  // instruction added, such as a shape with its labels, so "undo" removes them together.
  const writtenBySpeech = useRef<string[][]>([]);
  // Shapes drawn by voice, with the lengths said, newest last, so "write the area" can work out the answer.
  const drawnBySpeech = useRef<{ id: string; drawing: BoardDrawing }[]>([]);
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
  const voiceBlocked = locked ? t("Wait for the lesson to load.", "பாடம் ஏறும் வரை காத்திருங்கள்.") : historical ? t("Return to the live board to record.", "பதிவுசெய்ய நேரடிப் பலகைக்குத் திரும்புங்கள்.")
    : capture.audioUrl ? t("Add or discard the recorded explanation first.", "முதலில் பதிவுசெய்த விளக்கத்தைச் சேருங்கள், அல்லது நீக்குங்கள்.") : "";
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
      saveExplanation(carryOn ? t("Saved what you said to the lesson. Still recording.", "நீங்கள் சொன்னது பாடத்தில் சேமிக்கப்பட்டது. பதிவு தொடர்கிறது.")
        : t("Saved what you said to the lesson. Its board reference is below.", "நீங்கள் சொன்னது பாடத்தில் சேமிக்கப்பட்டது. அதன் பலகைக் குறிப்பு கீழே உள்ளது."));
    } else if (capture.audioUrl && !capture.canDictate) {
      carryOn = false;
      setNotice(t("This browser cannot turn speech into text. Type what you said under Explanation capture, then add it.",
        "இந்த உலாவியால் பேச்சை எழுத்தாக்க முடியாது. நீங்கள் சொன்னதை ‘விளக்கப் பதிவு’ பகுதியில் தட்டச்சு செய்து சேருங்கள்."));
    } else {
      capture.reset();
      if (!carryOn) setNotice(t("Nothing was heard, so nothing was added.", "எதுவும் கேட்கவில்லை, அதனால் எதுவும் சேர்க்கப்படவில்லை."));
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
    setNotice(boardStepLabel(label, tamil) + ".");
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
   * Spoken maths is written on the board, "write …" writes a sentence, "draw …" draws a shape with its details, and
   * "undo" and "clear the board" work by voice. This happens while recording from the board's Voice button, or from
   * the panel when the teacher has turned the option on.
   */
  function handleBoardSpeech(words: string): boolean {
    if (!(writeBySpeech || voiceSource === "board") || historical || locked) return false;
    const heard = readBoardSpeech(words);
    if (heard.command === "clear") {
      const board = notebook.current.current.snapshots;
      if (board[board.length - 1].objects.length) {
        notebook.update(existing => appendSnapshot(existing, [], now(), "Cleared board by voice"));
        setSelectedId(undefined); setHistoryId(null); setNotice(t("Cleared the board.", "பலகை அழிக்கப்பட்டது."));
      }
      return true;
    }
    if (heard.command === "undo") {
      const ids = writtenBySpeech.current.pop();
      if (ids?.length) {
        notebook.update(existing => {
          const objects = existing.snapshots[existing.snapshots.length - 1].objects;
          const removed = objects.filter(object => ids.includes(object.id));
          return removed.length ? appendSnapshot(existing, objects.filter(object => !ids.includes(object.id)), now(), "Removed " + removed[0].label) : existing;
        });
        setSelectedId(undefined); setNotice(t("Removed the last writing.", "கடைசியாக எழுதியது நீக்கப்பட்டது."));
      }
      return true;
    }
    if (!heard.writings.length && !heard.drawing && !heard.formula) return heard.instruction;
    const labels: string[] = [];
    let lastId = "";
    let newBoard = false;
    notebook.update(existing => {
      let next = existing;
      const board = () => next.snapshots[next.snapshots.length - 1].objects;
      // Each step goes under the one before. When it does not fit, a new board starts and the step goes at its top; the
      // full board stays in the lesson's history.
      const placeOrTurn = (place: (objects: BoardObject[]) => BoardObject[]) => {
        const placed = place(board());
        if (placed.length) return placed;
        next = appendSnapshot(next, [], now(), "Started a new board");
        newBoard = true;
        return place([]);
      };
      // Each instruction's objects are added together; the first is the writing or the shape itself.
      const add = (placed: BoardObject[], said: string, verb: string) => {
        if (!placed.length) return;
        next = appendSnapshot(next, [...board(), ...placed], now(), verb + " " + said);
        writtenBySpeech.current.push(placed.map(object => object.id));
        labels.push(said);
        lastId = placed[0].id;
      };
      for (const writing of heard.writings) add(placeOrTurn(objects => placeSentence(objects, writing, newId)), writing.label, "Wrote");
      if (heard.formula) {
        // The formula is for the shape named, or the last one drawn by voice that is still on the board.
        const request = heard.formula;
        const shown = [...drawnBySpeech.current].reverse().find(item => (!request.shape || item.drawing.shape === request.shape) && board().some(object => object.id === item.id));
        const writings = formulaWritings(request, shown?.drawing);
        const placed = placeOrTurn(objects => placeFormula(objects, writings, newId));
        add(placed, placed[0]?.label ?? "", "Wrote");
      }
      if (heard.drawing) {
        const drawing = heard.drawing;
        const placed = placeOrTurn(objects => placeDrawing(objects, drawing, newId));
        add(placed, placed[0]?.label ?? "", "Drew");
        if (placed.length) drawnBySpeech.current.push({ id: placed[0].id, drawing });
      }
      return next;
    });
    setHistoryId(null); setSelectedId(lastId);
    const turned = newBoard ? t("The board was full, so a new board was started. ", "பலகை நிறைந்ததால் புதிய பலகை தொடங்கப்பட்டது. ") : "";
    setNotice(turned + (heard.drawing ? t("Drew " + labels.join(", ") + " on the board.", labels.join(", ") + " பலகையில் வரையப்பட்டது.")
      : t("Wrote " + labels.join(", ") + " on the board.", labels.join(", ") + " பலகையில் எழுதப்பட்டது.")));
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
    const chosen = latest.objects.find(o => o.id === objectId)?.label;
    setNotice(objectId ? t("Recorded selection of " + chosen + ".", chosen + " தேர்ந்தெடுக்கப்பட்டதாகப் பதிவானது.") : t("Recorded board pointer.", "பலகையில் சுட்டியது பதிவானது."));
  }

  function saveExplanation(message = t("Explanation added. Its board reference is available below.", "விளக்கம் சேர்க்கப்பட்டது. அதன் பலகைக் குறிப்பு கீழே உள்ளது.")) {
    const text = capture.transcript.trim();
    if (!text || captureBusy || historical) return;
    const segment = { id: newId(), ...capture.times(), text, language: lesson.language, ...(capture.audioUrl ? { audioUrl: capture.audioUrl } : {}) };
    // An explanation given while writing by voice is about that writing, unless gestures say otherwise.
    const written = writtenBySpeech.current[writtenBySpeech.current.length - 1]?.[0];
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

  const savedText = {
    new: t("New draft", "புதிய வரைவு"), saving: t("Saving…", "சேமிக்கிறது…"), saved: t("Saved locally", "சேமிக்கப்பட்டது"), error: t("Save failed", "சேமிக்க முடியவில்லை"),
  }[notebook.saveState];
  const panelState = capture.phase === "requesting" ? t("Starting the microphone…", "மைக்ரோஃபோனைத் தொடங்குகிறது…") : capture.phase === "finishing" ? t("Saving the recording…", "பதிவைச் சேமிக்கிறது…")
    : recording ? (voiceSource === "board" ? t("Recording from the board", "பலகையிலிருந்து பதிவாகிறது") : t("Recording", "பதிவாகிறது")) : t("Record one explanation", "ஒரு விளக்கத்தைப் பதிவுசெய்யுங்கள்");
  /** The subject a lesson is filed under, in the workspace language. */
  const subjectOfLesson = (item: Lesson) => { const id = subjectOf(item); return id ? subjectName(id, tamil) : item.subject; };
  const heard = capture.interim || lastWords(capture.transcript);
  return <div className="teacher-studio">
    <header className="ts-page-head">
      <div><div className="ts-kicker"><span/> {t("TEACHING WORKSPACE", "கற்பித்தல் பணியிடம்")}</div>
        <h1>{t("Teacher Studio", "ஆசிரியர் அரங்கு")}</h1><p>{t(`Connect each explanation to the moment on your board. You see lessons in ${account.subjects.map(id => subjectName(id)).join(", ")}.`,
          `ஒவ்வொரு விளக்கத்தையும் உங்கள் பலகையின் அந்தத் தருணத்துடன் இணையுங்கள். ${account.subjects.map(id => subjectName(id, true)).join(", ")} பாடங்கள் உங்களுக்குத் தெரியும்.`)}</p></div>
      <div className="ts-page-actions"><button className="ts-btn" disabled={locked || hasDraft || notebook.saveState === "saving"} onClick={() => setDialog("library")}><FolderOpen size={16}/>{t("My lessons", "என் பாடங்கள்")}{notebook.library.length > 0 && <span className="ts-count" aria-hidden="true">{notebook.library.length}</span>}</button>
        <button className="ts-btn ts-primary" disabled={locked || hasDraft || notebook.saveState === "saving"} onClick={() => setDialog("new")}><Plus size={16}/>{t("New lesson", "புதிய பாடம்")}</button></div>
    </header>

    {notebook.error && <p className="ts-alert" role="alert">{localMessage(notebook.error, tamil)} {notebook.saveState === "error" && <button className="ts-text-btn" onClick={() => notebook.update(existing => existing)}>{t("Retry save", "மீண்டும் சேமி")}</button>}</p>}
    <section className="ts-lesson-bar" aria-label={t("Current lesson", "தற்போதைய பாடம்")}>
      <div className="ts-title-box"><span className="ts-lesson-icon"><Layers3 size={22}/></span>
        <div><span className="ts-subject">{subjectOfLesson(lesson)} <span>·</span> {lesson.grade ? gradeName(lesson.grade, tamil) : t("No class yet", "இன்னும் வகுப்பு இல்லை")} <span>·</span> {lesson.language === "ta" ? "தமிழ்" : "English"}</span>
          <div className="ts-edit-title"><h2>{lessonTitle(lesson.title, tamil)}</h2><button className="ts-icon" disabled={locked || hasDraft} aria-label={t("Edit lesson details", "பாட விவரங்களைத் திருத்து")} onClick={() => setDialog("details")}><Pencil size={14}/></button></div></div>
      </div>
      <div className="ts-lesson-actions"><span className="ts-save-state"><CheckCheck size={15}/>{notebook.loading ? t("Loading…", "ஏற்றுகிறது…") : savedText}</span>
        {lesson.published ? <><button className="ts-btn" disabled={locked || hasDraft} onClick={() => notebook.update(existing => ({ ...existing, published: false }))}>{t("Unpublish", "வெளியீட்டை நிறுத்து")}</button>
          <button className="ts-btn ts-primary" disabled={hasDraft || notebook.saveState !== "saved"} onClick={() => onOpenStudent(lesson.id)}>{t("Student view", "மாணவர் பார்வை")}<ArrowRight size={15}/></button></> :
          <button className="ts-btn ts-publish" disabled={locked || hasDraft}
            title={t("Make this lesson available in Student Workspace", "இந்தப் பாடத்தை மாணவர்களுக்குக் கிடைக்கச் செய்")}
            onClick={() => {
              if (lesson.grade === undefined) { setDialog("details"); setNotice(t("Choose the class for this lesson, then publish it.", "இந்தப் பாடத்துக்கான வகுப்பைத் தேர்ந்தெடுத்து, பிறகு வெளியிடுங்கள்.")); return; }
              notebook.update(existing => ({ ...existing, published: true }));
              setNotice(t("Lesson published for " + gradeName(lesson.grade) + ".", gradeName(lesson.grade, true) + " மாணவர்களுக்குப் பாடம் வெளியிடப்பட்டது."));
            }}><Send size={15}/>{t("Publish lesson", "பாடத்தை வெளியிடு")}</button>}
      </div>
    </section>
    <div className="ts-columns">
      <section className="ts-card ts-board-card" ref={boardRef} aria-label={t("Whiteboard studio", "வெண்பலகை அரங்கு")}>
        <div className="ts-card-head"><div className="ts-heading-group"><span className="ts-card-icon"><Monitor size={18}/></span>
          <h2>{t("Whiteboard", "வெண்பலகை")}</h2></div><span className={historical ? "ts-version ts-past" : "ts-version"}><i/>{historical ? t("Saved state", "சேமித்த பதிவு") : t("Live board", "நேரடிப் பலகை")}</span></div>
        <div className="ts-tools" aria-label={t("Board tools", "பலகைக் கருவிகள்")}>
          <button className="ts-tool ts-select" aria-pressed={!moving} disabled={locked || historical} onClick={() => setMoving(false)}><MousePointer2 size={16}/>{t("Select", "தேர்ந்தெடு")}</button>
          <span className="ts-tool-rule"/>
          {([{ type: "text", label: "Text", labelTa: "உரை", Icon: Type }, { type: "equation", label: "Equation", labelTa: "சமன்பாடு", Icon: Sigma },
            { type: "number", label: "Number", labelTa: "எண்", Icon: Hash }, { type: "triangle", label: "Shape", labelTa: "வடிவம்", Icon: Shapes }] as const)
            .map(({ type, label, labelTa, Icon }) => <button key={type} className="ts-tool" disabled={locked || historical || captureBusy} aria-label={t("Add " + label.toLowerCase(), labelTa + " சேர்")} onClick={() => setEditor({ type })}><Icon size={16}/><span>{t(label, labelTa)}</span></button>)}
          {capture.canCapture && <><span className="ts-tool-rule"/>
            <button className={"ts-tool ts-voice" + (boardVoice ? " is-live" : "")} aria-pressed={boardVoice}
              disabled={boardVoice ? capture.phase === "finishing" : captureBusy || voiceSource !== null || Boolean(voiceBlocked)}
              aria-label={boardVoice ? t("Stop voice recording", "குரல் பதிவை நிறுத்து") : t("Record voice on the board", "பலகையில் குரலைப் பதிவுசெய்")}
              title={boardVoice ? t("Stop recording and save what you said", "பதிவை நிறுத்தி, நீங்கள் சொன்னதைச் சேமி") : voiceBlocked || t("Speak to write on the board and record your explanation", "பேசினால் பலகையில் எழுதும், உங்கள் விளக்கமும் பதிவாகும்")}
              onClick={() => boardVoice ? stopVoice() : startVoice("board")}>
              {boardVoice ? <><span className="ts-live-dot" aria-hidden="true"/><span>{capture.phase === "finishing" ? t("Saving…", "சேமிக்கிறது…") : capture.phase === "requesting" ? t("Starting…", "தொடங்குகிறது…") : t("Stop", "நிறுத்து")}</span>
                {recording && <span className="ts-voice-time">{formatTime(sessionMs)}</span>}</> : <><Mic size={16}/><span>{t("Voice", "குரல்")}</span></>}
            </button></>}
          <button className="ts-tool ts-clear" aria-label={t("Clear board", "பலகையை அழி")} title={t("Clear board", "பலகையை அழி")} disabled={locked || historical || captureBusy || !latest.objects.length} onClick={() => setDialog("clear")}><Eraser size={16}/></button>
        </div>
        <div className={"ts-board-area" + (moving ? " is-moving" : "")}>
          <Board snapshot={tamil ? { ...snapshot, label: boardStepLabel(snapshot.label, true) } : snapshot} tamil={tamil} highlightId={selectedId} onPoint={point}/>
          {!snapshot.objects.length && <div className="ts-empty-board"><span className="ts-board-empty-icon"><Shapes size={24}/></span>
            <strong>{historical ? t("Empty board", "வெற்றுப் பலகை") : t("Your board is ready", "உங்கள் பலகை தயார்")}</strong>
            <span>{historical ? t("No objects in this saved state.", "இந்தச் சேமித்த பதிவில் பொருள் எதுவும் இல்லை.") : capture.canCapture
              ? t("Add an object, or press Voice and say “3x plus 7 equals 22”.", "ஒரு பொருளைச் சேருங்கள், அல்லது ‘குரல்’ பொத்தானை அழுத்தி “ஒன்று கூட்டல் இரண்டு சமம் மூன்று” என்று சொல்லுங்கள்.")
              : t("Add an object to start your explanation.", "விளக்கத்தைத் தொடங்க ஒரு பொருளைச் சேருங்கள்.")}</span>
            {!historical && <button className="ts-btn" disabled={locked || captureBusy} onClick={() => setEditor({ type: "equation" })}><Plus size={14}/>{t("Add object", "பொருளைச் சேர்")}</button>}
          </div>}
        </div>
        {boardVoice && <div className="ts-voice-strip" role="group" aria-label={t("Voice recording", "குரல் பதிவு")}>
          <span className="ts-voice-state"><span className="ts-live-dot" aria-hidden="true"/>
            {capture.phase === "requesting" ? t("Starting the microphone…", "மைக்ரோஃபோனைத் தொடங்குகிறது…") : capture.phase === "finishing" ? t("Saving what you said…", "நீங்கள் சொன்னதைச் சேமிக்கிறது…") : t("Recording ", "பதிவாகிறது ") + formatTime(sessionMs)}</span>
          <p className={"ts-voice-words" + (capture.interim ? " is-interim" : "")}>{heard || t("Speak now. Maths you say is written on the board.", "இப்போது பேசுங்கள். நீங்கள் சொல்லும் கணக்கு பலகையில் எழுதப்படும்.")}</p>
          <span className="ts-voice-tip">{t("Say “write …” or “note down …” to write a sentence, “draw …” to draw a shape, “undo” to remove the last one, or “clear the board”. Press Stop to save.",
            "வாக்கியம் எழுத “… என்று எழுது”, வடிவம் வரைய “… முக்கோணம் வரை”, கடைசியாகச் சேர்த்ததை நீக்க “அதை அழி”, பலகையை அழிக்க “பலகையை அழி” என்று சொல்லுங்கள். சேமிக்க ‘நிறுத்து’ அழுத்துங்கள்.")}</span>
        </div>}
        <div className="ts-selection-bar">
          <span><MousePointer2 size={14}/>{moving ? t("Choose the new position on the board.", "பலகையில் புதிய இடத்தைத் தேர்ந்தெடுங்கள்.") : selected ? selected.label : historical ? t("Viewing saved board", "சேமித்த பலகையைப் பார்க்கிறீர்கள்") : t("Select an object to point at it.", "சுட்டிக்காட்ட ஒரு பொருளைத் தேர்ந்தெடுங்கள்.")}</span>
          <div>{selected && !historical && <><button className="ts-icon" aria-label={t("Edit selected object", "தேர்ந்தெடுத்த பொருளைத் திருத்து")} title={t("Edit selected object", "தேர்ந்தெடுத்த பொருளைத் திருத்து")} disabled={captureBusy} onClick={() => setEditor({ type: selected.type, initial: selected })}><Pencil size={14}/></button>
            <button className="ts-icon" aria-label={t("Move selected object", "தேர்ந்தெடுத்த பொருளை நகர்த்து")} aria-pressed={moving} title={t("Move selected object", "தேர்ந்தெடுத்த பொருளை நகர்த்து")} disabled={captureBusy} onClick={() => setMoving(value => !value)}><Move size={15}/></button>
            <button className="ts-icon" aria-label={t("Remove selected object", "தேர்ந்தெடுத்த பொருளை நீக்கு")} title={t("Remove selected object", "தேர்ந்தெடுத்த பொருளை நீக்கு")} disabled={captureBusy} onClick={() => {
              changeBoard(latest.objects.filter(o => o.id !== selected.id), "Removed " + selected.label); setSelectedId(undefined);
            }}><Trash2 size={14}/></button></>}
            {"speechSynthesis" in window && <button className="ts-icon" disabled={!snapshot.objects.length || captureBusy} onClick={describeBoard}
              aria-label={speaking ? t("Stop board description", "பலகை விளக்கத்தை நிறுத்து") : t("Speak board description", "பலகையை விவரித்துச் சொல்")}
              title={speaking ? t("Stop description", "விளக்கத்தை நிறுத்து") : t("Speak board description", "பலகையை விவரித்துச் சொல்")}>{speaking ? <Square size={14}/> : <Volume2 size={15}/>}</button>}
          </div>
        </div>
        <div className="ts-timeline"><div className="ts-timeline-head"><strong><History size={16}/>{t("Board history", "பலகை வரலாறு")}</strong><span>{t(`Version ${snapshotIndex + 1} of ${lesson.snapshots.length}`, `பதிப்பு ${snapshotIndex + 1} / ${lesson.snapshots.length}`)}</span></div>
          <div className="ts-history-control"><button className="ts-icon" disabled={snapshotIndex <= 0 || captureBusy} onClick={() => viewState(lesson.snapshots[snapshotIndex - 1].id)} aria-label={t("Previous board state", "முந்தைய பலகைப் பதிவு")}><ChevronLeft size={17}/></button>
            <select aria-label={t("Board version", "பலகைப் பதிப்பு")} value={snapshot.id} disabled={captureBusy} onChange={e => viewState(e.target.value)}>{lesson.snapshots.map((s, index) =>
              <option key={s.id} value={s.id}>{formatTime(s.at)} · {boardStepLabel(s.label, tamil)}{index === lesson.snapshots.length - 1 ? t(" (latest)", " (சமீபத்தியது)") : ""}</option>)}</select>
            <button className="ts-icon" disabled={snapshotIndex === lesson.snapshots.length - 1 || captureBusy} onClick={() => viewState(lesson.snapshots[snapshotIndex + 1].id)} aria-label={t("Next board state", "அடுத்த பலகைப் பதிவு")}><ChevronRight size={17}/></button>
          </div>{historical && <button className="ts-text-btn ts-return" onClick={() => viewState(latest.id)}>{t("Return to live board", "நேரடிப் பலகைக்குத் திரும்பு")}<ArrowRight size={14}/></button>}
        </div>
      </section>

      <section className="ts-card ts-capture" aria-label={t("Capture explanations", "விளக்கங்களைப் பதிவுசெய்")}>
        <div className="ts-card-head"><div className="ts-heading-group"><span className="ts-card-icon"><AudioLines size={19}/></span><h2>{t("Explanation capture", "விளக்கப் பதிவு")}</h2></div></div>
        <div className="ts-capture-body"><div className={"ts-mic-panel" + (recording ? " ts-recording" : "")}>
          <div className="ts-mic-panel-top"><span><Radio size={15}/>{panelState}</span>
            {recording && <span className="ts-clock" aria-label={t("Recorded " + formatTime(clipMs) + " of " + formatTime(clipLimitMs), formatTime(clipLimitMs) + "-இல் " + formatTime(clipMs) + " பதிவானது")}><Clock3 size={12}/>{formatTime(clipMs)} / {formatTime(clipLimitMs)}</span>}</div>
          <div className="ts-soundline" aria-hidden="true">{Array.from({ length: 49 }, (_, i) =>
            <i key={i} style={{ height: (7 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * .34)) * 26) + "px" }}/>)}</div>
          {recording ? <button className="ts-record-btn" onClick={stopVoice}><Square size={14} fill="currentColor"/>{t("Stop capture", "பதிவை நிறுத்து")}</button> :
            capture.phase === "requesting" ? <button className="ts-record-btn" onClick={stopVoice}><Square size={14}/>{t("Cancel microphone request", "மைக்ரோஃபோன் கோரிக்கையை ரத்துசெய்")}</button> :
            <button className="ts-record-btn" disabled={!capture.canCapture || captureBusy || voiceSource !== null || Boolean(voiceBlocked)} onClick={() => startVoice("panel")}>
              <Mic size={15}/>{capture.phase === "finishing" ? t("Saving clip…", "துண்டைச் சேமிக்கிறது…") : t("Start capture", "பதிவைத் தொடங்கு")}</button>}
          {capture.canCapture && !captureBusy && voiceBlocked && <p className="ts-mic-reason">{voiceBlocked}</p>}
        </div>
        {capture.canCapture ? <p className="ts-consent-note">{consent ? <><Check size={14}/>{t("Voice recording is allowed for this lesson.", "இந்தப் பாடத்துக்குக் குரல் பதிவு அனுமதிக்கப்பட்டுள்ளது.")}</>
          : t("When you start recording, you will be asked to allow it for this lesson.", "பதிவைத் தொடங்கும்போது, இந்தப் பாடத்துக்கு அனுமதி கேட்கப்படும்.")}</p> :
          <p className="ts-hint">{t("Voice capture is unavailable in this browser. Type your explanation below.", "இந்த உலாவியில் குரல் பதிவு இல்லை. கீழே உங்கள் விளக்கத்தைத் தட்டச்சு செய்யுங்கள்.")}</p>}
        {capture.canDictate && <label className="ts-consent ts-board-speech"><input type="checkbox" checked={writeBySpeech} disabled={locked}
          onChange={e => {
            setWriteBySpeech(e.target.checked);
            try { localStorage.setItem("kuralvizhi.writeBySpeech", e.target.checked ? "on" : "off"); } catch { /* The choice still applies now. */ }
          }}/>
          <span><strong>{t("Write maths on the board as I speak", "நான் பேசும்போதே கணக்கைப் பலகையில் எழுது")}</strong>{t("Say “3x plus 7 equals 22” or “ஒன்று கூட்டல் இரண்டு சமம் மூன்று” while capturing here. You can also say “write Pythagoras theorem”, “draw a triangle ABC with sides 3, 4 and 5 cm”, “undo” or “clear the board”. The Voice button on the board always does this.",
            "இங்கே பதிவுசெய்யும்போது “ஒன்று கூட்டல் இரண்டு சமம் மூன்று” என்று சொல்லுங்கள். “பிதாகரஸ் தேற்றம் என்று எழுது”, “5 செ.மீ ஆரம் உள்ள வட்டம் வரை”, “அதை அழி”, “பலகையை அழி” என்றும் சொல்லலாம். பலகையில் உள்ள ‘குரல்’ பொத்தான் எப்போதும் இதைச் செய்யும்.")}</span></label>}
        {capture.notice && <p className="ts-inline-notice" role="status">{localMessage(capture.notice, tamil)}</p>}
        <label className="ts-transcript-label" htmlFor="ts-transcript">{t("Explanation transcript", "விளக்கத்தின் எழுத்து வடிவம்")}<span>{lesson.language === "ta" ? t("TA", "தமிழ்") : t("EN", "ஆங்கிலம்")}</span></label>
        <textarea id="ts-transcript" maxLength={4000} disabled={locked || historical} value={capture.transcript} placeholder={lesson.language === "ta" || tamil ? "உங்கள் விளக்கத்தைப் பேசுங்கள் அல்லது உள்ளிடவும்…" : "Capture your voice, or type your explanation here…"} onChange={e => capture.editTranscript(e.target.value)}/>
        <p className="ts-hint">{historical ? t("Return to the live board to capture an explanation.", "விளக்கத்தைப் பதிவுசெய்ய நேரடிப் பலகைக்குத் திரும்புங்கள்.") : t("Point at the relevant object while speaking or typing.", "பேசும்போதோ தட்டச்சு செய்யும்போதோ தொடர்புடைய பொருளைச் சுட்டிக்காட்டுங்கள்.")}</p>
        {capture.audioUrl && <audio controls src={capture.audioUrl} aria-label={t("Preview recorded explanation", "பதிவுசெய்த விளக்கத்தைக் கேள்")}/>}
        <div className="ts-add-capture"><button className="ts-btn ts-primary" disabled={locked || historical || !capture.transcript.trim() || captureBusy} onClick={() => saveExplanation()}><Plus size={16}/>{t("Add explanation", "விளக்கத்தைச் சேர்")}</button>
          {hasDraft && !captureBusy && <button className="ts-icon" aria-label={t("Discard unsaved explanation", "சேமிக்காத விளக்கத்தை நீக்கு")} title={t("Discard unsaved explanation", "சேமிக்காத விளக்கத்தை நீக்கு")} onClick={() => setDialog("discard")}><Trash2 size={15}/></button>}</div>
        </div>
      </section>
    </div>
    <section className="ts-card cc-entry"><div className="ts-heading-group"><span className="ts-card-icon"><Camera size={18}/></span>
      <div><h2>{t("Physical classroom", "வகுப்பறை")}</h2><p>{t("Save timestamped board images from a camera or video.", "கேமரா அல்லது வீடியோவிலிருந்து நேரத்துடன் பலகைப் படங்களைச் சேமியுங்கள்.")}</p></div></div>
      <button className="ts-btn" disabled={locked || captureBusy} onClick={() => setDialog("classroom")}>{t("Open classroom capture", "வகுப்பறைப் படப்பிடிப்பைத் திற")}<ChevronRight size={14}/></button>
    </section>
    <BindingReview lesson={lesson} onShow={(id, objectId) => {
      if (captureBusy) { setNotice(t("Stop voice capture to view a saved board.", "சேமித்த பலகையைப் பார்க்க, குரல் பதிவை நிறுத்துங்கள்.")); return; }
      viewState(id, objectId); boardRef.current?.scrollIntoView({ block: "center" });
    }} onConfirm={(id, target) => { notebook.update(existing => confirmBinding(existing, id, target)); setNotice(t("Board reference confirmed.", "பலகைக் குறிப்பு உறுதிசெய்யப்பட்டது.")); }}/>
    <footer className="ts-studio-foot"><span role="status">{notice}</span>
      <button className="ts-text-btn ts-delete" disabled={locked || hasDraft || notebook.saveState === "saving" || notebook.saveState === "new"} onClick={() => { setDeleting(null); setDialog("delete"); }}><Trash2 size={13}/>{t("Delete lesson", "பாடத்தை நீக்கு")}</button></footer>
    {dialog === "consent" && <StudioDialog title={t("Record your voice for this lesson?", "இந்தப் பாடத்துக்கு உங்கள் குரலைப் பதிவுசெய்யலாமா?")} close={() => setDialog(null)}>
      <p>{t(`KuralVizhi records what you say and saves it with “${lesson.title}”.`, `நீங்கள் சொல்வதைக் குரல்விழி பதிவுசெய்து “${lessonTitle(lesson.title, true)}” பாடத்துடன் சேமிக்கும்.`)}</p>
      <ul className="ts-consent-list">
        {capture.canRecord && <li>{t(`Audio is saved in parts of up to ${clipLimitMs / 1000} seconds. Students can play them after you publish the lesson.`,
          `ஒலி ${clipLimitMs / 1000} வினாடி வரையிலான பகுதிகளாகச் சேமிக்கப்படும். பாடத்தை வெளியிட்ட பிறகு மாணவர்கள் அவற்றைக் கேட்கலாம்.`)}</li>}
        {capture.canDictate && <li>{t("Your browser turns your speech into text, and may use an online service to do it.", "உங்கள் உலாவி உங்கள் பேச்சை எழுத்தாக்குகிறது; அதற்கு இணையச் சேவையைப் பயன்படுத்தலாம்.")}</li>}
        <li>{t("Recording stops whenever you press Stop.", "‘நிறுத்து’ அழுத்தும்போதெல்லாம் பதிவு நின்றுவிடும்.")}</li>
      </ul>
      <div className="ts-dialog-actions"><button className="ts-btn" onClick={() => setDialog(null)}>{t("Cancel", "ரத்துசெய்")}</button>
        <button className="ts-btn ts-primary" onClick={() => { setConsent(true); setDialog(null); beginVoice(consentFor.current); }}><Mic size={15}/>{t("Allow and start", "அனுமதித்துத் தொடங்கு")}</button></div>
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
    {dialog === "library" && <StudioDialog title={t("My lessons", "என் பாடங்கள்")} close={() => setDialog(null)}>
      {notebook.library.length ? <>
        <p className="ts-hint">{t("Open a lesson to continue teaching it, change its title, class or subject, or delete it.", "ஒரு பாடத்தைத் திறந்து தொடர்ந்து கற்பிக்கலாம்; அதன் தலைப்பு, வகுப்பு, பாடப்பிரிவை மாற்றலாம், அல்லது நீக்கலாம்.")}</p>
        <ul className="ts-library">{notebook.library.map(entry => <li key={entry.id}>
          <button className="ts-library-open" aria-current={entry.id === lesson.id ? "true" : undefined} onClick={() => {
            if (entry.id !== lesson.id) { resetView(); notebook.open(entry); }
            setDialog(null);
          }}><span className="ts-card-icon"><Layers3 size={18}/></span><span><strong>{lessonTitle(entry.title, tamil)}</strong><small>{subjectOfLesson(entry)} · {entry.grade ? gradeName(entry.grade, tamil) : t("No class yet", "இன்னும் வகுப்பு இல்லை")} · {entry.published ? t("Published", "வெளியிடப்பட்டது") : t("Draft", "வரைவு")}</small></span>
            {entry.id === lesson.id ? <Check size={16}/> : <ChevronRight size={16}/>}</button>
          <button className="ts-icon" aria-label={t("Edit details of " + entry.title, lessonTitle(entry.title, true) + " விவரங்களைத் திருத்து")} title={t("Edit title, class and subject", "தலைப்பு, வகுப்பு, பாடப்பிரிவைத் திருத்து")} onClick={() => {
            if (entry.id !== lesson.id) { resetView(); notebook.open(entry); }
            setDialog("details");
          }}><Pencil size={15}/></button>
          <button className="ts-icon ts-icon-danger" aria-label={t("Delete " + entry.title, lessonTitle(entry.title, true) + " பாடத்தை நீக்கு")} title={t("Delete lesson", "பாடத்தை நீக்கு")} onClick={() => { setDeleting(entry); setDialog("delete"); }}><Trash2 size={15}/></button>
        </li>)}</ul></> :
        <p className="ts-hint">{t("Create a lesson or add to your board to save your first draft.", "உங்கள் முதல் வரைவைச் சேமிக்க, ஒரு பாடத்தை உருவாக்குங்கள் அல்லது பலகையில் ஏதாவது சேருங்கள்.")}</p>}
    </StudioDialog>}
    {(dialog === "clear" || dialog === "delete" || dialog === "discard") && (() => {
      const target = deleting ?? lesson;
      const close = () => { if (!removing) { setDialog(deleting ? "library" : null); setDeleting(null); } };
      return <StudioDialog close={close}
        title={dialog === "clear" ? t("Clear the live board?", "நேரடிப் பலகையை அழிக்கலாமா?") : dialog === "delete" ? t("Delete this lesson?", "இந்தப் பாடத்தை நீக்கலாமா?") : t("Discard this explanation?", "இந்த விளக்கத்தை நீக்கலாமா?")}>
        <p>{dialog === "clear" ? t("Earlier board versions and their bindings will remain available in board history.", "முந்தைய பலகைப் பதிப்புகளும் அவற்றின் இணைப்புகளும் பலகை வரலாற்றில் இருக்கும்.")
          : dialog === "delete" ? t("This permanently deletes “" + target.title + "”, including its recordings and board history. Students will no longer see it.",
            "இது “" + lessonTitle(target.title, true) + "” பாடத்தை, அதன் பதிவுகளுடனும் பலகை வரலாற்றுடனும் நிரந்தரமாக நீக்கும். மாணவர்களுக்கு இனி அது தெரியாது.")
          : t("This removes the unsaved transcript and any audio clip.", "இது சேமிக்காத எழுத்து வடிவத்தையும் ஒலித் துண்டையும் நீக்கும்.")}</p>
        <div className="ts-dialog-actions"><button className="ts-btn" disabled={removing} onClick={close}>{t("Cancel", "ரத்துசெய்")}</button>
          <button className="ts-btn ts-danger" disabled={removing} onClick={async () => {
            if (dialog === "delete") {
              setRemoving(true);
              try {
                const open = target.id === lesson.id;
                await notebook.remove(target.id);
                if (open) resetView();
                setNotice(t("Deleted “" + target.title + "”.", "“" + lessonTitle(target.title, true) + "” நீக்கப்பட்டது."));
              }
              catch (err) { setNotice(problemText(err, t("Could not delete the lesson.", "பாடத்தை நீக்க முடியவில்லை."), tamil)); }
              finally { setRemoving(false); setDeleting(null); }
            } else if (dialog === "clear") { changeBoard([], "Cleared board"); setSelectedId(undefined); }
            else { capture.reset(); writtenBySpeech.current = []; }
            setDialog(null);
          }}>{dialog === "clear" ? t("Clear board", "பலகையை அழி") : dialog === "delete" ? t("Delete lesson", "பாடத்தை நீக்கு") : t("Discard", "நீக்கு")}</button></div>
      </StudioDialog>;
    })()}
    {editor && <ObjectEditor initialType={editor.type} initial={editor.initial} count={latest.objects.length} close={() => setEditor(null)}
      onSave={object => {
        const objects = editor.initial ? latest.objects.map(item => item.id === object.id ? object : item) : [...latest.objects, object];
        changeBoard(objects, (editor.initial ? "Edited " : "Added ") + object.label); setSelectedId(object.id); setEditor(null);
      }}/>}
  </div>;
}
