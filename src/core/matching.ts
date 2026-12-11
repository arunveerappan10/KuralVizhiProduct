const equivalentNumbers: Record<string, string> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5',
  six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  eleven: '11', twelve: '12', fifteen: '15', twenty: '20',
  ஏழு: '7', மூன்று: '3', ஐந்து: '5',
  // Spoken Tamil often uses the object case of a number, such as ஏழைக் கழி.
  ஏழை: '7', ஏழைக்: '7', மூன்றை: '3', மூன்றைக்: '3', ஐந்தை: '5', ஐந்தைக்: '5',
}

export function normalize(text: string): string {
  const words = text.normalize('NFKC').toLocaleLowerCase()
    .replace(/twenty[ -]two/gu, '22')
    .replace(/\+/gu, ' plus ').replace(/=/gu, ' equals ')
    .replace(/−|-(?=\d)|(?<=\d)-|(?<=\s)-(?=\s)|(?<=\b[a-z])-(?=[a-z]\b)/gu, ' minus ')
    .replace(/[×*]/gu, ' times ').replace(/[÷/]/gu, ' divided by ').replace(/\^/gu, ' power ')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(/\s+/u)
  return words.map(word => Object.hasOwn(equivalentNumbers, word) ? equivalentNumbers[word] : word).join(' ')
}

export function containsPhrase(text: string, phrase: string): boolean {
  return Boolean(phrase) && (' ' + text + ' ').includes(' ' + phrase + ' ')
}

export function previousStep(text: string): boolean {
  return /previous\s+(?:board|equation|step)|step\s+before|earlier\s+step|முந்தைய|முன்னைய|முன்பு|கடந்த\s*படி/u.test(text)
}

// Student navigation requires a complete request. A teacher can mention a
// previous step inside a longer explanation, so the binder uses previousStep.
export function isPreviousBoardQuestion(text: string): boolean {
  return /^(?:please )?(?:(?:what happened (?:in |at )?|what was |what did we do in |(?:show(?: me)?|recall|display|explain|review|go back to) ))?(?:the )?(?:previous|earlier) (?:board|equation|step)(?: please)?$/.test(text)
    || /^(?:முந்தைய|முன்னைய|கடந்த) (?:படி(?:யில்|யை)?|பலகை(?:யை|யில்)?|பதிவை|சமன்பாடு|சமன்பாட்டை)(?:[கசதப]|\u{0BCD})*(?: என்ன நடந்தது| என்ன| காட்டு| காட்டுங்கள்| கூறுங்கள்)?$/u.test(text)
    // Spoken forms such as "what did we do before this?"
    || /^(?:what (?:did (?:we|you|they|she|he|the teacher) do|happened|was (?:there|done)) |show(?: me)? (?:what (?:was|happened) )?)?(?:just )?before (?:this|that)(?: step| board)?(?: please)?$/.test(text)
    || /^(?:இதற்கு|இதுக்கு) (?:முன்|முன்பு|முன்னாடி) (?:என்ன நடந்தது|என்ன)$/u.test(text)
}
