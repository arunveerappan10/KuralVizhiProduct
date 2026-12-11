import { useState } from "react";
import { Check, ChevronRight, CircleHelp, Link2, MessageSquareText, PencilLine } from "lucide-react";
import { formatTime, type Lesson, type SemanticBinding } from "../core";
import { useWords } from "../i18n";
import { objectTypesTa } from "./ObjectEditor";
import StudioDialog from "./StudioDialog";

// Why KuralVizhi linked an explanation to a board object. The binder saves these reasons in English.
const reasonsTa: Record<string, string> = {
  "Select the referenced object to confirm this explanation.": "இந்த விளக்கத்தை உறுதிசெய்ய, அது குறிக்கும் பொருளைத் தேர்ந்தெடுங்கள்.",
  "Several objects have comparable support. Select the intended object.": "பல பொருள்களுக்கு ஒரே அளவு சான்று உள்ளது. நீங்கள் குறித்த பொருளைத் தேர்ந்தெடுங்கள்.",
  "Matched a nearby classroom gesture to the saved board.": "அருகிலிருந்த சுட்டுதலைச் சேமித்த பலகையுடன் பொருத்தியது.",
  "The explanation names this object on the saved board.": "சேமித்த பலகையில் உள்ள இந்தப் பொருளை விளக்கம் பெயர் சொல்லிக் குறிப்பிடுகிறது.",
  "The previous board step contains a single referenced object.": "முந்தைய பலகைப் பதிவில் குறிப்பிடப்பட்ட பொருள் ஒன்றே உள்ளது.",
  "Confirmed by the teacher.": "ஆசிரியர் உறுதிசெய்தார்.",
  "The teacher wrote this on the board by voice while explaining it.": "விளக்கும்போதே ஆசிரியர் இதைக் குரல் மூலம் பலகையில் எழுதினார்.",
};

export default function BindingReview({ lesson, onShow, onConfirm }: {
  lesson: Lesson; onShow: (snapshotId: string, objectId?: string) => void;
  onConfirm: (bindingId: string, objectId: string) => void;
}) {
  const { t, tamil } = useWords();
  const [editing, setEditing] = useState<SemanticBinding | null>(null);
  const [target, setTarget] = useState("");
  const [filter, setFilter] = useState<"all" | "unresolved">("all");
  const unresolved = lesson.bindings.filter(b => b.status === "unresolved").length;
  const reviewState = lesson.snapshots.find(s => s.id === editing?.snapshotId);
  const askedSegment = lesson.segments.find(s => s.id === editing?.segmentId);
  const visible = [...lesson.segments].reverse().filter(s => filter === "all" || lesson.bindings.some(b => b.segmentId === s.id && b.status === "unresolved"));
  return <section className="ts-card ts-review">
    <div className="ts-card-head ts-review-head"><div className="ts-heading-group"><span className="ts-card-icon"><Link2 size={19}/></span>
      <div><h2>{t("Explanation bindings", "விளக்க இணைப்புகள்")}</h2><p>{t("Review the board evidence behind each explanation.", "ஒவ்வொரு விளக்கத்துக்கும் பின்னால் உள்ள பலகைச் சான்றைச் சரிபாருங்கள்.")}</p></div></div>
      <label className="ts-filter"><span className="ts-sr">{t("Filter explanations", "விளக்கங்களை வடிகட்டு")}</span><select value={filter} onChange={e => setFilter(e.target.value as typeof filter)}>
        <option value="all">{t("All explanations", "எல்லா விளக்கங்களும்")} ({lesson.segments.length})</option><option value="unresolved">{t("Needs review", "சரிபார்க்க வேண்டியவை")} ({unresolved})</option>
      </select></label>
    </div>
    {!visible.length ? <div className="ts-review-empty"><MessageSquareText size={18}/>
      <span>{filter === "unresolved" ? t("No explanations need review.", "சரிபார்க்க வேண்டிய விளக்கம் எதுவும் இல்லை.") : t("Your first explanation and its board reference will appear here.", "உங்கள் முதல் விளக்கமும் அதன் பலகைக் குறிப்பும் இங்கே தோன்றும்.")}</span></div> :
      <ol className="ts-records">{visible.map(segment => {
        const binding = lesson.bindings.find(b => b.segmentId === segment.id);
        const snapshot = lesson.snapshots.find(s => s.id === binding?.snapshotId);
        const object = snapshot?.objects.find(o => o.id === binding?.objectId);
        return <li key={segment.id}>
          <time>{formatTime(segment.start)}</time>
          <div className="ts-record-body">
            <div className="ts-record-quote" lang={segment.language}>“{segment.text}”</div>
            {binding && <div className="ts-record-evidence">
              <span className={binding.status === "confirmed" ? "ts-matched" : "ts-unresolved"}>{binding.status === "confirmed" ? <Check size={13}/> : <CircleHelp size={13}/>}
                {binding.status === "confirmed" ? t("Bound", "இணைக்கப்பட்டது") : t("Needs review", "சரிபார்க்க வேண்டும்")}</span>
              {snapshot && <button type="button" className="ts-text-btn" onClick={() => onShow(snapshot.id, object?.id)}>
                {object?.label ?? snapshot.label}<ChevronRight size={13}/></button>}
              {snapshot && snapshot.objects.length > 0 && <button className="ts-text-btn" onClick={() => {
                setEditing(binding); setTarget(binding.objectId ?? "");
              }}><PencilLine size={13}/>{binding.status === "confirmed" ? t("Edit binding", "இணைப்பைத் திருத்து") : t("Review binding", "இணைப்பைச் சரிபார்")}</button>}
            </div>}
            {binding && <p className="ts-reason">{(tamil && reasonsTa[binding.reason]) || binding.reason}</p>}
            {segment.audioUrl && <audio controls preload="none" src={segment.audioUrl} aria-label={t("Original teacher recording", "ஆசிரியரின் ஒலிப்பதிவு")}/>}
          </div>
        </li>;
      })}</ol>}
    {editing && reviewState && <StudioDialog title={t("Review board reference", "பலகைக் குறிப்பைச் சரிபார்")} close={() => setEditing(null)}>
      <form className="ts-form" onSubmit={e => { e.preventDefault(); if (target) { onConfirm(editing.id, target); setEditing(null); } }}>
        <p className="ts-review-quote">“{askedSegment?.text}”</p>
        <p className="ts-hint">{t(`Choose the object from “${reviewState.label}” at ${formatTime(reviewState.at)}.`, `${formatTime(reviewState.at)}-இல் உள்ள “${reviewState.label}” பதிவிலிருந்து பொருளைத் தேர்ந்தெடுங்கள்.`)}</p>
        <label>{t("Referenced object", "குறிப்பிடப்பட்ட பொருள்")}<select required value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">{t("Choose an object", "ஒரு பொருளைத் தேர்ந்தெடுங்கள்")}</option>{reviewState.objects.map(obj => <option key={obj.id} value={obj.id}>{obj.label} · {tamil ? objectTypesTa[obj.type] : obj.type} ({obj.x}, {obj.y})</option>)}</select></label>
        <footer><button type="button" className="ts-btn" onClick={() => setEditing(null)}>{t("Cancel", "ரத்துசெய்")}</button><button className="ts-btn ts-primary" disabled={!target}>{t("Confirm binding", "இணைப்பை உறுதிசெய்")}</button></footer>
      </form>
    </StudioDialog>}
  </section>;
}
