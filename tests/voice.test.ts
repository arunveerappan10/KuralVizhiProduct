import assert from 'node:assert/strict'
import test from 'node:test'
import { askQuestion, createDemoLessons, matchSpokenChoice, parseVoiceCommand } from '../src/core/index.ts'

test('spoken controls are recognised in English and Tamil, including polite and colloquial forms', () => {
  const cases: [string, string][] = [
    ['Next', 'next'], ['okay next one please', 'next'], ['go to the next step', 'next'], ['அடுத்தது', 'next'],
    ['அடுத்த படிக்குப் போ', 'next'], ['go back', 'previous'], ['பின்னால்', 'previous'], ['start again', 'first'],
    ['Describe the board.', 'describe'], ["What's on the board?", 'describe'], ['பலகையை விவரி', 'describe'],
    ['Can you repeat that?', 'repeat'], ['மீண்டும் சொல்லுங்கள்', 'repeat'],
    ["Play the teacher's recording", 'recording'], ['ஆசிரியர் குரலை இயக்கு', 'recording'],
    ['help', 'help'], ['What can I say?', 'help'], ['உதவி', 'help'],
    ['Go to the library', 'library'], ['பாட நூலகம்', 'library'],
    ['Stop', 'stop'], ['நிறுத்துங்கள்', 'stop'], ['Thank you', 'stop'],
  ]
  for (const [spoken, kind] of cases) assert.equal(parseVoiceCommand(spoken)?.kind, kind, spoken)

  const languages: [string, string][] = [
    ['switch to Tamil', 'ta'], ['தமிழ்', 'ta'], ['தமிழில் பேசுங்கள்', 'ta'],
    ['English', 'en'], ['இங்கிலீஷ்', 'en'], ['ஆங்கிலத்தில் சொல்லுங்கள்', 'en'],
  ]
  for (const [spoken, language] of languages) {
    const command = parseVoiceCommand(spoken)
    assert.equal(command?.kind === 'language' && command.language, language, spoken)
  }
})

test('questions, including ones that start with a control word, are never treated as controls', () => {
  const questions = [
    'Which number was moved?', 'What happened in the previous step?', 'Why did the teacher subtract seven?',
    'Show me the original equation.', 'கர்ணம் எது?', 'முந்தைய படியில் என்ன நடந்தது?',
    'next to the seven what is there', 'Stop the equation from changing?', 'Play with the numbers?',
  ]
  for (const question of questions) assert.equal(parseVoiceCommand(question), null, question)
  // These still reach the evidence engine unchanged.
  const linear = createDemoLessons().find(lesson => lesson.id === 'demo-linear')!
  assert.equal(askQuestion(linear, { text: questions[0], language: 'en' })?.segmentId, 'linear-move')
})

test('students can send a question to their teacher and hear the answers by voice, in English and Tamil', () => {
  const cases: [string, string][] = [
    ['Ask my teacher', 'teacher'], ['ask the teacher', 'teacher'], ['Can you ask my teacher about this?', 'teacher'],
    ['send it to my teacher', 'teacher'], ['send this question to the teacher', 'teacher'], ['tell my teacher', 'teacher'],
    ['I want to ask my teacher', 'teacher'], ['ஆசிரியரிடம் கேள்', 'teacher'], ['ஆசிரியரிடம் கேளுங்கள்', 'teacher'],
    ['இதை டீச்சரிடம் கேளு', 'teacher'], ['ஆசிரியருக்கு அனுப்பு', 'teacher'], ['இந்தக் கேள்வியை ஆசிரியருக்கு அனுப்புங்கள்', 'teacher'],
    ['My questions', 'answers'], ["Read my teacher's answers", 'answers'], ['What did my teacher say?', 'answers'],
    ['Has my teacher replied yet?', 'answers'], ['teachers answers', 'answers'],
    ['என் கேள்விகள்', 'answers'], ['ஆசிரியர் பதில்', 'answers'], ['ஆசிரியரின் பதில்கள்', 'answers'],
  ]
  for (const [spoken, kind] of cases) assert.equal(parseVoiceCommand(spoken)?.kind, kind, spoken)
  // Lesson questions that mention the teacher or an answer stay questions.
  for (const question of ['What is the answer?', 'Why did the teacher subtract seven?', 'What did the teacher write?',
    'ask my teacher why x is 5', 'teacher said subtract what does it mean', 'விடை என்ன?']) {
    assert.equal(parseVoiceCommand(question), null, question)
  }
})

test('a spoken lesson name selects one lesson in either language, and vague requests select none', () => {
  const choices = [
    { id: 'demo-linear', names: ['Linear Equations', 'Mathematics', 'நேரியல் சமன்பாடுகள்', 'கணிதம்'] },
    { id: 'demo-geometry', names: ['Right-Angled Triangles', 'Geometry', 'செங்கோண முக்கோணங்கள்', 'வடிவியல்'] },
    { id: 'custom-algebra', names: ['Moving a constant', 'Mathematics'] },
  ]
  const expected: [string, string | null][] = [
    ['open the triangles lesson', 'demo-geometry'], ['right angle', 'demo-geometry'], ['geometry', 'demo-geometry'],
    ['linear equation', 'demo-linear'], ['Linear Equations please', 'demo-linear'], ['முக்கோணம்', 'demo-geometry'],
    ['சமன்பாடு பாடம்', 'demo-linear'], ['moving a constant', 'custom-algebra'],
    // Two lessons share this subject, so neither is chosen.
    ['mathematics', null], ['history', null], ['open the lesson', null],
  ]
  for (const [spoken, id] of expected) assert.equal(matchSpokenChoice(spoken, choices), id, spoken)
})
