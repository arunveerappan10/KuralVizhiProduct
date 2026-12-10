import { addSegment } from './binding.ts'
import type { BoardObject, BoardSnapshot, LearningConcept, Lesson } from './models'
import type { SubjectId } from './school.ts'

interface Filing {
  subjectId: SubjectId
  grade: number
  teacherId: string
}

function demo(id: string, title: string, subject: string, filing: Filing, snapshots: BoardSnapshot[]): Lesson {
  return {
    id, title, subject, ...filing,
    snapshots: snapshots.map(snapshot => ({ ...snapshot, objects: snapshot.objects.map(object => ({ ...object })) })),
    language: 'en', isDemo: true, published: true,
    createdAt: '2025-01-01T00:00:00.000Z', segments: [], bindings: [], pointerEvents: [], concepts: [],
  }
}

function concept(id: string, label: string, aliases: string[], segmentId: string): LearningConcept {
  return { id, label, aliases, segmentIds: [segmentId] }
}

function record(lesson: Lesson, snapshotId: string, objectId: string, id: string,
  at: number, text: string, translationTa: string): Lesson {
  const snapshot = lesson.snapshots.find(item => item.id === snapshotId)!
  const object = snapshot.objects.find(item => item.id === objectId)!
  // The fixtures go through exactly the same binder as a teacher's live recording.
  const pointer = {
    id: 'point-' + id, objectId, kind: 'point' as const, at,
    x: object.x + object.width / 2, y: object.y + object.height / 2,
  }
  return addSegment({ ...lesson, pointerEvents: [...lesson.pointerEvents, pointer] }, {
    id, start: at, end: at + 2300, text, language: 'en', translationTa,
  })
}

function term(id: string, label: string, x: number, width: number, type: BoardObject['type'] = 'equation'): BoardObject {
  return { id, label, x, y: 145, width, height: 64, type }
}

function linearLesson(): Lesson {
  const left = term('linear-3x', '3x', 213, 72)
  const seven = term('linear-seven', '7', 359, 46, 'number')
  const equals = term('linear-equals', '=', 424, 54)
  const right = term('linear-22', '22', 501, 67, 'number')
  let lesson = demo('demo-linear', 'Linear Equations', 'Mathematics', { subjectId: 'mathematics', grade: 9, teacherId: 'teacher-kavitha' }, [
    { id: 'linear-original', at: 0, label: 'Original equation', objects: [
      left, term('linear-plus', '+', 300, 47), seven, equals, right,
    ] },
    { id: 'linear-subtract', at: 12000, label: 'Subtract from both sides', objects: [
      left, { ...equals, x: 299 }, { ...right, x: 366 }, term('linear-minus', '−', 451, 52), { ...seven, x: 519 },
    ] },
    { id: 'linear-simplify', at: 22000, label: 'Simplify the equation', objects: [
      { ...left, x: 256 }, { ...equals, x: 352 }, term('linear-15', '15', 435, 70, 'number'),
    ] },
    { id: 'linear-solution', at: 31000, label: 'Solve for x', objects: [
      term('linear-x', 'x', 281, 58), { ...equals, x: 360 }, term('linear-5', '5', 441, 49, 'number'),
    ] },
    { id: 'linear-cleared', at: 43000, label: 'Board erased', objects: [] },
  ])
  lesson = record(lesson, 'linear-original', left.id, 'linear-intro', 1000,
    'Our starting equation is 3x + 7 = 22. Three times x plus seven equals twenty-two.',
    'நமது தொடக்கச் சமன்பாடு 3x + 7 = 22. x-இன் மூன்று மடங்குடன் ஏழைக் கூட்டினால் இருபத்திரண்டு கிடைக்கும்.')
  lesson = record(lesson, 'linear-original', seven.id, 'linear-move', 6500,
    'Move this number to the other side.',
    'இந்த எண்ணைச் சமன்பாட்டின் மறுபக்கத்திற்குக் கொண்டு செல்லுங்கள்.')
  lesson = record(lesson, 'linear-subtract', seven.id, 'linear-balance', 14000,
    'Subtract seven from both sides to keep the equation balanced. This gives 3x = 22 − 7.',
    'சமன்பாட்டின் இரு பக்கங்களும் சமமாக இருக்க, இரு பக்கங்களிலிருந்தும் ஏழைக் கழிக்கிறோம். இதனால் 3x = 22 − 7 கிடைக்கிறது.')
  lesson = record(lesson, 'linear-simplify', 'linear-15', 'linear-fifteen', 23500,
    'Twenty-two minus seven equals fifteen, so 3x = 15.',
    'இருபத்திரண்டிலிருந்து ஏழைக் கழித்தால் பதினைந்து கிடைக்கும். எனவே 3x = 15.')
  lesson = record(lesson, 'linear-solution', 'linear-5', 'linear-divide', 33000,
    'Divide both sides by three to isolate x. The solution is x = 5.',
    'x-ஐத் தனியே பெற, சமன்பாட்டின் இரு பக்கங்களையும் மூன்றால் வகுக்கிறோம். எனவே x = 5.')
  lesson.concepts = [
    concept('linear-original-form', 'Starting equation', ['original equation', 'தொடக்கச் சமன்பாடு', 'அசல் சமன்பாடு'], 'linear-intro'),
    concept('linear-constant', 'Which number was moved?', [
      'Which constant moved to the other side?', 'What number did the teacher move?', 'this number',
      'எந்த எண் மாற்றப்பட்டது?', 'எந்த எண்ணை மறுபக்கத்திற்குக் கொண்டு சென்றார்?', 'எந்த எண்ணை நகர்த்தினார்?',
    ], 'linear-move'),
    concept('linear-balance-rule', 'Why did the teacher subtract seven?', [
      'Why subtract 7 from both sides?', 'keeping an equation balanced', 'subtract seven',
      'ஏன் ஏழைக் கழித்தார்?', 'ஆசிரியர் ஏன் ஏழைக் கழித்தார்?', 'ஏன் 7 ஐ கழித்தார்?', 'ஏன் ஏழு கழிக்கப்பட்டது?',
    ], 'linear-balance'),
    concept('linear-simplification', 'Simplify the right side', ['22 minus 7', 'how did we get 15?', 'பதினைந்து எப்படி வந்தது?'], 'linear-fifteen'),
    concept('linear-solve', 'Solve for x', ['What is the value of x?', 'Why divide by three?', 'x இன் மதிப்பு என்ன?'], 'linear-divide'),
  ]
  return lesson
}

function geometryLesson(): Lesson {
  const triangle: BoardObject = {
    id: 'geo-triangle', type: 'triangle', x: 245, y: 57, width: 288, height: 216,
    label: 'Triangle ABC', description: 'A is above B. B is left of C. AB is vertical and BC is horizontal.',
  }
  const annotation = (id: string, label: string, x: number, y: number, width: number): BoardObject =>
    ({ id, type: 'text', x, y, width, height: 32, label })
  const diagram = [
    triangle, annotation('geo-a', 'A', 212, 32, 28), annotation('geo-b', 'B', 213, 274, 28),
    annotation('geo-c', 'C', 541, 263, 30), annotation('geo-ab', '3', 191, 149, 40),
    annotation('geo-bc', '4', 365, 285, 40), annotation('geo-ac', '5', 392, 119, 40),
  ]
  const angle: BoardObject = {
    id: 'geo-right-angle', type: 'angle', x: 245, y: 241, width: 32, height: 32,
    label: 'Right angle at B', description: 'The vertical and horizontal legs meet at vertex B at ninety degrees.',
    color: '#16796d',
  }
  const hypotenuse: BoardObject = {
    ...triangle, id: 'geo-hypotenuse', type: 'line', slope: 'down', label: 'Hypotenuse AC', color: '#16796d',
    description: 'Side AC, of length five, is opposite the right angle at B.',
  }
  const snapshots: BoardSnapshot[] = [
    { id: 'geometry-diagram', at: 0, label: 'Triangle ABC', objects: diagram },
    { id: 'geometry-angle', at: 8500, label: 'Right angle at B', objects: [...diagram, angle] },
    { id: 'geometry-hypotenuse', at: 18000, label: 'Identify the hypotenuse', objects: [...diagram, angle, hypotenuse] },
  ]
  let lesson = demo('demo-geometry', 'Right-Angled Triangles', 'Geometry', { subjectId: 'mathematics', grade: 9, teacherId: 'teacher-kavitha' }, snapshots)
  lesson = record(lesson, snapshots[0].id, triangle.id, 'geo-intro', 1500,
    'Triangle ABC has sides AB of length three, BC of length four, and AC of length five.',
    'ABC முக்கோணத்தில் AB பக்கத்தின் நீளம் மூன்று, BC பக்கத்தின் நீளம் நான்கு, AC பக்கத்தின் நீளம் ஐந்து.')
  lesson = record(lesson, snapshots[1].id, angle.id, 'geo-angle', 10000,
    'This angle at B is ninety degrees. The two legs AB and BC meet at a right angle.',
    'B முனையில் உள்ள இந்தக் கோணம் தொண்ணூறு பாகை. AB, BC ஆகிய இரு பக்கங்களும் இங்கே செங்கோணத்தில் சந்திக்கின்றன.')
  lesson = record(lesson, snapshots[2].id, hypotenuse.id, 'geo-opposite', 20500,
    'This side, AC, is the hypotenuse. It is opposite the right angle and is five units long.',
    'இந்த AC பக்கமே கர்ணம். இது செங்கோணத்திற்கு எதிரே உள்ளது. இதன் நீளம் ஐந்து அலகுகள்.')
  lesson.concepts = [
    concept('geo-sides', 'Triangle ABC', ['What are the side lengths?', 'labelled vertices', 'பக்கங்களின் நீளம் என்ன?'], 'geo-intro'),
    concept('geo-angle-concept', 'Where is the right angle?', [
      'Which angle is ninety degrees?', 'that angle', 'angle at B', 'செங்கோணம் எங்கே உள்ளது?', 'செங்கோணம் எங்கு உள்ளது?',
      'எந்தக் கோணம் 90 பாகை?', 'செங்கோணம் எந்த முனையில் உள்ளது?',
    ], 'geo-angle'),
    concept('geo-hypotenuse-concept', 'Which side is the hypotenuse?', [
      'How long is the hypotenuse?', 'Which side is opposite the right angle?', 'What is the longest side?',
      'கர்ணம் எது?', 'கர்ணத்தின் நீளம் என்ன?', 'கர்ணம் எந்தப் பக்கம்?', 'செங்கோணத்திற்கு எதிரே உள்ள பக்கம் எது?',
    ], 'geo-opposite'),
  ]
  return lesson
}

function fractionsLesson(): Lesson {
  const quarter = term('frac-quarter', '1/4', 170, 96)
  const plus = term('frac-plus', '+', 286, 47)
  const twoQuarters = term('frac-two-quarters', '2/4', 353, 96)
  const equals = term('frac-equals', '=', 469, 54)
  const sameDenominator: BoardObject = {
    id: 'frac-same', type: 'text', label: 'Same denominator: 4', x: 170, y: 245, width: 420, height: 44,
    description: 'Both fractions have the denominator 4.',
  }
  const answer = term('frac-answer', '3/4', 543, 96)
  const snapshots: BoardSnapshot[] = [
    { id: 'fractions-question', at: 0, label: 'Add two fractions', objects: [quarter, plus, twoQuarters, equals, term('frac-unknown', '?', 543, 50)] },
    { id: 'fractions-denominator', at: 10000, label: 'Same denominator', objects: [quarter, plus, twoQuarters, equals, term('frac-unknown', '?', 543, 50), sameDenominator] },
    { id: 'fractions-answer', at: 20000, label: 'Add the numerators', objects: [quarter, plus, twoQuarters, equals, answer, sameDenominator] },
  ]
  let lesson = demo('demo-fractions', 'Adding Fractions', 'Mathematics', { subjectId: 'mathematics', grade: 5, teacherId: 'teacher-kavitha' }, snapshots)
  lesson = record(lesson, snapshots[0].id, quarter.id, 'frac-intro', 1000,
    'This is one quarter: one whole cut into four equal parts, and we take one part. We will add it to two quarters.',
    'இது நான்கில் ஒரு பங்கு: ஒரு முழுமையை நான்கு சம பாகங்களாகப் பிரித்து, அதில் ஒரு பாகத்தை எடுப்பது. இதை நான்கில் இரண்டு பங்குகளுடன் கூட்டப் போகிறோம்.')
  lesson = record(lesson, snapshots[1].id, sameDenominator.id, 'frac-same-size', 11000,
    'Both fractions have the same denominator, four. The parts are the same size, so we can add them directly.',
    'இரண்டு பின்னங்களுக்கும் பகுதி நான்குதான். பாகங்கள் ஒரே அளவில் உள்ளதால், அவற்றை நேரடியாகக் கூட்டலாம்.')
  lesson = record(lesson, snapshots[2].id, answer.id, 'frac-sum', 21000,
    'This answer is three quarters. We add the numerators, one and two, to get three, and the denominator stays four.',
    'இந்த விடை நான்கில் மூன்று. தொகுதிகளான ஒன்றையும் இரண்டையும் கூட்டினால் மூன்று கிடைக்கும். பகுதி நான்காகவே இருக்கும்.')
  lesson.concepts = [
    concept('frac-quarter-meaning', 'What does one quarter mean?', [
      'What is 1/4?', 'What is a quarter?', 'one part out of four', 'நான்கில் ஒரு பங்கு என்றால் என்ன?', 'கால் பங்கு என்றால் என்ன?',
    ], 'frac-intro'),
    concept('frac-same-denominator', 'Why can we add them directly?', [
      'Why is the denominator the same?', 'What is a denominator?', 'same denominator',
      'பகுதி என்றால் என்ன?', 'ஏன் நேரடியாகக் கூட்டலாம்?', 'பகுதி ஏன் மாறவில்லை?',
    ], 'frac-same-size'),
    concept('frac-total', 'What is the answer?', [
      'What is 1/4 + 2/4?', 'How do we add fractions?', 'Why is the answer 3/4?', 'add the numerators',
      'விடை என்ன?', 'பின்னங்களை எப்படிக் கூட்டுவது?', 'தொகுதிகளை ஏன் கூட்டுகிறோம்?',
    ], 'frac-sum'),
  ]
  return lesson
}

function matterLesson(): Lesson {
  const box = (id: string, x: number): BoardObject => ({ id, type: 'rectangle', label: 'Box', x, y: 60, width: 190, height: 240 })
  const words = (id: string, label: string, x: number, y: number, height: number, description?: string): BoardObject =>
    ({ id, type: 'text', label, x: x + 10, y, width: 170, height, ...(description ? { description } : {}) })
  const solid = words('matter-solid', 'Solid', 40, 75, 48, 'A solid keeps a fixed shape.')
  const liquid = words('matter-liquid', 'Liquid', 285, 75, 48, 'A liquid flows and takes the shape of its container.')
  const gas = words('matter-gas', 'Gas', 530, 75, 48, 'A gas spreads out to fill the space it gets.')
  const states = [
    { ...box('matter-solid-box', 40), label: 'Solid box' }, { ...box('matter-liquid-box', 285), label: 'Liquid box' },
    { ...box('matter-gas-box', 530), label: 'Gas box' },
    solid, words('matter-ice', 'Ice', 40, 150, 44), words('matter-shape', 'Fixed shape', 40, 225, 40),
    liquid, words('matter-water', 'Water', 285, 150, 44), words('matter-flows', 'Flows', 285, 225, 40),
    gas, words('matter-steam', 'Steam', 530, 150, 44), words('matter-spreads', 'Spreads out', 530, 225, 40),
  ]
  const melt: BoardObject = { id: 'matter-arrow-melt', type: 'text', label: '→', x: 232, y: 150, width: 50, height: 44, description: 'Heat turns ice into water.' }
  const boil: BoardObject = { id: 'matter-arrow-boil', type: 'text', label: '→', x: 477, y: 150, width: 50, height: 44, description: 'Heat turns water into steam.' }
  const heat = (id: string, x: number): BoardObject => ({ id, type: 'text', label: 'Heat', x, y: 196, width: 50, height: 28 })
  const heatMelt = heat('matter-heat-melt', 232)
  const snapshots: BoardSnapshot[] = [
    { id: 'matter-states', at: 0, label: 'Three states of matter', objects: states },
    { id: 'matter-heat', at: 16000, label: 'Heating changes the state', objects: [...states, melt, heatMelt, boil, heat('matter-heat-boil', 477)] },
  ]
  let lesson = demo('demo-matter', 'States of Matter', 'Science', { subjectId: 'science', grade: 5, teacherId: 'teacher-senthil' }, snapshots)
  lesson = record(lesson, snapshots[0].id, solid.id, 'matter-solid-shape', 1500,
    'A solid has a fixed shape. Ice keeps the same shape even when you move it from one plate to another.',
    'திண்மத்திற்கு ஒரு நிலையான வடிவம் உண்டு. பனிக்கட்டியை ஒரு தட்டிலிருந்து இன்னொரு தட்டுக்கு மாற்றினாலும் அதன் வடிவம் மாறாது.')
  lesson = record(lesson, snapshots[0].id, liquid.id, 'matter-liquid-flow', 6000,
    'A liquid flows. It takes the shape of its container, like water poured into a glass.',
    'திரவம் ஓடும் தன்மை கொண்டது. குவளையில் ஊற்றிய நீரைப் போல, அது வைக்கப்படும் கொள்கலனின் வடிவத்தைப் பெறுகிறது.')
  lesson = record(lesson, snapshots[0].id, gas.id, 'matter-gas-spread', 10500,
    'A gas spreads out to fill all the space it gets. Steam from boiling water spreads into the air.',
    'வாயு தனக்குக் கிடைக்கும் இடம் முழுவதும் பரவுகிறது. கொதிக்கும் நீரிலிருந்து வரும் நீராவி காற்றில் பரவுகிறது.')
  lesson = record(lesson, snapshots[1].id, heatMelt.id, 'matter-heating', 17500,
    'Heat changes the state. With this heat, ice melts into water, and water boils into steam. Cooling changes them back.',
    'வெப்பம் நிலையை மாற்றுகிறது. இந்த வெப்பத்தால் பனிக்கட்டி உருகி நீராகிறது, நீர் கொதித்து நீராவியாகிறது. குளிர்வித்தால் அவை மீண்டும் பழைய நிலைக்குத் திரும்புகின்றன.')
  lesson.concepts = [
    concept('matter-solid-concept', 'What is a solid?', [
      'Why does ice keep its shape?', 'fixed shape', 'திண்மம் என்றால் என்ன?', 'பனிக்கட்டியின் வடிவம் ஏன் மாறவில்லை?',
    ], 'matter-solid-shape'),
    concept('matter-liquid-concept', 'What is a liquid?', [
      'Why does water take the shape of the glass?', 'Does a liquid flow?', 'திரவம் என்றால் என்ன?', 'நீர் ஏன் குவளையின் வடிவத்தைப் பெறுகிறது?',
    ], 'matter-liquid-flow'),
    concept('matter-gas-concept', 'What is a gas?', [
      'Where does the steam go?', 'spreads out', 'வாயு என்றால் என்ன?', 'நீராவி எங்கே போகிறது?',
    ], 'matter-gas-spread'),
    concept('matter-change-concept', 'How does ice become water?', [
      'What does heat do?', 'melting', 'boiling', 'How does water become steam?',
      'பனிக்கட்டி எப்படி நீராகிறது?', 'வெப்பம் என்ன செய்கிறது?', 'நீர் எப்படி நீராவியாகிறது?',
    ], 'matter-heating'),
  ]
  return lesson
}

/** Sample lessons of the demonstration school: two for Class 9 and two for Class 5. */
export function createDemoLessons(): Lesson[] {
  return [linearLesson(), geometryLesson(), fractionsLesson(), matterLesson()]
}
