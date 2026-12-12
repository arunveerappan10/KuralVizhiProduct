// What KuralVizhi says when a student asks a follow-up hands-free, and when a teacher answers questions by voice.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { DoubtView } from '../src/core/index.ts'
import {
  followUpHint, followUpPrompt, followUpReadBack, followUpSent, followUpTarget, followUpWaiting, latestInConversation, noAnswersYet,
} from '../src/student/followUpSpeech.ts'
import {
  answerHelp, finished, questionPrompt, readBack, recipients, sentTo, voiceIntro, type SpokenQuestion,
} from '../src/teacher/answerByVoice.ts'

const doubt = (id: string, question: string, extra: Partial<DoubtView> = {}): DoubtView => ({
  id, studentId: 'student-karthik', classId: '9', lessonId: 'demo-linear', lessonKind: 'board', lessonTitle: 'Linear Equations',
  subjectId: 'mathematics', grade: 9, question, language: 'en', reason: 'student', askedAt: '2026-12-10T09:00:00.000Z', status: 'open',
  studentName: 'Karthik M', studentNameTa: 'கார்த்திக் எம்', teachers: [{ id: 'teacher-kavitha', name: 'Kavitha Raman', nameTa: 'கவிதா ராமன்' }],
  ...extra,
})
const answered = (at: string, answer: string): Partial<DoubtView> => ({
  status: 'answered', answer, answeredAt: at, teacherId: 'teacher-kavitha', teacherName: 'Kavitha Raman', teacherNameTa: 'கவிதா ராமன்',
})
const words = (parts: { text: string }[]) => parts.map((part) => part.text).join(' ')
// Tamil speech frames carry no English words. Names, questions and answers keep their own language in their own parts.
const tamilOnly = (parts: { text: string; language: string }[]) => {
  for (const part of parts) if (part.language === 'ta') assert.doesNotMatch(part.text, /[A-Za-z]/, part.text)
}

test('a spoken follow-up continues the answer the student heard, or else the latest answered conversation', () => {
  const first = doubt('d1', 'How do I check the answer?', { askedAt: '2026-12-10T09:00:00.000Z', ...answered('2026-12-10T10:00:00.000Z', 'Put x = 5 back.') })
  const next = doubt('d2', 'Can I check it with x = 4?', { askedAt: '2026-12-10T11:00:00.000Z', followUpOf: 'd1', ...answered('2026-12-10T12:00:00.000Z', 'No, that gives 19.') })
  const other = doubt('d3', 'Why is 7 moved?', { lessonId: 'demo-other', askedAt: '2026-12-11T09:00:00.000Z', ...answered('2026-12-11T10:00:00.000Z', 'To keep it balanced.') })
  const waiting = doubt('d4', 'What is a variable?', { askedAt: '2026-12-11T11:00:00.000Z' })
  const all = [waiting, other, next, first]

  assert.equal(latestInConversation(first, all).id, 'd2', 'A follow-up continues after the latest question in its conversation')
  assert.equal(followUpTarget(all, 'd1')?.id, 'd2')
  assert.equal(followUpTarget(all, 'd3')?.id, 'd3')
  // Nothing heard yet: the latest answered conversation, on this lesson first.
  assert.equal(followUpTarget(all, null, 'demo-linear')?.id, 'd2')
  assert.equal(followUpTarget(all, null)?.id, 'd3')
  // A conversation still waiting for its answer is returned as it is, so the student hears that it is waiting.
  assert.equal(followUpTarget([waiting], null)?.status, 'open')
  assert.equal(followUpTarget([], null), null)
})

test('the student hears which question the follow-up continues, then their question read back, in English and Tamil', () => {
  const target = doubt('d2', 'Can I check it with x = 4?', answered('2026-12-10T12:00:00.000Z', 'No, that gives 19.'))
  assert.equal(words(followUpPrompt(target, 'en')), 'A follow-up for Kavitha Raman. You last asked: Can I check it with x = 4? Now say your follow-up question.')
  assert.equal(words(followUpReadBack('What about x = 6?', target, 'en')),
    'Your follow-up question: What about x = 6? Say send to send it to Kavitha Raman, say your question again, or say cancel.')
  assert.equal(followUpSent(target, 'en').text, 'Sent to Kavitha Raman. When the answer comes, say my questions to hear it.')
  assert.equal(followUpHint(1, 'en').text, 'To ask more about this, say follow up.')
  assert.equal(followUpHint(3, 'en').text, 'To ask more about the first one, say follow up.')
  assert.match(words(followUpWaiting(doubt('d5', 'What is a variable?'), 'en')), /^This question is still waiting for an answer from Kavitha Raman: What is a variable\?/)

  const tamil = [...followUpPrompt(target, 'ta'), ...followUpReadBack('ஆறைப் போட்டால் என்ன ஆகும்?', target, 'ta'), followUpSent(target, 'ta'),
    followUpHint(1, 'ta'), followUpHint(2, 'ta'), ...followUpWaiting(doubt('d5', 'மாறி என்றால் என்ன?', { language: 'ta' }), 'ta'), noAnswersYet('ta')]
  tamilOnly(tamil)
  assert.match(words(followUpPrompt(target, 'ta')), /^கவிதா ராமன் அவர்களிடம் தொடர் கேள்வி\./)
  // The English question keeps an English voice inside the Tamil prompt.
  assert.deepEqual(followUpPrompt(target, 'ta')[1], { text: 'Can I check it with x = 4?', language: 'en' })
})

test('a teacher answering by voice hears each question, the answer read back, and what to say next, in English and Tamil', () => {
  const karthik = { studentName: 'Karthik M', studentNameTa: 'கார்த்திக் எம்' }
  const sneha = { studentName: 'Sneha J', studentNameTa: 'சினேகா ஜே' }
  assert.equal(recipients([karthik], false), 'Karthik M')
  assert.equal(recipients([karthik, sneha], false), 'Karthik M and Sneha J')
  assert.equal(recipients([karthik, sneha, { studentName: 'Nila R', studentNameTa: 'நிலா ஆர்' }], false), 'all 3 students')
  assert.equal(recipients([karthik, karthik], false), 'Karthik M', 'A student who asked twice is named once')
  assert.equal(recipients([karthik], true), 'கார்த்திக் எம் அவர்களுக்கு')
  assert.equal(recipients([karthik, sneha], true), '2 மாணவர்களுக்கும்')

  const question: SpokenQuestion = {
    key: 'k1', language: 'en', to: 'Karthik M',
    speech: [{ text: 'Karthik M asked in Linear Equations:', language: 'en' }, { text: 'How do I check the answer?', language: 'en' }],
  }
  assert.equal(voiceIntro(2, false).text, '2 questions are waiting. I will read each one, then listen to your answer.')
  assert.equal(voiceIntro(1, false).text, '1 question is waiting. I will read each one, then listen to your answer.')
  assert.equal(words(questionPrompt(question, 1, 2, false)),
    'Question 1 of 2. Karthik M asked in Linear Equations: How do I check the answer? Say your answer, or say skip.')
  assert.equal(words(questionPrompt(question, 1, 1, false)), 'Karthik M asked in Linear Equations: How do I check the answer? Say your answer, or say skip.',
    'A single question is not numbered')
  const repeated = { ...question, previous: 'Put x = 5 back into the equation.', explanation: 'Substitute 5 for x.' }
  assert.equal(words(questionPrompt(repeated, 2, 2, false)), 'Question 2 of 2. Karthik M asked in Linear Equations: How do I check the answer? ' +
    "You answered this question before: Put x = 5 back into the equation. To send it again, say same answer. If KuralVizhi's explanation is right, say confirm. " +
    'Say your answer, or say skip.')
  assert.equal(answerHelp(repeated, false).text, 'Say your answer, and I will read it back. You can also say same answer, confirm, repeat, skip or stop.')
  assert.equal(words(readBack('Put x = 5 back.', 'answer', question, false)), 'Your answer: Put x = 5 back. Say send to send it to Karthik M, say add more, or say your answer again.')
  assert.equal(words(readBack('', 'confirm', question, false)), "You are confirming KuralVizhi's explanation for Karthik M. Say send to confirm it, or say your own answer.")
  assert.equal(sentTo(question, 'answer', false).text, 'Sent to Karthik M.')
  assert.equal(sentTo(question, 'confirm', false).text, 'Confirmed for Karthik M.')
  assert.equal(finished(0, false).text, 'That was the last waiting question.')
  assert.equal(finished(1, false).text, 'That was the last question. The question you skipped is still waiting.')
  assert.equal(finished(2, false).text, 'That was the last question. The 2 questions you skipped are still waiting.')

  // Tamil: the frames are Tamil, and the English answer keeps an English voice.
  const ta: SpokenQuestion = { ...repeated, to: 'கார்த்திக் எம் அவர்களுக்கு', speech: [{ text: 'கார்த்திக் எம் கேட்டது:', language: 'ta' }] }
  const spokenTa = [voiceIntro(2, true), voiceIntro(1, true), ...questionPrompt(ta, 1, 2, true), answerHelp(ta, true),
    ...readBack('Put x = 5 back.', 'answer', ta, true), ...readBack('', 'confirm', ta, true), sentTo(ta, 'answer', true), sentTo(ta, 'confirm', true),
    finished(0, true), finished(1, true), finished(3, true)]
  tamilOnly(spokenTa)
  assert.equal(words(readBack('Put x = 5 back.', 'answer', ta, true)).split(' அனுப்ப ')[0], 'உங்கள் பதில்: Put x = 5 back. கார்த்திக் எம் அவர்களுக்கு')
  assert.deepEqual(readBack('Put x = 5 back.', 'answer', ta, true)[1], { text: 'Put x = 5 back.', language: 'en' })
  assert.equal(sentTo(ta, 'answer', true).text, 'கார்த்திக் எம் அவர்களுக்கு அனுப்பப்பட்டது.')
})
