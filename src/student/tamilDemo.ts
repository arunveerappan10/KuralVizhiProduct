import { clock, type BoardSnapshot, type Lesson, type LessonSummary, type QuestionPart } from '../core'
import { boardStepLabel } from '../i18n'

// The demonstration lessons were recorded in English, and the teacher's words were translated into Tamil. These are
// their titles and boards in Tamil, so that a student who learns in Tamil sees Tamil throughout. A teacher's own
// lessons are shown as the teacher made them.

const tamilTitles: Record<string, string> = {
  'demo-linear': 'நேரியல் சமன்பாடுகள்',
  'demo-geometry': 'செங்கோண முக்கோணங்கள்',
  'demo-fractions': 'பின்னங்களைக் கூட்டுதல்',
  'demo-matter': 'பருப்பொருளின் நிலைகள்',
}

/** A lesson's title in the student's language. Only the demonstration lessons have Tamil titles. */
export function demoTitle(lesson: { id: string; title: string }, tamil: boolean): string {
  return (tamil && tamilTitles[lesson.id]) || lesson.title
}

/** The Tamil title and spoken description of each demonstration board. */
export const tamilBoards: Record<string, { title: string; description: string }> = {
  'linear-original': { title: 'தொடக்கச் சமன்பாடு', description: 'மூன்று எக்ஸ் கூட்டல் ஏழு சமம் இருபத்திரண்டு.' },
  'linear-subtract': { title: 'இரு பக்கங்களிலும் கழித்தல்', description: 'மூன்று எக்ஸ் சமம் இருபத்திரண்டு கழித்தல் ஏழு.' },
  'linear-simplify': { title: 'சமன்பாட்டை எளிமைப்படுத்துதல்', description: 'மூன்று எக்ஸ் சமம் பதினைந்து.' },
  'linear-solution': { title: 'எக்ஸின் மதிப்பு', description: 'எக்ஸ் சமம் ஐந்து.' },
  'linear-cleared': { title: 'அழிக்கப்பட்ட பலகை', description: 'பலகையில் இருந்த சமன்பாடு அழிக்கப்பட்டுள்ளது.' },
  'geometry-diagram': { title: 'ABC முக்கோணம்', description: 'B-க்கு மேலே A உள்ளது. B-க்கு வலதுபுறம் C உள்ளது. AB பக்கத்தின் நீளம் மூன்று, BC பக்கத்தின் நீளம் நான்கு, AC பக்கத்தின் நீளம் ஐந்து.' },
  'geometry-angle': { title: 'B முனையில் செங்கோணம்', description: 'ABC முக்கோணத்தில் AB, BC ஆகிய பக்கங்கள் B முனையில் சந்திக்கின்றன. அங்கே குறிக்கப்பட்டுள்ள செங்கோணத்தின் அளவு தொண்ணூறு பாகை.' },
  'geometry-hypotenuse': { title: 'கர்ணத்தை அடையாளம் காணுதல்', description: 'செங்கோணத்திற்கு எதிரே உள்ள AC பக்கம் கர்ணம். அதன் நீளம் ஐந்து அலகுகள்.' },
  'fractions-question': { title: 'இரண்டு பின்னங்களைக் கூட்டுதல்', description: 'நான்கில் ஒன்று கூட்டல் நான்கில் இரண்டு சமம் என்ன?' },
  'fractions-denominator': { title: 'ஒரே பகுதி', description: 'இரண்டு பின்னங்களுக்கும் பகுதி நான்கு.' },
  'fractions-answer': { title: 'தொகுதிகளைக் கூட்டுதல்', description: 'நான்கில் ஒன்று கூட்டல் நான்கில் இரண்டு சமம் நான்கில் மூன்று.' },
  'matter-states': { title: 'பருப்பொருளின் மூன்று நிலைகள்', description: 'திண்மம்: பனிக்கட்டி, நிலையான வடிவம். திரவம்: நீர், ஓடும். வாயு: நீராவி, பரவும்.' },
  'matter-heat': { title: 'வெப்பம் நிலையை மாற்றுகிறது', description: 'வெப்பத்தால் பனிக்கட்டி நீராகிறது, நீர் நீராவியாகிறது.' },
}

/** Tamil labels and descriptions of the objects on the demonstration boards. Letters, numbers and maths stay as they are. */
export const tamilBoardObjects: Record<string, { label: string; description?: string }> = {
  'geo-triangle': { label: 'ABC முக்கோணம்', description: 'B-க்கு மேலே A உள்ளது. B-க்கு வலதுபுறம் C உள்ளது. AB செங்குத்தாகவும் BC கிடைமட்டமாகவும் உள்ளன.' },
  'geo-right-angle': { label: 'B முனையில் செங்கோணம்', description: 'AB, BC ஆகிய பக்கங்கள் B முனையில் தொண்ணூறு பாகைக் கோணத்தில் சந்திக்கின்றன.' },
  'geo-hypotenuse': { label: 'கர்ணம் AC', description: 'AC பக்கம் B முனையில் உள்ள செங்கோணத்திற்கு எதிரே உள்ளது. அதன் நீளம் ஐந்து அலகுகள்.' },
  'frac-same': { label: 'ஒரே பகுதி: 4', description: 'இரண்டு பின்னங்களுக்கும் பகுதி 4.' },
  'matter-solid': { label: 'திண்மம்', description: 'திண்மத்திற்கு நிலையான வடிவம் உண்டு.' },
  'matter-liquid': { label: 'திரவம்', description: 'திரவம் ஓடும், கொள்கலனின் வடிவத்தைப் பெறும்.' },
  'matter-gas': { label: 'வாயு', description: 'வாயு கிடைக்கும் இடம் முழுவதும் பரவும்.' },
  'matter-ice': { label: 'பனிக்கட்டி', description: 'பனிக்கட்டி' },
  'matter-water': { label: 'நீர்', description: 'நீர்' },
  'matter-steam': { label: 'நீராவி', description: 'நீராவி' },
  'matter-shape': { label: 'நிலையான வடிவம்', description: 'நிலையான வடிவம்' },
  'matter-flows': { label: 'ஓடும்', description: 'ஓடும்' },
  'matter-spreads': { label: 'பரவும்', description: 'பரவும்' },
  'matter-heat-melt': { label: 'வெப்பம்', description: 'வெப்பம் பனிக்கட்டியை நீராக்குகிறது.' },
  'matter-heat-boil': { label: 'வெப்பம்', description: 'வெப்பம் நீரை நீராவியாக்குகிறது.' },
  'matter-solid-box': { label: 'திண்மக் கட்டம்' },
  'matter-liquid-box': { label: 'திரவக் கட்டம்' },
  'matter-gas-box': { label: 'வாயுக் கட்டம்' },
  'matter-arrow-melt': { label: '→', description: 'வெப்பம் பனிக்கட்டியை நீராக்குகிறது.' },
  'matter-arrow-boil': { label: '→', description: 'வெப்பம் நீரை நீராவியாக்குகிறது.' },
}

/** A board in the student's language: a demonstration board with its Tamil words, or a teacher's board with its history step in Tamil. */
export function boardIn(lesson: Lesson, snapshot: BoardSnapshot, tamil: boolean): BoardSnapshot {
  if (!tamil) return snapshot
  const board = lesson.isDemo ? tamilBoards[snapshot.id] : undefined
  if (!board) return { ...snapshot, label: boardStepLabel(snapshot.label, true) }
  return { ...snapshot, label: board.title, objects: snapshot.objects.map((object) => ({ ...object, ...tamilBoardObjects[object.id] })) }
}

/** The name of a board in a lesson's history, in the student's language. */
export function boardName(lesson: Lesson, snapshot: BoardSnapshot, tamil: boolean): string {
  if (!tamil) return snapshot.label
  return (lesson.isDemo ? tamilBoards[snapshot.id]?.title : undefined) ?? boardStepLabel(snapshot.label, true)
}

/** A part of a lesson's question map in the workspace language. Teacher Studio saves board steps in English. */
export function partName(part: QuestionPart, index: number, lesson: Pick<LessonSummary, 'kind' | 'isDemo'>, tamil: boolean): string {
  if (lesson.kind === 'board') {
    if (!tamil) return part.label || `Step ${index + 1}`
    const demo = lesson.isDemo && part.boardId ? tamilBoards[part.boardId]?.title : undefined
    return demo ?? (part.label ? boardStepLabel(part.label, true) : `படி ${index + 1}`)
  }
  if (part.label) return tamil && part.labelTa ? part.labelTa : part.label
  return `${clock(part.start)}–${clock(part.end)}`
}
