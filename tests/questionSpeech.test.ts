import assert from 'node:assert/strict'
import test from 'node:test'
import type { DoubtView } from '../src/core/index.ts'
import { questionSpeech } from '../src/teacher/questionSpeech.ts'

const kavitha = { id: 'teacher-kavitha', name: 'Kavitha Raman', nameTa: 'கவிதா ராமன்' }
const doubt = (id: string, question: string, extra: Partial<DoubtView> = {}): DoubtView => ({
  id, studentId: 'student-karthik', classId: '9', lessonId: 'demo-linear', lessonKind: 'board', lessonTitle: 'Linear Equations', subjectId: 'mathematics',
  grade: 9, question, language: 'en', reason: 'unanswered', askedAt: '2026-12-12T05:00:00.000Z', status: 'open',
  studentName: 'Karthik M', studentNameTa: 'கார்த்திக் எம்', teachers: [kavitha], ...extra,
})
const read = (doubts: DoubtView[], earlier: DoubtView[] = [], tamil = false, lesson = 'Linear Equations', askedBy = 'Karthik M') =>
  questionSpeech({ doubts, earlier, lesson, askedBy, you: 'teacher-kavitha', tamil })

test('Listen reads who asked, where, the question and what KuralVizhi told the student, or the reply', () => {
  assert.deepEqual(read([doubt('q-1', 'Why subtract 7 first?', { atMs: 22000, aiAnswer: 'Subtracting 7 keeps 3x on its own.' })]), [
    { text: 'Karthik M asked in “Linear Equations”, at 00:22 in the lesson:', language: 'en' },
    { text: 'Why subtract 7 first?', language: 'en' },
    { text: 'KuralVizhi told the student:', language: 'en' },
    { text: 'Subtracting 7 keeps 3x on its own.', language: 'en' },
  ])
  const first = doubt('q-1', 'Why subtract 7 first?', { status: 'answered', answer: 'Subtracting 7 leaves 3x on its own.', teacherId: 'teacher-kavitha' })
  // A follow-up comes with the conversation so far.
  assert.deepEqual(read([doubt('q-2', 'Why not divide by 3 first?', { followUpOf: 'q-1', reason: 'student' })], [first]).map((part) => part.text), [
    'Karthik M asked a follow-up in “Linear Equations”. Earlier, they asked:',
    'Why subtract 7 first?',
    'You replied:',
    'Subtracting 7 leaves 3x on its own.',
    'Now they ask:',
    'Why not divide by 3 first?',
  ])
  // Several students, different explanations, and a question closed by another teacher.
  const asked = [doubt('q-3', 'Is 22 the answer?', { aiAnswer: 'No, x is.' }), doubt('q-4', 'Is 22 the answer?', { studentId: 'student-sneha', aiAnswer: 'x = 5 is.' })]
  assert.deepEqual(read(asked, [], false, 'Linear Equations', 'Karthik M and Sneha J').map((part) => part.text), [
    '2 students asked this in “Linear Equations”: Karthik M and Sneha J.', 'Is 22 the answer?', 'KuralVizhi explained it in 2 different ways. Each is shown on the page.',
  ])
  const closed = doubt('q-5', 'Who wrote Hamlet?', { status: 'closed', teacherId: 'teacher-senthil' })
  assert.deepEqual(read([closed]).map((part) => part.text), ['Karthik M asked in “Linear Equations”:', 'Who wrote Hamlet?', 'It was closed without an answer.'])
  const confirmed = doubt('q-6', 'Why 15?', { status: 'answered', confirmed: true, answer: '22 minus 7 is 15.', teacherId: 'teacher-senthil', teacherName: 'Senthil Kumar', teacherNameTa: 'செந்தில் குமார்' })
  assert.equal(read([confirmed])[2].text, 'Senthil Kumar confirmed KuralVizhi’s explanation:')
})

test('in Tamil, Listen speaks Tamil, and each student’s question and reply keep their own language', () => {
  const ice = (id: string, studentId: string) => doubt(id, 'பனிக்கட்டி ஏன் உருகுகிறது?', {
    studentId, lessonId: 'demo-matter', lessonKind: 'video', lessonTitle: 'States of Matter', subjectId: 'science', grade: 5, language: 'ta', atMs: 90000,
    status: 'answered', answer: 'வெப்பம் அதை நீராக்குகிறது.', teacherId: 'teacher-senthil', teacherName: 'Senthil Kumar', teacherNameTa: 'செந்தில் குமார்',
  })
  assert.deepEqual(read([ice('q-7', 'student-nila'), ice('q-8', 'student-priya')], [], true, 'பருப்பொருளின் நிலைகள்', 'நிலா வி, பிரியா எஸ்'), [
    { text: '“பருப்பொருளின் நிலைகள்” வீடியோவின் 01:30-இல் 2 மாணவர்கள் இதைக் கேட்டனர்: நிலா வி, பிரியா எஸ்.', language: 'ta' },
    { text: 'பனிக்கட்டி ஏன் உருகுகிறது?', language: 'ta' },
    { text: 'செந்தில் குமார் சொன்ன பதில்:', language: 'ta' },
    { text: 'வெப்பம் அதை நீராக்குகிறது.', language: 'ta' },
  ])
  const first = doubt('q-1', 'Why subtract 7 first?', { status: 'answered', answer: '7-ஐக் கழித்தால் 3x மட்டும் இருக்கும்.', teacherId: 'teacher-kavitha' })
  const parts = read([doubt('q-2', 'Why not divide by 3 first?', { followUpOf: 'q-1', reason: 'student' })], [first], true, 'நேரியல் சமன்பாடுகள்', 'கார்த்திக் எம்')
  assert.deepEqual(parts.map((part) => part.language), ['ta', 'en', 'ta', 'ta', 'ta', 'en'])
  assert.equal(parts[0].text, '“நேரியல் சமன்பாடுகள்” பாடத்தில் கார்த்திக் எம் தொடர் கேள்வி கேட்டுள்ளார். முன்பு கேட்டது:')
  assert.deepEqual([parts[2].text, parts[4].text], ['நீங்கள் சொன்ன பதில்:', 'இப்போது கேட்பது:'])
  for (const part of parts.filter((item, index) => item.language === 'ta' && index !== 3)) assert.ok(!/[A-Za-z]/u.test(part.text), part.text)
})
