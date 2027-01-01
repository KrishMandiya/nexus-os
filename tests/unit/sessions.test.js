import { describe, expect, it } from 'vitest'
import { dayLabel, groupSessionsByDay } from '../../src/lib/sessions.js'

const TODAY = '2026-11-29'
const at = (key, h) => new Date(`${key}T${String(h).padStart(2, '0')}:00:00`).getTime()
const s = (id, key, h, minutes, kind = 'focus') => ({ id, kind, startedAt: at(key, h) - minutes * 60000, endedAt: at(key, h), seconds: minutes * 60 })

describe('groupSessionsByDay', () => {
  it('groups by day, newest first, with focus totals that leave breaks out', () => {
    const days = groupSessionsByDay([s('a', '2026-11-27', 9, 50), s('b', TODAY, 9, 25), s('c', TODAY, 11, 5, 'break'), s('d', TODAY, 12, 25)], TODAY)
    expect(days.map((d) => d.label)).toEqual(['Today', dayLabel('2026-11-27', TODAY)])
    expect(days[0].sessions.map((x) => x.id)).toEqual(['d', 'c', 'b'])
    expect(days[0].focusSec).toBe(50 * 60)
    expect(days[0].focusCount).toBe(2)
  })

  it('labels today and yesterday by name', () => {
    expect(dayLabel(TODAY, TODAY)).toBe('Today')
    expect(dayLabel('2026-11-28', TODAY)).toBe('Yesterday')
  })

  it('leaves out a session whose endedAt is outside the Date range instead of throwing', () => {
    const bad = { id: 'fs_1', kind: 'focus', startedAt: 1, endedAt: 9e15, seconds: 60 }
    const days = groupSessionsByDay([bad, s('b', TODAY, 9, 25)], TODAY)
    expect(days.map((d) => d.key)).toEqual([TODAY])
    expect(days[0].sessions.map((x) => x.id)).toEqual(['b'])
    expect(dayLabel('NaN-NaN-NaN', TODAY)).toBe('')
  })
})
