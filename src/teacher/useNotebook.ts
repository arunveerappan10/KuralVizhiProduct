import { useCallback, useEffect, useRef, useState } from "react";
import { deleteLesson, listLessons, saveLesson } from "../api";
import { createLesson, sessionTime, subjectName, type Lesson } from "../core";
import type { Teacher } from "../auth/accounts";

type SavedLesson = Lesson & { revision?: number };
type SaveState = "new" | "saving" | "saved" | "error";

/** A new draft in the teacher's first subject. The teacher chooses its class before publishing. */
function draftFor(teacher: Teacher): Lesson {
  const subjectId = teacher.subjects[0];
  return { ...createLesson("Untitled lesson", subjectName(subjectId), teacher.language), subjectId };
}

export function useNotebook(teacher: Teacher) {
  const [lesson, setLesson] = useState(() => draftFor(teacher));
  const [library, setLibrary] = useState<Lesson[]>([]);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>("new");
  const [error, setError] = useState("");
  const current = useRef(lesson);
  const anchor = useRef({ time: performance.now(), offset: 0 });
  const revisions = useRef(new Map<string, number>());
  const queue = useRef(Promise.resolve());
  const sequence = useRef(0);
  const mounted = useRef(true);

  const open = useCallback((item: SavedLesson) => {
    current.current = item;
    anchor.current = { time: performance.now(), offset: sessionTime(item) + 1 };
    setLesson(item);
    setSaveState(revisions.current.has(item.id) ? "saved" : "new");
    setError("");
  }, []);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    listLessons().then(items => {
      if (!active) return;
      const own = (items as SavedLesson[]).filter(item => !item.isDemo);
      own.forEach(item => { if (item.revision !== undefined) revisions.current.set(item.id, item.revision); });
      setLibrary(own);
      if (own.length) open(own[0]);
    }).catch(() => {
      if (active) setError("Could not load saved lessons. Check the connection and reload to retrieve them.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; mounted.current = false; };
  }, [open]);

  const now = useCallback(() => anchor.current.offset + Math.round(performance.now() - anchor.current.time), []);

  function store(next: Lesson) {
    const ticket = ++sequence.current;
    current.current = next;
    setLesson(next);
    setSaveState("saving");
    setError("");
    setLibrary(all => [next, ...all.filter(item => item.id !== next.id)]);
    const work = queue.current.then(async () => {
      const payload: SavedLesson = { ...next };
      const revision = revisions.current.get(next.id);
      if (revision !== undefined) payload.revision = revision;
      const saved = await saveLesson(payload) as SavedLesson;
      if (saved.revision !== undefined) revisions.current.set(saved.id, saved.revision);
      if (mounted.current && current.current.id === next.id && ticket === sequence.current) {
        current.current = saved;
        setLesson(saved);
        setLibrary(all => [saved, ...all.filter(item => item.id !== saved.id)]);
        setSaveState("saved");
      }
    });
    queue.current = work.catch(cause => {
      if (mounted.current && current.current.id === next.id && ticket === sequence.current) {
        setSaveState("error");
        setError(cause instanceof Error ? cause.message : "Could not save this lesson. Try saving again.");
      }
    });
    return work;
  }

  function update(transform: (existing: Lesson) => Lesson) {
    void store(transform(current.current)).catch(() => {});
  }

  /** Deletes a saved lesson. When it is the open lesson, the next one opens. */
  async function remove(id: string) {
    await queue.current;
    if (revisions.current.has(id)) await deleteLesson(id);
    revisions.current.delete(id);
    const remaining = library.filter(item => item.id !== id);
    setLibrary(remaining);
    if (current.current.id === id) open(remaining[0] ?? draftFor(teacher));
  }

  return { lesson, current, now, open, update, store, remove, library, saveState, error, loading };
}
