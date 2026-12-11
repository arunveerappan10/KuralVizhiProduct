import { useEffect, useMemo, useRef } from 'react'
import { maximumReportMs } from '../core'
import { reportActivity } from '../schoolApi'

/**
 * Tells the school which lessons a student opens, how far they get, how long they study and what they ask,
 * so that teachers and the principal can see who has watched a lesson. Only students are recorded.
 */
export function useStudyRecord(lessonId: string, enabled: boolean) {
  const pending = useRef({ timeMs: 0, positionMs: 0, changed: false })

  useEffect(() => {
    if (!enabled) return
    pending.current = { timeMs: 0, positionMs: 0, changed: false }
    reportActivity({ kind: 'open', lessonId })
    const flush = (leaving = false) => {
      const current = pending.current
      if (!current.changed) return
      reportActivity({
        kind: 'progress', lessonId,
        timeMs: Math.round(Math.min(current.timeMs, maximumReportMs)), positionMs: Math.round(current.positionMs),
      }, leaving)
      pending.current = { timeMs: 0, positionMs: current.positionMs, changed: false }
    }
    const timer = window.setInterval(() => flush(), 15000)
    const hidden = () => { if (document.visibilityState === 'hidden') flush(true) }
    const leaving = () => flush(true)
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', leaving)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', leaving)
      flush(true)
    }
  }, [lessonId, enabled])

  return useMemo(() => ({
    /** Adds study time and the point reached on the lesson clock. */
    progress(timeMs: number, positionMs: number) {
      if (!enabled) return
      const current = pending.current
      current.timeMs += Math.max(0, timeMs)
      current.positionMs = Math.max(current.positionMs, positionMs)
      current.changed = true
    },
    /** A question, with where the student was on the lesson clock, so teachers see where the class got lost. */
    asked(question: string, atMs?: number) {
      if (!enabled || !question.trim()) return
      const place = atMs !== undefined && Number.isFinite(atMs) ? { atMs: Math.round(Math.max(0, atMs)) } : {}
      reportActivity({ kind: 'ask', lessonId, question: question.trim().slice(0, 1000), ...place })
    },
  }), [lessonId, enabled])
}
