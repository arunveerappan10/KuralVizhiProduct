import assert from 'node:assert/strict'
import test from 'node:test'
import { parseSchoolQuestion, type SchoolDirectory, type SchoolQuestion } from '../src/school/schoolQuestions.ts'
import { answerSchoolQuestion, exampleQuestions, type SchoolFacts } from '../src/school/schoolAnswers.ts'

const directory: SchoolDirectory = {
  teachers: [
    { id: 'teacher-kavitha', names: ['Kavitha Raman', 'கவிதா ராமன்'] },
    { id: 'teacher-meena', names: ['Meena Lakshmi', 'மீனா லட்சுமி'] },
    { id: 'teacher-senthil', names: ['Senthil Kumar', 'செந்தில் குமார்'] },
  ],
  students: [
    { id: 'student-priya', names: ['Priya S', 'பிரியா எஸ்'] },
    { id: 'student-arjun', names: ['Arjun K', 'அர்ஜுன் கே'] },
    { id: 'student-ravi', names: ['Ravi Kumar', 'ரவி குமார்'] },
  ],
  lessons: [
    { id: 'demo-linear', names: ['Linear Equations', 'நேரியல் சமன்பாடுகள்'] },
    { id: 'demo-geometry', names: ['Right-Angled Triangles', 'செங்கோண முக்கோணங்கள்'] },
    { id: 'demo-fractions', names: ['Adding Fractions', 'பின்னங்களைக் கூட்டுதல்'] },
    { id: 'demo-matter', names: ['States of Matter', 'பருப்பொருளின் நிலைகள்'] },
  ],
}

/** The question without the details it leaves out. */
const parse = (text: string) => JSON.parse(JSON.stringify(parseSchoolQuestion(text, directory))) as SchoolQuestion

test('the principal’s questions are understood in English and Tamil, with classes, people and lessons by name', () => {
  const cases: [string, SchoolQuestion][] = [
    ['What needs attention?', { kind: 'attention' }],
    ['எதைக் கவனிக்க வேண்டும்?', { kind: 'attention' }],
    ['Any problems today?', { kind: 'attention' }],
    ["Give me today's briefing", { kind: 'briefing' }],
    ['இன்றைய சுருக்கம்', { kind: 'briefing' }],
    ['How is the school doing?', { kind: 'briefing' }],
    ['How is Class 9 doing?', { kind: 'class', grade: 9 }],
    ['how is class nine doing', { kind: 'class', grade: 9 }],
    ['9th standard', { kind: 'class', grade: 9 }],
    ['ninth std', { kind: 'class', grade: 9 }],
    ['Class IX', { kind: 'class', grade: 9 }],
    ['9ஆம் வகுப்பு எப்படி இருக்கிறது?', { kind: 'class', grade: 9 }],
    ['9-ஆம் வகுப்பு', { kind: 'class', grade: 9 }],
    ['ஒன்பதாம் வகுப்பு', { kind: 'class', grade: 9 }],
    ['How is class 7 doing?', { kind: 'class', grade: 7 }],
    ['Who hasn’t opened their lessons?', { kind: 'notStarted' }],
    ['Who has not started in class 5', { kind: 'notStarted', grade: 5 }],
    ["who hasn't watched adding fractions", { kind: 'notStarted', lessonId: 'demo-fractions' }],
    ['பின்னங்கள் பாடத்தை யார் திறக்கவில்லை', { kind: 'notStarted', lessonId: 'demo-fractions' }],
    ['யார் இன்னும் பாடங்களைத் திறக்கவில்லை?', { kind: 'notStarted' }],
    ['Who was not active this week?', { kind: 'inactive' }],
    ['5ஆம் வகுப்பில் இந்த வாரம் யார் படிக்கவில்லை', { kind: 'inactive', grade: 5 }],
    ['How many questions are waiting?', { kind: 'waiting' }],
    ['pending doubts', { kind: 'waiting' }],
    ['எத்தனை கேள்விகள் காத்திருக்கின்றன?', { kind: 'waiting' }],
    ['How is Kavitha Raman doing?', { kind: 'teacher', id: 'teacher-kavitha' }],
    ['how is kavita doing', { kind: 'teacher', id: 'teacher-kavitha' }],
    ['மீனாவின் பாடங்கள் எப்படி', { kind: 'teacher', id: 'teacher-meena' }],
    ['கவிதா ராமன் பற்றிச் சொல்லுங்கள்', { kind: 'teacher', id: 'teacher-kavitha' }],
    ['How is Priya doing?', { kind: 'student', id: 'student-priya' }],
    ["Priya's progress", { kind: 'student', id: 'student-priya' }],
    ['பிரியாவின் முன்னேற்றம்', { kind: 'student', id: 'student-priya' }],
    ['How is Kumar doing', { kind: 'ambiguous', ids: ['teacher-senthil', 'student-ravi'] }],
    ['How is Kumar sir doing', { kind: 'teacher', id: 'teacher-senthil' }],
    ['Where did students get lost?', { kind: 'lost' }],
    ['மாணவர்கள் எங்கே தடுமாறினார்கள்?', { kind: 'lost' }],
    ['Where did they get stuck in linear equations', { kind: 'lost', lessonId: 'demo-linear' }],
    ['How much teacher time was saved?', { kind: 'saved' }],
    ['How many questions did KuralVizhi answer?', { kind: 'saved' }],
    ['எவ்வளவு நேரம் மிச்சமானது', { kind: 'saved' }],
    ['Which class is doing best?', { kind: 'best' }],
    ['Which class is behind?', { kind: 'behind' }],
    ['Which class is struggling?', { kind: 'behind' }],
    ['Which class needs help?', { kind: 'behind' }],
    ['எந்த வகுப்பு பின்தங்கியுள்ளது?', { kind: 'behind' }],
    ['What is the average progress?', { kind: 'progress' }],
    ['How many students are there?', { kind: 'count', what: 'students' }],
    ['எத்தனை ஆசிரியர்கள்', { kind: 'count', what: 'teachers' }],
    ['how many lessons', { kind: 'count', what: 'lessons' }],
    ['how many questions were asked', { kind: 'count', what: 'questions' }],
    ['How are the teachers doing?', { kind: 'count', what: 'teachers' }],
    ['Who teaches science in class 9?', { kind: 'teaches', grade: 9, subjectId: 'science' }],
    ['Who teaches social science in class 5?', { kind: 'teaches', grade: 5, subjectId: 'social' }],
    ['who teaches maths', { kind: 'teaches', subjectId: 'mathematics' }],
    ['9ஆம் வகுப்பில் அறிவியல் யார் கற்பிக்கிறார்', { kind: 'teaches', grade: 9, subjectId: 'science' }],
    ['Who is the class teacher of class 9?', { kind: 'teaches', grade: 9 }],
    ['Show Class 5 students', { kind: 'show', tab: 'students', grade: 5 }],
    ['show the teachers', { kind: 'show', tab: 'teachers' }],
    ['open lessons for class 9', { kind: 'show', tab: 'lessons', grade: 9 }],
    ['show class 5 teachers', { kind: 'teaches', grade: 5 }],
    ['ஆசிரியர்களைக் காட்டு', { kind: 'show', tab: 'teachers' }],
    ['5ஆம் வகுப்பு மாணவர்களைக் காட்டு', { kind: 'show', tab: 'students', grade: 5 }],
    ['open Kavitha Raman', { kind: 'open', target: 'teacher', id: 'teacher-kavitha' }],
    ['Show Priya', { kind: 'open', target: 'student', id: 'student-priya' }],
    ['show adding fractions', { kind: 'open', target: 'lesson', id: 'demo-fractions' }],
    ['help', { kind: 'help' }],
    ['What can I ask?', { kind: 'help' }],
    ['உதவி', { kind: 'help' }],
    ['okay stop please', { kind: 'stop' }],
    ['நிறுத்து', { kind: 'stop' }],
    ['repeat that', { kind: 'repeat' }],
    ['மீண்டும் சொல்லு', { kind: 'repeat' }],
    ['Hello KuralVizhi', { kind: 'greeting' }],
    ['வணக்கம்', { kind: 'greeting' }],
    ['Thank you', { kind: 'thanks' }],
    ['நன்றி', { kind: 'thanks' }],
    ['What is the weather?', { kind: 'unknown' }],
    ['Is that right?', { kind: 'unknown' }],
    ['', { kind: 'unknown' }],
  ]
  for (const [text, expected] of cases) assert.deepEqual(parse(text), expected, text)
})

/** A small school in English or in Tamil: the same figures with the names and notes in that language. */
function school(tamil: boolean): SchoolFacts {
  const name = (en: string, ta: string) => (tamil ? ta : en)
  const subjects = (teachers: Record<string, string[]>) => (['tamil', 'english', 'mathematics', 'science', 'social'] as const).map((id) => ({
    id,
    name: { tamil: name('Tamil', 'தமிழ்'), english: name('English', 'ஆங்கிலம்'), mathematics: name('Mathematics', 'கணிதம்'), science: name('Science', 'அறிவியல்'), social: name('Social Science', 'சமூக அறிவியல்') }[id],
    teachers: teachers[id] ?? [],
  }))
  const kavitha = name('Kavitha Raman', 'கவிதா ராமன்')
  const meena = name('Meena Lakshmi', 'மீனா லட்சுமி')
  const senthil = name('Senthil Kumar', 'செந்தில் குமார்')
  const arjun = name('Arjun K', 'அர்ஜுன் கே')
  const nila = name('Nila V', 'நிலா வி')
  return {
    hour: 9,
    principal: name('Revathi', 'ரேவதி'),
    school: name('Kalvi Demo Higher Secondary School', 'கல்வி மாதிரி மேல்நிலைப் பள்ளி'),
    totals: { students: 9, teachers: 3, subjects: 3, live: 3, drafts: 1, active: 6, questions: 21 },
    progress: 0.42,
    attention: [
      { tone: 'warn', text: name('Class 10 has no published lessons yet.', '10ஆம் வகுப்புக்கு இன்னும் வெளியிட்ட பாடங்கள் இல்லை.') },
      { tone: 'info', text: name('3 student questions are waiting for a teacher’s answer.', '3 மாணவர் கேள்விகள் ஆசிரியரின் பதிலுக்காகக் காத்திருக்கின்றன.') },
      { tone: 'good', text: name('Class 9 has the highest average progress: 64%.', 'சராசரி முன்னேற்றத்தில் 9ஆம் வகுப்பு முதலிடத்தில் உள்ளது: 64%.') },
    ],
    waiting: { total: 3, unassigned: 1, byTeacher: [{ name: meena, count: 2 }, { name: kavitha, count: 1 }] },
    saved: { since: '2026-12-05T18:30:00.000Z', asked: 30, sent: 4, answered: 26, minutes: 78 },
    classes: [
      { id: '5', grade: 5, students: 6, active: 4, progress: 0.3, lessons: 2, classTeacher: meena, inactive: [arjun, nila],
        subjects: subjects({ tamil: [meena], mathematics: [kavitha], science: [senthil] }) },
      { id: '9', grade: 9, students: 2, active: 2, progress: 0.64, lessons: 2, classTeacher: kavitha, inactive: [],
        subjects: subjects({ mathematics: [kavitha], science: [senthil] }) },
      { id: '10', grade: 10, students: 1, active: 0, progress: 0, lessons: 0, inactive: [name('Divya P', 'திவ்யா பி')], subjects: subjects({}) },
    ],
    teachers: [
      { id: 'teacher-kavitha', name: kavitha, subjectIds: ['mathematics'], subjects: [name('Mathematics', 'கணிதம்')], grades: [5, 9], classTeacherOf: 9,
        published: 3, drafts: 1, reached: 7, questions: 15, waiting: 1, lastUpload: name('3 days ago', '3 நாட்களுக்கு முன்பு') },
      { id: 'teacher-meena', name: meena, subjectIds: ['tamil'], subjects: [name('Tamil', 'தமிழ்')], grades: [5], classTeacherOf: 5,
        published: 0, drafts: 0, reached: 0, questions: 0, waiting: 2 },
      { id: 'teacher-senthil', name: senthil, subjectIds: ['science'], subjects: [name('Science', 'அறிவியல்')], grades: [5, 9],
        published: 1, drafts: 0, reached: 4, questions: 6, waiting: 0, lastUpload: name('yesterday', 'நேற்று') },
    ],
    students: [
      { id: 'student-priya', name: name('Priya S', 'பிரியா எஸ்'), grade: 5, opened: 2, available: 2, progress: 0.8, timeMs: 25 * 60000, questions: 3,
        lastActive: name('yesterday', 'நேற்று'), activeThisWeek: true },
      { id: 'student-arjun', name: arjun, grade: 5, opened: 0, available: 2, progress: 0, timeMs: 0, questions: 0, activeThisWeek: false },
      { id: 'student-ravi', name: name('Ravi Kumar', 'ரவி குமார்'), grade: 9, opened: 2, available: 2, progress: 0.64, timeMs: 95 * 60000, questions: 4,
        lastActive: name('2 days ago', '2 நாட்களுக்கு முன்பு'), activeThisWeek: true },
      { id: 'student-divya', name: name('Divya P', 'திவ்யா பி'), grade: 10, opened: 0, available: 0, progress: 0, timeMs: 0, questions: 0, activeThisWeek: false },
    ],
    lessons: [
      { id: 'demo-fractions', title: name('Adding Fractions', 'பின்னங்களைக் கூட்டுதல்'), grade: 5, subject: name('Mathematics', 'கணிதம்'), teacher: kavitha,
        visible: true, published: true, students: 6, viewers: 4, progress: 0.5, questions: 9, notStarted: [arjun, nila] },
      { id: 'demo-matter', title: name('States of Matter', 'பருப்பொருளின் நிலைகள்'), grade: 5, subject: name('Science', 'அறிவியல்'), teacher: senthil,
        visible: true, published: true, students: 6, viewers: 2, progress: 0.2, questions: 3, notStarted: [arjun, nila, name('Harini R', 'ஹரிணி ஆர்'), name('Dinesh S', 'தினேஷ் எஸ்')] },
      { id: 'demo-linear', title: name('Linear Equations', 'நேரியல் சமன்பாடுகள்'), grade: 9, subject: name('Mathematics', 'கணிதம்'), teacher: kavitha,
        visible: true, published: true, students: 2, viewers: 2, progress: 0.64, questions: 9, notStarted: [] },
      { id: 'draft-light', title: name('Light and Shadow', 'ஒளியும் நிழலும்'), visible: false, published: false, students: 0, viewers: 0, progress: 0, questions: 0, notStarted: [] },
    ],
    lost: [{ lessonId: 'demo-linear', title: name('Linear Equations', 'நேரியல் சமன்பாடுகள்'), grade: 9, where: name('Simplify the equation', 'சமன்பாட்டை எளிமைப்படுத்துதல்'), questions: 7, students: 4 }],
  }
}

const english = school(false)
const tamil = school(true)
const answer = (question: SchoolQuestion, facts = english) => answerSchoolQuestion(question, facts, facts === tamil)

test('the answers read out the dashboard’s own figures', () => {
  assert.equal(answer({ kind: 'attention' }).text, '2 things need your attention. Class 10 has no published lessons yet. 3 student questions are waiting for a teacher’s answer. Good news: Class 9 has the highest average progress: 64%.')
  const briefing = answer({ kind: 'briefing' }).text
  assert.ok(briefing.startsWith('Good morning, Revathi. Here is today’s briefing for Kalvi Demo Higher Secondary School. 9 students and 3 teachers. 6 students used KuralVizhi in the last 7 days, and average progress is 42%. Students asked 21 questions, and 3 are waiting for a teacher. 2 things need your attention.'), briefing)
  assert.ok(briefing.endsWith('KuralVizhi saved teachers about 1 hour 18 minutes this week.'), briefing)
  assert.ok(answerSchoolQuestion({ kind: 'briefing' }, { ...english, hour: 18 }, false).text.startsWith('Good evening, Revathi.'))
  assert.deepEqual(answer({ kind: 'waiting' }), {
    text: '3 student questions are waiting for a teacher’s answer. Meena Lakshmi can answer 2 and Kavitha Raman can answer 1. 1 question has no teacher to answer, because nobody teaches that subject in the student’s class.',
    more: { target: { kind: 'tab', tab: 'teachers' }, label: 'Show teachers' },
  })
  assert.deepEqual(answer({ kind: 'class', grade: 5 }), {
    text: 'Class 5 has 6 students. 4 of them used KuralVizhi in the last 7 days, and average progress is 30%. They can see 2 lessons. The class teacher is Meena Lakshmi. Nobody teaches English and Social Science there yet.',
    more: { target: { kind: 'class', classId: '5' }, label: 'Show Class 5 students' },
  })
  assert.equal(answer({ kind: 'class', grade: 7 }).text, 'The school has no Class 7 yet.')
  assert.equal(answer({ kind: 'notStarted' }).text, '4 of 6 students in Class 5 have not opened “States of Matter”: Arjun K, Nila V, Harini R and Dinesh S. 2 of 6 students in Class 5 have not opened “Adding Fractions”: Arjun K and Nila V.')
  assert.equal(answer({ kind: 'notStarted', lessonId: 'demo-linear' }).text, 'Every student in Class 9 has opened “Linear Equations”.')
  assert.equal(answer({ kind: 'notStarted', grade: 10 }).text, 'Class 10 has no published lessons yet.')
  assert.equal(answer({ kind: 'notStarted', lessonId: 'draft-light' }).text, 'Students cannot see “Light and Shadow” yet. It is still a draft.')
  assert.equal(answer({ kind: 'inactive' }).text, '2 of 9 students have not used KuralVizhi in the last 7 days. Class 5: Arjun K. Class 10: Divya P.')
  assert.equal(answer({ kind: 'inactive', grade: 5 }).text, '2 of 6 students in Class 5 have not used KuralVizhi in the last 7 days: Arjun K and Nila V.')
  assert.equal(answer({ kind: 'teacher', id: 'teacher-kavitha' }).text, 'Kavitha Raman teaches Mathematics in Classes 5 and 9, and is the class teacher of Class 9. 3 published lessons and 1 draft, watched by 7 students. Students asked 15 questions in these lessons, and 1 is waiting for an answer. Last upload: 3 days ago.')
  assert.equal(answer({ kind: 'teacher', id: 'teacher-meena' }).text, 'Meena Lakshmi teaches Tamil in Class 5, and is the class teacher of Class 5. 0 published lessons, watched by 0 students. Students asked 0 questions in these lessons, and 2 are waiting for an answer. No uploads yet, only sample lessons.')
  assert.equal(answer({ kind: 'student', id: 'student-priya' }).text, 'Priya S, in Class 5, has opened 2 of 2 lessons, and average progress is 80%. 3 questions asked and 25 minutes of study so far. Last active: yesterday.')
  assert.equal(answer({ kind: 'student', id: 'student-ravi' }).text, 'Ravi Kumar, in Class 9, has opened 2 of 2 lessons, and average progress is 64%. 4 questions asked and 1 hour 35 minutes of study so far. Last active: 2 days ago.')
  assert.equal(answer({ kind: 'student', id: 'student-arjun' }).text, 'Arjun K, in Class 5, has opened 0 of 2 lessons, and average progress is 0%. No study yet.')
  assert.equal(answer({ kind: 'lesson', id: 'demo-fractions' }).text, '“Adding Fractions” (Mathematics, Class 5, Kavitha Raman): 4 of 6 students have watched it, average progress is 50%, and they asked 9 questions. Not started yet: Arjun K and Nila V.')
  assert.deepEqual(answer({ kind: 'lost' }), {
    text: 'Students in Class 9 asked the most at “Simplify the equation” in “Linear Equations”: 7 questions from 4 students. It may need re-teaching.',
    more: { target: { kind: 'lesson', id: 'demo-linear' }, label: 'Open “Linear Equations”' },
  })
  assert.equal(answer({ kind: 'lost', lessonId: 'demo-fractions' }).text, 'Students have not asked about any part of “Adding Fractions” yet.')
  assert.equal(answer({ kind: 'saved' }).text, 'KuralVizhi saved teachers about 1 hour 18 minutes this week. In the last 7 days, students asked 30 questions: KuralVizhi answered 26 and sent 4 to teachers. Each answer counts as 3 minutes, the time a teacher takes to answer one student.')
  assert.equal(answer({ kind: 'progress' }).text, 'Average progress across the school is 42%. Class 9 is highest at 64%, and Class 5 is lowest at 30%. Progress is the share of each class’s lessons that students have reached.')
  assert.equal(answer({ kind: 'best' }).text, 'Class 9 is doing best, with average progress of 64%. 2 of 2 students used KuralVizhi in the last 7 days.')
  assert.equal(answer({ kind: 'behind' }).text, 'Class 5 needs the most help, with average progress of 30%. 4 of 6 students used KuralVizhi in the last 7 days. Class 10 has no published lessons yet.')
  assert.equal(answer({ kind: 'teaches', grade: 5, subjectId: 'social' }).text, 'Nobody teaches Social Science in Class 5 yet.')
  assert.equal(answer({ kind: 'teaches', grade: 9, subjectId: 'science' }).text, 'Science in Class 9 is taught by Senthil Kumar.')
  assert.equal(answer({ kind: 'teaches', subjectId: 'mathematics' }).text, 'Mathematics is taught by Kavitha Raman, in Classes 5 and 9.')
  assert.equal(answer({ kind: 'teaches', grade: 9 }).text, 'In Class 9: Mathematics, Kavitha Raman; Science, Senthil Kumar. Nobody teaches Tamil, English and Social Science in Class 9 yet. The class teacher is Kavitha Raman.')
  assert.equal(answer({ kind: 'count', what: 'classes' }).text, 'There are 3 classes: Class 5, Class 9 and Class 10.')
  assert.equal(answer({ kind: 'count', what: 'lessons' }).text, 'Students can see 3 lessons. 1 more is a draft or is not yet filed under a class and a subject.')
  assert.equal(answer({ kind: 'ambiguous', ids: ['teacher-senthil', 'student-ravi'] }).text, 'More than one person has that name: Senthil Kumar, teacher; Ravi Kumar, Class 9. Say the full name.')
  assert.ok(answer({ kind: 'unknown' }).text.startsWith('Sorry, I can’t answer that yet. Try asking: What needs attention? How is Class 5 doing?'))
  const help = answer({ kind: 'help' }).text
  assert.ok(help.includes('How is Kavitha Raman doing?') && help.endsWith('You can also say: show Class 5 students, or show the teachers.'), help)
})

test('requests to show part of the dashboard go there at once', () => {
  assert.deepEqual(answer({ kind: 'show', tab: 'students', grade: 5 }), {
    text: 'Showing the students in Class 5.', more: { target: { kind: 'class', classId: '5' }, label: 'Show Class 5 students' }, go: true,
  })
  assert.deepEqual(answer({ kind: 'show', tab: 'lessons', grade: 9 }).more?.target, { kind: 'grade', grade: 9 })
  assert.deepEqual(answer({ kind: 'show', tab: 'teachers' }), { text: 'Showing the teachers.', more: { target: { kind: 'tab', tab: 'teachers' }, label: 'Show teachers' }, go: true })
  assert.deepEqual(answer({ kind: 'open', target: 'teacher', id: 'teacher-kavitha' }), {
    text: 'Opening Kavitha Raman.', more: { target: { kind: 'teacher', id: 'teacher-kavitha' }, label: 'Show Kavitha Raman' }, go: true,
  })
  assert.equal(answer({ kind: 'show', tab: 'students', grade: 7 }).go, undefined, 'There is no Class 7 to show')
})

test('Tamil answers are Tamil throughout', () => {
  assert.equal(answer({ kind: 'class', grade: 5 }, tamil).text,
    '5ஆம் வகுப்பில் 6 மாணவர்கள் உள்ளனர். கடந்த 7 நாட்களில் அவர்களில் 4 பேர் குரல்விழியைப் பயன்படுத்தினர்; சராசரி முன்னேற்றம் 30%. அவர்கள் பார்க்கக்கூடிய பாடங்கள்: 2. வகுப்பாசிரியர்: மீனா லட்சுமி. ஆங்கிலம், சமூக அறிவியல் பாடங்களை இன்னும் யாரும் கற்பிக்கவில்லை.')
  assert.equal(answer({ kind: 'waiting' }, tamil).text,
    '3 மாணவர் கேள்விகள் ஆசிரியரின் பதிலுக்காகக் காத்திருக்கின்றன. மீனா லட்சுமி 2 கேள்விகளுக்கும், கவிதா ராமன் 1 கேள்விக்கும் பதில் சொல்லலாம். 1 கேள்விக்குப் பதில் சொல்ல ஆசிரியர் இல்லை; மாணவரின் வகுப்பில் அந்தப் பாடப்பிரிவை யாரும் கற்பிக்கவில்லை.')
  assert.equal(answer({ kind: 'notStarted', lessonId: 'demo-fractions' }, tamil).text,
    '5ஆம் வகுப்பு மாணவர்கள் 6 பேரில் 2 பேர் “பின்னங்களைக் கூட்டுதல்” பாடத்தை இன்னும் திறக்கவில்லை: அர்ஜுன் கே, நிலா வி.')
  // One of something is singular in Tamil.
  const one = { ...tamil, waiting: { total: 1, unassigned: 0, byTeacher: [] }, saved: { ...tamil.saved!, answered: 1, sent: 1 } }
  assert.equal(answerSchoolQuestion({ kind: 'waiting' }, one, true).text, '1 மாணவர் கேள்வி ஆசிரியரின் பதிலுக்காகக் காத்திருக்கிறது.')
  assert.ok(answerSchoolQuestion({ kind: 'saved' }, one, true).text.includes('குரல்விழி 1 கேள்விக்குப் பதில் சொன்னது; 1 கேள்வி ஆசிரியர்களுக்குச் சென்றது.'))
  assert.equal(answerSchoolQuestion({ kind: 'inactive', grade: 10 }, tamil, true).text, '10ஆம் வகுப்பில் உள்ள ஒரே மாணவரான திவ்யா பி கடந்த 7 நாட்களில் குரல்விழியைப் பயன்படுத்தவில்லை.')
  assert.equal(answer({ kind: 'inactive', grade: 10 }).text, 'The only student in Class 10, Divya P, has not used KuralVizhi in the last 7 days.')
  assert.ok(answer({ kind: 'briefing' }, tamil).text.startsWith('வணக்கம், ரேவதி. கல்வி மாதிரி மேல்நிலைப் பள்ளி: இன்றைய சுருக்கம். 9 மாணவர்கள், 3 ஆசிரியர்கள்.'))
  const questions: SchoolQuestion[] = [
    { kind: 'briefing' }, { kind: 'attention' }, { kind: 'waiting' }, { kind: 'saved' }, { kind: 'progress' }, { kind: 'best' }, { kind: 'behind' },
    { kind: 'lost' }, { kind: 'lost', lessonId: 'demo-fractions' }, { kind: 'inactive' }, { kind: 'inactive', grade: 5 }, { kind: 'notStarted' },
    { kind: 'notStarted', grade: 10 }, { kind: 'notStarted', lessonId: 'draft-light' }, { kind: 'class', grade: 9 }, { kind: 'class', grade: 10 },
    { kind: 'class', grade: 7 }, { kind: 'teaches', grade: 9 }, { kind: 'teaches', grade: 5, subjectId: 'social' }, { kind: 'teaches', subjectId: 'mathematics' },
    { kind: 'teacher', id: 'teacher-kavitha' }, { kind: 'teacher', id: 'teacher-meena' }, { kind: 'student', id: 'student-ravi' }, { kind: 'student', id: 'student-arjun' },
    { kind: 'lesson', id: 'demo-fractions' }, { kind: 'lesson', id: 'draft-light' }, ...(['students', 'teachers', 'classes', 'lessons', 'questions'] as const).map((what) => ({ kind: 'count' as const, what })),
    { kind: 'show', tab: 'students', grade: 5 }, { kind: 'show', tab: 'lessons', grade: 9 }, { kind: 'show', tab: 'classes' }, { kind: 'open', target: 'student', id: 'student-priya' },
    { kind: 'ambiguous', ids: ['teacher-senthil', 'student-ravi'] }, { kind: 'help' }, { kind: 'greeting' }, { kind: 'thanks' }, { kind: 'repeat' }, { kind: 'unknown' },
  ]
  for (const question of questions) {
    const { text, more } = answer(question, tamil)
    assert.ok(text && !/[A-Za-z]/u.test(text), `${JSON.stringify(question)}: ${text}`)
    if (more) assert.ok(!/[A-Za-z]/u.test(more.label), more.label)
  }
})

test('every example question is understood as the kind it shows', () => {
  for (const tamilWords of [false, true]) {
    const examples = exampleQuestions({ grade: 5, teacher: tamilWords ? 'கவிதா ராமன்' : 'Kavitha Raman' }, tamilWords)
    assert.deepEqual(examples.map((text) => parse(text).kind), ['attention', 'class', 'notStarted', 'waiting', 'teacher', 'lost'], examples.join(' | '))
  }
})
