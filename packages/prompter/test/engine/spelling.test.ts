import { expect, test } from 'vitest'
import { lettersOf, spellNumber } from '../../src/engine/spelling.ts'

test.each([
  ['0', 'zero'],
  ['8', 'otto'],
  ['17', 'diciassette'],
  ['21', 'ventuno'],
  ['28', 'ventotto'],
  ['33', 'trentatré'],
  ['100', 'cento'],
  ['108', 'centotto'],
  ['180', 'centottanta'],
  ['342', 'trecentoquarantadue'],
  ['1000', 'mille'],
  ['1999', 'millenovecentonovantanove'],
  ['2026', 'duemilaventisei'],
  ['23000', 'ventitremila'],
  ['1000000', 'unmilione'],
  ['2500000', 'duemilionicinquecentomila'],
  ['3000000000', 'tremiliardi'],
  ['06', 'zerosei'],
])('the number %s is said %s', (digits, said) => {
  expect(spellNumber(digits)).toBe(said)
})

test('digits too many for a number are said one by one', () => {
  expect(spellNumber('1234567890123')).toBe('unoduetrequattrocinqueseisetteottonovezerounoduetre')
})

test.each([
  ['Casa,', 'casa'],
  ['l’Uomo', 'luomo'],
  ['perché?', 'perché'],
  ['Köln', 'koln'],
  ['GPT-4', 'gptquattro'],
  ['10.000', 'diecimila'],
  ['1.250.000', 'unmilioneduecentocinquantamila'],
  ['3,5', 'trevirgolacinque'],
  ['3.5', 'trepuntocinque'],
  ['50%', 'cinquantapercento'],
  ['20€.', 'ventieuro'],
  ['kg.', 'chili'],
  ['5km', 'cinquechilometri'],
  ['background', 'background'],
  ['—', ''],
  ['日本', ''],
])('the letters of %s are "%s"', (word, letters) => {
  expect(lettersOf(word)).toBe(letters)
})
