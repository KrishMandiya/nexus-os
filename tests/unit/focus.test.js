import { describe, expect, it } from 'vitest'
import { configureFocus, longBreakCycle } from '../../src/lib/focus.js'

describe('longBreakCycle', () => {
  it('keeps values the Settings UI can produce', () => {
    for (let n = 2; n <= 12; n += 1) expect(longBreakCycle(n)).toBe(n)
    expect(longBreakCycle('6')).toBe(6)
  })

  it('bounds values from a restored backup or another device to 2-12', () => {
    expect(longBreakCycle(1e8)).toBe(12)
    expect(longBreakCycle(Number.MAX_VALUE)).toBe(12)
    expect(longBreakCycle('100000000')).toBe(12)
    expect(longBreakCycle(1)).toBe(2)
    expect(longBreakCycle(-5)).toBe(2)
    expect(longBreakCycle(4.4)).toBe(4)
  })

  it('falls back to the default without converting non-primitive values', () => {
    let called = false
    const hostile = {
      valueOf() {
        called = true
        throw new Error('valueOf must not be called')
      },
      toString() {
        called = true
        throw new Error('toString must not be called')
      },
    }
    for (const v of [undefined, null, NaN, Infinity, -Infinity, 'abc', true, [], [8], {}, { valueOf: 0, toString: 0 }, hostile]) {
      expect(longBreakCycle(v)).toBe(4)
    }
    expect(called).toBe(false)
  })

  it('lets configureFocus accept a malformed setting without throwing', () => {
    expect(() => configureFocus({ longBreakEvery: { valueOf: 0, toString: 0 } })).not.toThrow()
    expect(() => configureFocus({ longBreakEvery: 1e8 })).not.toThrow()
    expect(() => configureFocus({ longBreakEvery: 4 })).not.toThrow()
  })
})
