import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useWords } from '../i18n'

/** A modal panel. A form keeps it open when the backdrop is clicked, so typing is never lost. */
export function Sheet({ title, subtitle, close, children, form = false, wide = false }: {
  title: string; subtitle: string; close: () => void; children: ReactNode; form?: boolean
  /** Wider than a form, for tables. */
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const { t } = useWords()
  useEffect(() => {
    const element = ref.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return (
    <dialog ref={ref} className={'sd-sheet' + (form && !wide ? ' sd-sheet-form' : '')} aria-label={title} onCancel={(event) => { event.preventDefault(); close() }}
      onClick={(event) => { if (!form && event.target === ref.current) close() }}>
      <div className="sd-sheet-inner">
        <header>
          <div><h2>{title}</h2><p>{subtitle}</p></div>
          <button type="button" className="sd-icon" onClick={close} aria-label={t('Close', 'மூடு')}><X size={19} /></button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
