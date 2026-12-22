/**
 * The seam with the engine. RecordReaderTestTest of ReelForge's tests/test_record.py, under the
 * same names, on readerSummary() (the `reader_test` block that `reelforge record` writes in
 * publication.json); the record itself, its moves and test_a_publication_recorded_before_keeps_its_data
 * stay with the engine. Then chosen(), what check and render learn from choice.json.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { py } from '../../src/project/index.ts'
import { chosen, readerSummary } from '../../src/reader/choice.ts'
import { ReaderTestError } from '../../src/reader/errors.ts'
import { revision } from '../../src/reader/reader-test.ts'
import { ReaderProject } from './project.ts'

let t: ReaderProject
beforeEach(() => {
  t = new ReaderProject()
})
afterEach(() => t.cleanup())

const CHOICE = 'out/post/variants/choice.json'
const summary = () => JSON.parse(py.dumps(readerSummary('post', t.path('out'))))

function choice(decision: Record<string, unknown> = {}): void {
  t.write(
    CHOICE,
    JSON.stringify({
      version: 2,
      variant: '05',
      read: { hook: 'x' },
      hidden: [],
      revision: '0123456789abcdef',
      decision: {
        at: '2026-12-18T10:00:00+00:00',
        by: 'spati',
        below_threshold: true,
        reason: 'The new cover',
        score: 8,
        scores: { dev: 8 },
        thresholds: { dev: 8 },
        readings: { dev: 1 },
        aggregates: { dev: 'mean' },
        finalists: [],
        simulated: 'Simulated readers.',
        ...decision,
      },
    }),
  )
}

describe('RecordReaderTestTest', () => {
  it('test_the_picked_variant_and_its_decision_are_recorded', () => {
    choice()
    expect(summary()).toEqual({
      variant: '05',
      revision: '0123456789abcdef',
      below_threshold: true,
      reason: 'The new cover',
      by: 'spati',
      score: 8,
      scores: { dev: 8 },
      thresholds: { dev: 8 },
      simulated: true,
    })
  })

  it('test_an_old_choice_file_records_the_variant_alone', () => {
    t.write(CHOICE, JSON.stringify({ variant: '04', read: { hook: 'x' }, hidden: [] }))
    const found = summary()
    expect(found.variant).toBe('04')
    expect(found.below_threshold).toBeNull()
    expect(found.revision.length).toBe(16)
  })

  it('test_a_decision_written_by_hand_with_finalist_false_is_below_the_threshold', () => {
    t.write(CHOICE, JSON.stringify({ variant: '05', read: { hook: 'x' }, hidden: [], decision: { by: 'author', finalist: false, reason: 'The new cover' } }))
    const found = summary()
    expect([found.below_threshold, found.reason, found.by]).toEqual([true, 'The new cover', 'author'])
  })

  it('test_a_broken_choice_file_stops_the_record_before_anything_moves', () => {
    for (const [text, message] of [
      ['{broken', 'is not JSON'],
      ['[1]', 'is not a JSON object'],
    ]) {
      t.write(CHOICE, text!)
      expect(() => readerSummary('post', t.path('out')), message).toThrow(ReaderTestError)
      expect(() => readerSummary('post', t.path('out'))).toThrow(message!)
    }
    t.write(CHOICE, JSON.stringify({ variant: '05', read: {}, hidden: [], decision: 'by hand' }))
    expect(summary().variant).toBe('05')
  })
})

describe('chosen', () => {
  it('is null without a choice, else the variant, its revision and what its readers saw', () => {
    expect(chosen('post', t.path('out'))).toBeNull()
    t.write(CHOICE, JSON.stringify({ variant: '04', read: { hook: 'x' }, hidden: ['image'] }))
    const found = chosen('post', t.path('out'))!
    expect(found.variant).toBe('04')
    expect(found.hidden).toEqual(['image'])
    expect(found.revision).toBe(revision(new Map([['hook', 'x']])))
    choice()
    expect(chosen('post', t.path('out'))!.revision).toBe('0123456789abcdef')
  })
})
