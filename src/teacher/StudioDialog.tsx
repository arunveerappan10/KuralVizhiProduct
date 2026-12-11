import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useWords } from "../i18n";

export default function StudioDialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { t } = useWords();
  useEffect(() => {
    const element = ref.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  return <dialog className="ts-dialog" ref={ref} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === ref.current) close(); }}>
    <div className="ts-dialog-inner">
      <header><h2 id={titleId}>{title}</h2><button className="ts-icon" aria-label={t("Close dialog", "மூடு")} onClick={close}><X size={18}/></button></header>
      {children}
    </div>
  </dialog>;
}
