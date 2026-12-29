// Sentence splitting for narration: one TTS call per sentence keeps latency low
// and lets subtitles follow the voice. Decimals (9.81), abbreviations (e.g., i.e.,
// Fig., Dr., U.S.), initials (J. R. R. Tolkien) and ellipses never end a sentence.

const ABBREVIATIONS = new Set(
  [
    'e.g', 'i.e', 'etc', 'vs', 'cf', 'approx', 'appr', 'ca', 'fig', 'figs', 'eq', 'eqs', 'ref', 'refs', 'sec', 'ch', 'vol',
    'no', 'nos', 'pp', 'dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'st', 'mt', 'u.s', 'u.k', 'e.u', 'a.m', 'p.m',
    'al', 'resp', 'max', 'min', 'avg', 'est', 'dept', 'univ', 'inc', 'ltd', 'co', 'corp', 'jan', 'feb', 'mar', 'apr',
    'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'w.r.t', 'thm', 'lem', 'def', 'cor', 'prop',
  ],
)

/** Longest spoken chunk before we look for a clause boundary to split at. */
export const MAX_SENTENCE = 220

function isAbbreviation(text: string, dot: number): boolean {
  // The word (letters and inner dots) that ends at this full stop.
  const m = /([A-Za-z](?:[A-Za-z.]*[A-Za-z])?)$/.exec(text.slice(0, dot))
  if (!m) return false
  const word = m[1].toLowerCase()
  if (ABBREVIATIONS.has(word) || m[1] === 'p') return true
  // Initials in a run ("J. R. R. Tolkien"); a lone capital is usually a point name ("point P.").
  if (/^[A-Z]$/.test(m[1])) return /^\s[A-Z]\./.test(text.slice(dot + 1)) || /(^|\s)[A-Z]\.\s$/.test(text.slice(0, dot - 1))
  if (/^([a-z]\.)+[a-z]$/i.test(m[1])) return true
  return false
}

/** Split prose into sentences suitable for one TTS request each. */
export function splitSentences(text: string): string[] {
  const s = text.replace(/\s+/g, ' ').trim()
  if (!s) return []
  const out: string[] = []
  let start = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c !== '.' && c !== '!' && c !== '?' && c !== '…') continue
    // Swallow runs of terminators and closing quotes/brackets: "?!", "...", '."', '.)'.
    let j = i
    while (j + 1 < s.length && /[.!?…]/.test(s[j + 1])) j++
    let end = j
    while (end + 1 < s.length && /["'”’)\]]/.test(s[end + 1])) end++
    const next = s.slice(end + 1)
    const run = s.slice(i, j + 1)
    if (c === '.' && run === '.') {
      // Decimal point: 9.81, .5
      if (/\d/.test(s[i - 1] ?? '') && /\d/.test(s[i + 1] ?? '')) continue
      if (isAbbreviation(s, i)) {
        // An abbreviation can still end a sentence when a capitalised word follows and the
        // abbreviation is not one that normally precedes a name/number.
        const word = /([A-Za-z.]+)$/.exec(s.slice(0, i))?.[1].toLowerCase() ?? ''
        const titles = ['dr', 'mr', 'mrs', 'ms', 'prof', 'st', 'mt', 'fig', 'figs', 'eq', 'eqs', 'no', 'nos', 'p', 'pp', 'vs', 'e.g', 'i.e', 'cf', 'approx', 'ref', 'sec', 'ch', 'vol', 'sr', 'jr']
        if (titles.includes(word) || word.length === 1 || !/^ [A-Z]/.test(next) || /^ [A-Z]\./.test(next)) continue
      }
    }
    // Ellipsis inside a sentence ("wait... then") continues unless a capital follows.
    if ((run === '...' || run === '…') && !/^\s*["'“‘(]?[A-Z0-9]/.test(next)) {
      i = j
      continue
    }
    // A terminator must be followed by whitespace or the end of text.
    if (next && !/^\s/.test(next)) continue
    const sentence = s.slice(start, end + 1).trim()
    if (sentence) out.push(sentence)
    start = end + 1
    i = end
  }
  const tail = s.slice(start).trim()
  if (tail) out.push(tail)
  return out.flatMap((x) => shorten(x, MAX_SENTENCE))
}

/** Break an over-long sentence at ; or : or a comma near the middle (recursively). */
export function shorten(sentence: string, max = MAX_SENTENCE): string[] {
  if (sentence.length <= max) return [sentence]
  const mid = sentence.length / 2
  let best = -1
  let bestScore = Infinity
  const depthAt: number[] = []
  let depth = 0
  for (let i = 0; i < sentence.length; i++) {
    const c = sentence[i]
    if (c === '(' || c === '[') depth++
    else if ((c === ')' || c === ']') && depth > 0) depth--
    depthAt[i] = depth
  }
  for (let i = 1; i < sentence.length - 1; i++) {
    const c = sentence[i]
    if (!(c === ';' || c === ':' || c === ',' || c === '—')) continue
    if (sentence[i + 1] !== ' ' || depthAt[i] > 0) continue
    // Do not split inside numbers such as 1,000 or tuples "(2, 3)".
    if (c === ',' && /\d/.test(sentence[i - 1]) && /\d/.test(sentence[i + 2] ?? '')) continue
    // Prefer strong punctuation; penalise distance from the middle.
    const weight = c === ';' ? 0.55 : c === ':' || c === '—' ? 0.7 : 1
    const score = Math.abs(i - mid) * weight
    if (score < bestScore && i > 25 && sentence.length - i > 25) {
      bestScore = score
      best = i
    }
  }
  if (best < 0) {
    // No punctuation: split at the space nearest the middle.
    let sp = sentence.lastIndexOf(' ', Math.floor(mid))
    if (sp < 20) sp = sentence.indexOf(' ', Math.floor(mid))
    if (sp < 0) return [sentence]
    best = sp
  }
  const left = sentence.slice(0, best + 1).trim()
  const right = sentence.slice(best + 1).trim()
  return [...shorten(left, max), ...shorten(right, max)]
}
