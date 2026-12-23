import { describe, expect, test } from 'vitest'
import { recording } from './support.ts'

const speech = 'Oggi ti racconto una storia di mare.'
/** Phrases that repeat nothing, for about a minute. */
function talk(r: ReturnType<typeof recording>, phrases: number) {
  // Eight words, more than two and a half seconds each.
  for (let i = 0; i < phrases; i++) {
    const letter = String.fromCharCode(97 + (r.spoken++ % 26)).repeat(6)
    r.say(['a', 'e', 'i', 'o', 'u', 'b', 'c', 'd'].map((end) => letter + end).join(' '))
  }
}

function repeated() {
  const r = recording()
  r.say(speech)
  r.say(speech)
  return r
}

describe('the reminder', () => {
  test('shows at the pause after a repetition', () => {
    const r = repeated()
    r.wait(2)
    expect(r.reminder).toBe(true)
  })

  test('is not there after an ordinary phrase', () => {
    const r = recording()
    r.say(speech)
    r.wait(10)
    expect(r.reminder).toBe(false)
  })

  test('goes away when the author speaks', () => {
    const r = repeated()
    r.wait(2)
    expect(r.speak()).toContainEqual({ type: 'reminder', shown: false })
  })

  test('is said once, not at every tick', () => {
    const r = repeated()
    r.wait(2)
    expect(r.take.tick(100)).toEqual([])
  })

  test('waits for a real pause', () => {
    const r = repeated()
    r.say('Poi arriva il temporale e tutti tornano a casa.')
    expect(r.reminder).toBe(false)
    r.wait(2)
    expect(r.reminder).toBe(true)
  })

  test('shows after about a minute of speech without a note', () => {
    const r = recording()
    talk(r, 12)
    r.wait(2)
    expect(r.reminder).toBe(false)
    talk(r, 14)
    r.wait(2)
    expect(r.reminder).toBe(true)
  })

  test('counts the speech, not the silence', () => {
    const r = recording()
    r.say(speech)
    r.wait(120)
    expect(r.reminder).toBe(false)
  })

  test('is not there right after a note', () => {
    const r = repeated()
    r.say('Questa è andata bene.')
    r.wait(5)
    expect(r.reminder).toBe(false)
  })

  test('is not shown again at the next pause to an author who went on', () => {
    const r = repeated()
    r.wait(2)
    r.say('Poi arriva il temporale e tutti tornano a casa.')
    r.wait(5)
    expect(r.reminder).toBe(false)
  })

  test('is over when the take is', () => {
    const r = repeated()
    r.say('Ok, finito.')
    r.wait(5)
    expect(r.reminder).toBe(false)
  })
})
