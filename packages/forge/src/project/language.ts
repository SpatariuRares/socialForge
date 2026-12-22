/**
 * The content language of the posts: `page.language` of reelforge.toml, a code of LANGUAGES
 * (ReelForge's language.py). The engine speaks English; the posts speak the project's language,
 * and the fixed texts the engine writes into them come from here, one table per language with the
 * same keys. A block fragment asks for one with `{{text:<key>}}` (`localized`).
 */

/** One table per language, by code (ISO 639-1); every table has the same keys. */
export const LANGUAGES = {
  it: {
    lang: 'it',
    swipe: 'Scorri →',
    source: 'Fonte:',
    tag_hook: 'Da sapere',
    tag_who: 'Chi è',
    tag_fact: 'Lo sapevi?',
    tag_list: 'In breve',
    tag_figure: 'In numeri',
    label_name: 'Nome della startup',
    label_what: 'Cosa fa',
    label_what_key: 'Il fatto forte, parole di cosa fa (facoltativo)',
    label_sector_emoji: 'Emoji del settore',
    label_tag_who: 'Etichetta di chi è',
    label_hook_text: 'Aggancio, senza emoji',
    label_topic_emoji: 'Emoji del tema',
    label_tag_hook: 'Etichetta del gancio',
  },
  en: {
    lang: 'en',
    swipe: 'Swipe →',
    source: 'Source:',
    tag_hook: 'Good to know',
    tag_who: 'Who they are',
    tag_fact: 'Did you know?',
    tag_list: 'In short',
    tag_figure: 'By the numbers',
    label_name: 'Startup name',
    label_what: 'What it does',
    label_what_key: 'The key fact, words from what it does (optional)',
    label_sector_emoji: 'Sector emoji',
    label_tag_who: 'Who-they-are tag',
    label_hook_text: 'Hook, without emoji',
    label_topic_emoji: 'Topic emoji',
    label_tag_hook: 'Hook tag',
  },
} as const satisfies Record<string, Record<string, string>>

export type Language = keyof typeof LANGUAGES
export type TextKey = keyof (typeof LANGUAGES)['en']

/** The codes, in the order of LANGUAGES. */
export const CODES = Object.keys(LANGUAGES) as Language[]

/** Whether `code` is a language of LANGUAGES. */
export function isLanguage(code: unknown): code is Language {
  return typeof code === 'string' && Object.hasOwn(LANGUAGES, code)
}

/** A fixed text of the engine in the language `code`. */
export function text(code: Language, key: TextKey): string {
  return LANGUAGES[code][key]
}

/** A fixed text in a fragment or in a variable of a block: `{{text:swipe}}`. */
export const PLACEHOLDER = /\{\{text:(\w+)\}\}/g

/** `source` with every `{{text:<key>}}` replaced by that text in the language `code`; an unknown
 * key stops, naming it. */
export function localized(source: string, code: Language): string {
  if (!source.includes('{{text:')) return source
  const table: Record<string, string> = LANGUAGES[code]
  return source.replace(PLACEHOLDER, (_, key: string) => {
    if (!Object.hasOwn(table, key)) throw new Error(`{{text:${key}}}: not a text of reelforge/language.py`)
    return table[key]!
  })
}
