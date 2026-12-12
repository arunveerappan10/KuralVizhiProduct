import assert from 'node:assert/strict'
import test from 'node:test'
import { classBriefing, type ClassBriefingFacts } from '../src/teacher/classBriefing.ts'

const week = { since: '2026-12-05T18:30:00.000Z', asked: 18, sent: 3, answered: 15, minutes: 45 }
const kavitha: ClassBriefingFacts = {
  hour: 8,
  name: 'Kavitha',
  saved: week,
  waiting: 2,
  lost: [
    { title: 'Right-Angled Triangles', grade: 9, where: 'Identify the hypotenuse', questions: 12, students: 6, asked: { text: 'Which side is the hypotenuse?', count: 4 } },
    { title: 'Adding Fractions', grade: 5, where: 'Same denominator', questions: 6, students: 3 },
  ],
}

test('the teacher’s class briefing gives the week’s time saved, the questions waiting and where the class got lost', () => {
  assert.deepEqual(classBriefing(kavitha, false), [
    { language: 'en', text: 'Good morning, Kavitha. Here is your class briefing. KuralVizhi saved you about 45 minutes this week. It answered 15 questions from your students, and sent 3 to you. 2 questions are waiting for your answer. In Class 9, your students got lost most at “Identify the hypotenuse” in “Right-Angled Triangles”: 12 questions from 6 students. Re-teach this part. Most asked there, 4 times:' },
    { language: 'en', text: '“Which side is the hypotenuse?”' },
    { language: 'en', text: 'Next is “Same denominator” in “Adding Fractions”, with 6 questions.' },
  ])
  assert.deepEqual(classBriefing({ hour: 15, name: 'Meena', lost: [] }, false), [{
    language: 'en',
    text: 'Good afternoon, Meena. Here is your class briefing. Your students have not asked KuralVizhi anything in the last 7 days. No questions have been placed in your lessons yet, so there is nothing to re-teach.',
  }])
  const quiet = classBriefing({ hour: 19, name: 'Senthil', saved: { ...week, asked: 2, sent: 2, answered: 0, minutes: 0 }, waiting: 0, lost: [] }, false)
  assert.equal(quiet[0].text, 'Good evening, Senthil. Here is your class briefing. Your students asked KuralVizhi 2 questions in the last 7 days, and 2 were sent to you. No questions are waiting for your answer. No questions have been placed in your lessons yet, so there is nothing to re-teach.')
  const long = classBriefing({ ...kavitha, saved: { ...week, minutes: 84 }, waiting: 1 }, false)[0].text
  assert.ok(long.includes('KuralVizhi saved you about 1 hour 24 minutes this week.') && long.includes('1 question is waiting for your answer.'), long)
  const none = classBriefing({ ...kavitha, saved: { ...week, sent: 0, answered: 18, minutes: 54 } }, false)[0].text
  assert.ok(none.includes('KuralVizhi saved you about 54 minutes this week. It answered every question from your students itself.'), none)
  assert.ok(classBriefing({ ...kavitha, saved: { ...week, sent: 0 } }, true)[0].text.includes('உங்கள் மாணவர்களின் எல்லாக் கேள்விகளுக்கும் அதுவே பதில் சொன்னது.'))
})

test('in Tamil the briefing is Tamil, and a student’s question keeps its own language', () => {
  const parts = classBriefing({
    hour: 8,
    name: 'கவிதா',
    saved: week,
    waiting: 1,
    lost: [
      { title: 'செங்கோண முக்கோணங்கள்', grade: 9, where: 'கர்ணத்தை அடையாளம் காணுதல்', questions: 12, students: 6, asked: { text: 'Which side is the hypotenuse?', count: 4 } },
      { title: 'பின்னங்களைக் கூட்டுதல்', grade: 5, where: 'ஒரே பகுதி எண்', questions: 6, students: 3, asked: { text: 'ஏன் பகுதி மாறவில்லை?', count: 2 } },
    ],
  }, true)
  assert.deepEqual(parts.map((part) => part.language), ['ta', 'en', 'ta'])
  assert.equal(parts[0].text, 'வணக்கம், கவிதா. உங்கள் வகுப்புச் சுருக்கம். இந்த வாரம் குரல்விழி உங்களுக்குச் சுமார் 45 நிமிடம் மிச்சப்படுத்தியது. உங்கள் மாணவர்களின் 15 கேள்விகளுக்கு அது பதில் சொன்னது; 3 கேள்விகளை உங்களுக்கு அனுப்பியது. 1 கேள்வி உங்கள் பதிலுக்காகக் காத்திருக்கிறது. 9ஆம் வகுப்பில், “செங்கோண முக்கோணங்கள்” பாடத்தின் “கர்ணத்தை அடையாளம் காணுதல்” பகுதியில் உங்கள் மாணவர்கள் அதிகம் தடுமாறினர்: 6 பேர், 12 கேள்விகள். இந்தப் பகுதியை மீண்டும் கற்பியுங்கள். அங்கே அதிகம் கேட்டது, 4 முறை:')
  assert.equal(parts[1].text, '“Which side is the hypotenuse?”')
  assert.equal(parts[2].text, 'அடுத்து, “பின்னங்களைக் கூட்டுதல்” பாடத்தின் “ஒரே பகுதி எண்” பகுதியில் 6 கேள்விகள்.')
  for (const part of parts.filter((item) => item.language === 'ta')) assert.ok(!/[A-Za-z]/u.test(part.text), part.text)
  const empty = classBriefing({ hour: 8, name: 'மீனா', waiting: 0, lost: [] }, true)
  assert.deepEqual(empty, [{ language: 'ta', text: 'வணக்கம், மீனா. உங்கள் வகுப்புச் சுருக்கம். கடந்த 7 நாட்களில் உங்கள் மாணவர்கள் குரல்விழியிடம் எதுவும் கேட்கவில்லை. உங்கள் பதிலுக்காக எந்தக் கேள்வியும் காத்திருக்கவில்லை. உங்கள் பாடங்களில் இன்னும் கேள்விகள் இல்லை; அதனால் மீண்டும் கற்பிக்க எதுவும் இல்லை.' }])
  // One of something is singular in Tamil.
  const single = classBriefing({ hour: 8, name: 'கவிதா', saved: { ...week, asked: 2, answered: 1, sent: 1, minutes: 3 }, lost: [] }, true)[0].text
  assert.ok(single.includes('உங்கள் மாணவர்களின் 1 கேள்விக்கு அது பதில் சொன்னது; 1 கேள்வியை உங்களுக்கு அனுப்பியது.'), single)
  // A Tamil question in a Tamil briefing stays in the same part's language.
  const tamilQuestion = classBriefing({ hour: 8, name: 'கவிதா', lost: [{ title: 'நேரியல் சமன்பாடுகள்', grade: 9, where: 'எக்ஸின் மதிப்பு', questions: 3, students: 2, asked: { text: 'பதினைந்து எங்கிருந்து வந்தது?', count: 3 } }] }, true)
  assert.deepEqual(tamilQuestion.map((part) => part.language), ['ta', 'ta'])
})
