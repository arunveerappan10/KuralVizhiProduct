import { useState, type FormEvent } from "react";
import { newId, type BoardObject } from "../core";
import { useWords } from "../i18n";
import StudioDialog from "./StudioDialog";

export const objectTypes: Record<BoardObject["type"], string> = {
  text: "Text", equation: "Equation", number: "Number", rectangle: "Rectangle",
  triangle: "Right triangle", angle: "Angle", line: "Line", ellipse: "Ellipse",
};

/** The kinds of board object, in Tamil. */
export const objectTypesTa: Record<BoardObject["type"], string> = {
  text: "உரை", equation: "சமன்பாடு", number: "எண்", rectangle: "செவ்வகம்",
  triangle: "செங்கோண முக்கோணம்", angle: "கோணம்", line: "கோடு", ellipse: "நீள்வட்டம்",
};

const defaultSizes: Record<BoardObject["type"], [number, number]> = {
  text: [170, 40], equation: [190, 48], number: [52, 46], rectangle: [120, 70],
  triangle: [160, 104], angle: [60, 56], line: [120, 70], ellipse: [100, 70],
};

export default function ObjectEditor({ initial, initialType, count, close, onSave }: {
  initial?: BoardObject; initialType: BoardObject["type"]; count: number; close: () => void; onSave: (object: BoardObject) => void;
}) {
  const { t, tamil } = useWords();
  const [type, setType] = useState(initial?.type ?? initialType);
  const [label, setLabel] = useState(initial?.label ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [width, setWidth] = useState(initial?.width ?? defaultSizes[type][0]);
  const [height, setHeight] = useState(initial?.height ?? defaultSizes[type][1]);
  const [x, setX] = useState(initial?.x ?? 70 + (count % 3) * 210);
  const [y, setY] = useState(initial?.y ?? 54 + (Math.floor(count / 3) % 3) * 95);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!label.trim()) return;
    const object: BoardObject = {
      ...initial, id: initial?.id ?? newId(), type, label: label.trim(), x, y, width, height,
      description: description.trim() || undefined,
    };
    onSave(object);
  }

  return <StudioDialog title={initial ? t("Edit board object", "பலகைப் பொருளைத் திருத்து") : t("Add a board object", "பலகையில் ஒரு பொருளைச் சேர்")} close={close}>
    <form className="ts-form" onSubmit={submit}>
      <label>{t("Object type", "பொருளின் வகை")}<select value={type} onChange={event => {
        const value = event.target.value as BoardObject["type"];
        const [nextWidth, nextHeight] = defaultSizes[value];
        setType(value); setWidth(nextWidth); setHeight(nextHeight);
        setX(left => Math.min(left, 760 - nextWidth)); setY(top => Math.min(top, 360 - nextHeight));
      }}>{Object.entries(tamil ? objectTypesTa : objectTypes).map(([key, name]) => <option value={key} key={key}>{name}</option>)}</select></label>
      <label>{t("Board label", "பலகையில் எழுதுவது")}<input required autoFocus maxLength={120} value={label}
        placeholder={type === "equation" ? "3x + 7 = 22" : type === "number" ? "7" : t("Enter a label", "எழுத்தை உள்ளிடுங்கள்")}
        onChange={event => setLabel(event.target.value)}/></label>
      <label>{t("Spoken description", "பேசும் விளக்கம்")} <span className="ts-optional">{t("(optional)", "(விருப்பம்)")}</span><input maxLength={300} value={description}
        placeholder={t("What should students hear when exploring this object?", "இந்தப் பொருளைப் பார்க்கும்போது மாணவர்கள் என்ன கேட்க வேண்டும்?")} onChange={event => setDescription(event.target.value)}/></label>
      <details className="ts-geometry"><summary>{t("Position and size", "இடமும் அளவும்")}</summary>
        <div className="ts-coordinate-fields">
          {([
            [t("Left", "இடது"), x, setX, 0, 760 - width], [t("Top", "மேல்"), y, setY, 0, 360 - height],
            [t("Width", "அகலம்"), width, setWidth, 8, 760 - x], [t("Height", "உயரம்"), height, setHeight, 8, 360 - y],
          ] as const).map(([name, value, setter, min, max]) => <label key={name}>{name}<input type="number"
            required min={min} max={max} value={value} onChange={event => setter(Number(event.target.value))}/></label>)}
        </div>
      </details>
      <footer><button type="button" className="ts-btn" onClick={close}>{t("Cancel", "ரத்துசெய்")}</button>
        <button type="submit" className="ts-btn ts-primary" disabled={!label.trim()}>{initial ? t("Save changes", "மாற்றங்களைச் சேமி") : t("Add to board", "பலகையில் சேர்")}</button></footer>
    </form>
  </StudioDialog>;
}
