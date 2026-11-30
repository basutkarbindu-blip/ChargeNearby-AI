const voiceQualities = /natural|neural|google|microsoft|online|premium|human/i

export function selectNaturalEnglishVoice(voices = []) {
  const englishVoices = voices.filter((voice) => /^en(?:-|$)/i.test(voice.lang ?? ''))
  if (!englishVoices.length) return null

  const score = (voice) => {
    const language = (voice.lang ?? '').toLowerCase()
    let value = language === 'en-in' ? 1000 : language.startsWith('en-gb') ? 700 : language.startsWith('en-us') ? 650 : 600
    if (voiceQualities.test(voice.name ?? '')) value += 40
    if (voice.localService === false) value += 8
    return value
  }
  return [...englishVoices].sort((first, second) => score(second) - score(first))[0]
}

export function makeSpeakableText(message) {
  return String(message ?? '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/₹\s*(\d+(?:\.\d+)?)\s*(?:\/\s*kwh|per\s*kwh)\b/gi, '$1 rupees per kilowatt hour')
    .replace(/₹\s*(\d+(?:\.\d+)?)/g, '$1 rupees')
    .replace(/(\d+(?:\.\d+)?)\s*km\b/gi, '$1 kilometers')
    .replace(/(\d+(?:\.\d+)?)\s*kwh\b/gi, '$1 kilowatt hours')
    .replace(/(\d+(?:\.\d+)?)\s*kw\b/gi, '$1 kilowatts')
    .replace(/(\d+(?:\.\d+)?)\s*%/g, '$1 percent')
    .replace(/\bOpenStreetMap\b/gi, 'Open Street Map')
    .replace(/\bCCS\s*2\b/gi, 'C C S two')
    .replace(/\bType\s*2\b/gi, 'Type two')
    .replace(/\bAC\s*\/\s*DC\b/gi, 'A C or D C')
    .replace(/\bAC\b/gi, 'A C')
    .replace(/\bDC\b/gi, 'D C')
    .replace(/\bCHAdeMO\b/gi, 'Chademo')
    .replace(/[•▪◦]/g, '.')
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function splitSpeechSentences(message) {
  const speakable = makeSpeakableText(message)
  return speakable.split(/(?<=[.!?])\s+/).map((sentence) => sentence.trim()).filter(Boolean)
}

export function sentencePauseMs(sentence) {
  return /[?！!]$/.test(sentence) ? 360 : 260
}
