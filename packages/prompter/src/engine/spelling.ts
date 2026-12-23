/** Words as the literal model would write them: lowercase letters, with the numbers spelled out in Italian. */

const UNITS = [
  '', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci',
  'undici', 'dodici', 'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove',
]
const TENS = ['', '', 'venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta']

const LONGEST_NUMBER = 12

function belowHundred(n: number): string {
  if (n < 20) return UNITS[n]!
  const tens = TENS[Math.floor(n / 10)]!
  const unit = n % 10
  return (unit === 1 || unit === 8 ? tens.slice(0, -1) : tens) + UNITS[unit]!
}

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100)
  const rest = belowHundred(n % 100)
  if (hundreds === 0) return rest
  const said = `${hundreds === 1 ? '' : UNITS[hundreds]!}cento`
  return (rest.startsWith('ott') ? said.slice(0, -1) : said) + rest
}

/** `one` replaces the whole group when its count is 1: "mille", not "unomila". */
const GROUPS = [
  { size: 1_000_000_000, one: 'unmiliardo', many: 'miliardi' },
  { size: 1_000_000, one: 'unmilione', many: 'milioni' },
  { size: 1_000, one: 'mille', many: 'mila' },
]

/** A run of digits as it is said, in one word. */
export function spellNumber(digits: string): string {
  const oneByOne = digits.length > LONGEST_NUMBER || (digits.length > 1 && digits.startsWith('0'))
  if (oneByOne) return [...digits].map(spellNumber).join('')
  let rest = Number(digits)
  if (rest === 0) return 'zero'
  let said = ''
  for (const { size, one, many } of GROUPS) {
    const count = Math.floor(rest / size)
    rest %= size
    if (count > 0) said += count === 1 ? one : belowThousand(count) + many
  }
  said += belowThousand(rest)
  return said.length > 3 && said.endsWith('tre') ? `${said.slice(0, -1)}é` : said
}

const SYMBOLS: Record<string, string> = { '%': 'percento', '€': 'euro', $: 'dollari', '&': 'e', '+': 'più', '@': 'chiocciola' }

/** Written short, said in full. */
const SHORT: Record<string, string> = { kg: 'chili', km: 'chilometri', cm: 'centimetri', ecc: 'eccetera' }

const ITALIAN = /[a-zàáèéìíòóùú]/

/** Only the letters of a word, as they sound. Empty when there is nothing to say in it. */
export function lettersOf(word: string): string {
  const spelled = word
    .normalize('NFC')
    .toLowerCase()
    .replace(/(?<!\p{L})(kg|km|cm|ecc)(?!\p{L})/gu, (short) => SHORT[short]!)
    .replace(/(?<=\d)\.(?=\d{3}(?!\d))/g, '')
    .replace(/(?<=\d),(?=\d)/g, 'virgola')
    .replace(/(?<=\d)\.(?=\d)/g, 'punto')
    .replace(/\d+/g, spellNumber)
    .replace(/[%€$&+@]/g, (symbol) => SYMBOLS[symbol]!)
  return [...spelled]
    .map((letter) => (ITALIAN.test(letter) ? letter : letter.normalize('NFD').charAt(0)))
    .filter((letter) => ITALIAN.test(letter))
    .join('')
}
