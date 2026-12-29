// Kokoro-82M text front end: text normalisation, espeak-ng phonemes with Kokoro's corrections, and
// the phoneme vocabulary. Ported from kokoro-js 1.2.1 (Apache-2.0, hexgrad / Xenova) so the model gets
// exactly the input it was trained on. Pure functions except phonemizeKokoro, which runs espeak-ng.

/** Kokoro phoneme → token id (tokenizer.json of onnx-community/Kokoro-82M-v1.0-ONNX). Id 0 ("$") pads both ends. */
export const KOKORO_VOCAB: Record<string, number> = {"$":0,";":1,":":2,",":3,".":4,"!":5,"?":6,"—":9,"…":10,"\"":11,"(":12,")":13,"“":14,"”":15," ":16,"̃":17,"ʣ":18,"ʥ":19,"ʦ":20,"ʨ":21,"ᵝ":22,"ꭧ":23,"A":24,"I":25,"O":31,"Q":33,"S":35,"T":36,"W":39,"Y":41,"ᵊ":42,"a":43,"b":44,"c":45,"d":46,"e":47,"f":48,"h":50,"i":51,"j":52,"k":53,"l":54,"m":55,"n":56,"o":57,"p":58,"q":59,"r":60,"s":61,"t":62,"u":63,"v":64,"w":65,"x":66,"y":67,"z":68,"ɑ":69,"ɐ":70,"ɒ":71,"æ":72,"β":75,"ɔ":76,"ɕ":77,"ç":78,"ɖ":80,"ð":81,"ʤ":82,"ə":83,"ɚ":85,"ɛ":86,"ɜ":87,"ɟ":90,"ɡ":92,"ɥ":99,"ɨ":101,"ɪ":102,"ʝ":103,"ɯ":110,"ɰ":111,"ŋ":112,"ɳ":113,"ɲ":114,"ɴ":115,"ø":116,"ɸ":118,"θ":119,"œ":120,"ɹ":123,"ɾ":125,"ɻ":126,"ʁ":128,"ɽ":129,"ʂ":130,"ʃ":131,"ʈ":132,"ʧ":133,"ʊ":135,"ʋ":136,"ʌ":138,"ɣ":139,"ɤ":140,"χ":142,"ʎ":143,"ʒ":147,"ʔ":148,"ˈ":156,"ˌ":157,"ː":158,"ʰ":162,"ʲ":164,"↓":169,"→":171,"↗":172,"↘":173,"ᵻ":177}

/** The model accepts at most 512 tokens including the two pads. */
export const KOKORO_MAX_TOKENS = 510

function money(m: string) {
  const unit = m[0] === '$' ? 'dollar' : 'pound'
  const rest = m.slice(1)
  if (Number.isNaN(Number(rest))) return `${rest} ${unit}s`
  if (!rest.includes('.')) return `${rest} ${unit}${rest === '1' ? '' : 's'}`
  const [a, b] = rest.split('.')
  const c = parseInt(b.padEnd(2, '0'), 10)
  return `${a} ${unit}${a === '1' ? '' : 's'} and ${c} ${m[0] === '$' ? (c === 1 ? 'cent' : 'cents') : c === 1 ? 'penny' : 'pence'}`
}
/** "9.81" → "9 point 8 1" (Kokoro reads digits after the point one by one). */
const decimal = (m: string) => {
  const [a, b] = m.split('.')
  return `${a || '0'} point ${b.split('').join(' ')}`
}
/** Clock times only ("3:05"); four-digit years are left alone (maths numbers such as 1235 are not years). */
function clock(m: string) {
  const [h, min] = m.split(':').map(Number)
  return min === 0 ? `${h} o'clock` : min < 10 ? `${h} oh ${min}` : `${h} ${min}`
}

/** Kokoro's English text normalisation (kokoro-js, minus the year rule). */
export function normalizeKokoro(text: string): string {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/«/g, '“')
    .replace(/»/g, '”')
    .replace(/[“”]/g, '"')
    .replace(/\(/g, '«')
    .replace(/\)/g, '»')
    .replace(/[^\S \n]/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/\bD[Rr]\.(?= [A-Z])/g, 'Doctor')
    .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, 'Mister')
    .replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, 'Miss')
    .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, 'Mrs')
    .replace(/\betc\.(?! [A-Z])/gi, 'etc')
    .replace(/(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, clock)
    .replace(/(?<=\d),(?=\d)/g, '')
    .replace(/[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b/gi, money)
    .replace(/\d*\.\d+/g, decimal)
    .replace(/(?<=\d)-(?=\d)/g, ' to ')
    .replace(/(?<=\d)S/g, ' S')
    .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S")
    .replace(/(?<=X')S\b/g, 's')
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, (m) => m.replace(/\./g, '-'))
    .replace(/(?<=[A-Z])\.(?=[A-Z])/gi, '-')
    .trim()
}

const PUNCT = ';:,.!?¡¿—…"«»“”(){}[]'
const PUNCT_RUN = new RegExp(`(\\s*[${PUNCT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}]+\\s*)+`, 'g')

/** Split into text runs and punctuation runs; punctuation is kept verbatim (Kokoro has tokens for it). */
export function splitPunctuation(text: string): { punct: boolean; text: string }[] {
  const out: { punct: boolean; text: string }[] = []
  let last = 0
  for (const m of text.matchAll(PUNCT_RUN)) {
    if (last < m.index!) out.push({ punct: false, text: text.slice(last, m.index) })
    if (m[0].length) out.push({ punct: true, text: m[0] })
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push({ punct: false, text: text.slice(last) })
  return out
}

/** Kokoro's corrections to espeak-ng IPA. `american` selects en-us rules (voices a*), otherwise en-gb (b*). */
export function fixPhonemes(ipa: string, american: boolean): string {
  let s = ipa
    .replace(/kəkˈoːɹoʊ/g, 'kˈoʊkəɹoʊ')
    .replace(/kəkˈɔːɹəʊ/g, 'kˈəʊkəɹəʊ')
    .replace(/ʲ/g, 'j')
    .replace(/r/g, 'ɹ')
    .replace(/x/g, 'k')
    .replace(/ɬ/g, 'l')
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ')
    .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, 'z')
  if (american) s = s.replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di')
  return s.trim()
}

/** Phonemes → token ids with the pad token at both ends. Unknown symbols are dropped (as the tokenizer does). */
export function tokenize(phonemes: string): number[] {
  const ids = [0]
  for (const ch of phonemes) {
    const id = KOKORO_VOCAB[ch]
    if (id !== undefined) ids.push(id)
    if (ids.length > KOKORO_MAX_TOKENS) break
  }
  ids.push(0)
  return ids
}

/** Row of the voice pack for an input of n tokens (without pads): the style vector Kokoro conditions on. */
export function styleRow(pack: Float32Array, tokens: number): Float32Array {
  const row = Math.min(Math.max(tokens, 0), 509)
  return pack.slice(row * 256, row * 256 + 256)
}

type Phonemize = (text: string, language: string) => Promise<string[]>

/** Full text → phoneme string, using espeak-ng ('en-us' for American voices, 'en' for British). */
export async function phonemizeKokoro(text: string, american: boolean, phonemize: Phonemize): Promise<string> {
  const lang = american ? 'en-us' : 'en'
  const parts = splitPunctuation(normalizeKokoro(text))
  const spoken = await Promise.all(parts.map(async (p) => (p.punct ? p.text : (await phonemize(p.text, lang)).join(' '))))
  return fixPhonemes(spoken.join(''), american)
}
