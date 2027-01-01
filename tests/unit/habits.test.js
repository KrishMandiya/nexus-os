import { describe, expect, it } from 'vitest'
import {
  completionRate,
  currentStreak,
  dayStatus,
  habitsForToday,
  isScheduledDay,
  logsByDate,
  longestStreak,
  scheduleLabel,
  validateHabit,
  weekStartKey,
} from '../../src/lib/habits.js'

// 2026-11-23 is a Monday. 2026-11-28 is a Saturday.
const TODAY = '2026-11-28'
const log = (habitId, date, count = 1) => ({ id: `${habitId}_${date}`, habitId, date, count })
const habit = (over = {}) => ({ id: 'h', name: 'H', schedule: { type: 'daily' }, dailyTarget: 1, startDate: '2026-11-01', status: 'active', pausedRanges: [], ...over })

describe('scheduling', () => {
  it('weekStartKey honours Monday or Sunday starts', () => {
    expect(weekStartKey('2026-11-28', true)).toBe('2026-11-23')
    expect(weekStartKey('2026-11-28', false)).toBe('2026-11-22')
    expect(weekStartKey('2026-11-23', true)).toBe('2026-11-23')
  })

  it('respects selected weekdays, start date and pauses', () => {
    const h = habit({ schedule: { type: 'days', days: [1, 3, 5] }, pausedRanges: [{ from: '2026-11-18', to: '2026-11-20' }] })
    expect(isScheduledDay(h, '2026-11-23')).toBe(true) // Mon
    expect(isScheduledDay(h, '2026-11-24')).toBe(false) // Tue
    expect(isScheduledDay(h, '2026-11-18')).toBe(false) // Wed, paused
    expect(isScheduledDay(h, '2026-11-20')).toBe(true) // Fri, pause ended (exclusive)
    expect(isScheduledDay(h, '2026-10-30')).toBe(false) // before start
  })

  it('labels schedules', () => {
    expect(scheduleLabel(habit({ schedule: { type: 'days', days: [1, 2, 3, 4, 5] } }))).toBe('Weekdays')
    expect(scheduleLabel(habit({ schedule: { type: 'weekly', timesPerWeek: 3 } }))).toBe('3× per week')
  })
})

describe('daily streaks', () => {
  it('counts consecutive done days and lets today stay pending', () => {
    const h = habit()
    const logs = ['2026-11-25', '2026-11-26', '2026-11-27'].map((d) => log('h', d))
    expect(currentStreak(h, logs, TODAY)).toBe(3) // today not done yet: streak intact
    expect(currentStreak(h, [...logs, log('h', TODAY)], TODAY)).toBe(4)
  })

  it('breaks on a missed day', () => {
    const logs = ['2026-11-24', '2026-11-26', '2026-11-27'].map((d) => log('h', d))
    expect(currentStreak(habit(), logs, TODAY)).toBe(2)
    expect(longestStreak(habit(), logs, TODAY)).toBe(2)
  })

  it('needs the full daily target', () => {
    const h = habit({ dailyTarget: 3 })
    const logs = [log('h', '2026-11-26', 3), log('h', '2026-11-27', 2)]
    expect(currentStreak(h, logs, TODAY)).toBe(0)
    expect(dayStatus(h, logsByDate(logs), '2026-11-27', TODAY)).toBe('missed')
  })
})

describe('selected-weekday streaks', () => {
  it('skips rest days instead of breaking the streak', () => {
    const h = habit({ schedule: { type: 'days', days: [1, 3, 5] } }) // Mon Wed Fri
    const logs = ['2026-11-16', '2026-11-18', '2026-11-20', '2026-11-23', '2026-11-25', '2026-11-27'].map((d) => log('h', d))
    expect(currentStreak(h, logs, TODAY)).toBe(6)
    expect(dayStatus(h, logsByDate(logs), '2026-11-26', TODAY)).toBe('unscheduled')
  })

  it('a completion on a rest day neither counts nor breaks', () => {
    const h = habit({ schedule: { type: 'days', days: [1, 3, 5] } })
    const logs = ['2026-11-25', '2026-11-26', '2026-11-27'].map((d) => log('h', d))
    expect(currentStreak(h, logs, TODAY)).toBe(2)
  })
})

describe('paused habits', () => {
  it('paused days are skipped, not missed', () => {
    const h = habit({ pausedRanges: [{ from: '2026-11-24', to: '2026-11-27' }] })
    const logs = ['2026-11-22', '2026-11-23', '2026-11-27'].map((d) => log('h', d))
    expect(currentStreak(h, logs, TODAY)).toBe(3)
    expect(dayStatus(h, logsByDate(logs), '2026-11-25', TODAY)).toBe('paused')
    const rate = completionRate(h, logs, '2026-11-22', TODAY, TODAY)
    expect(rate.expected).toBe(3)
    expect(rate.done).toBe(3)
  })

  it('an open pause excludes everything from its start', () => {
    const h = habit({ status: 'paused', pausedRanges: [{ from: '2026-11-26', to: null }] })
    expect(isScheduledDay(h, TODAY)).toBe(false)
    expect(habitsForToday([h], [], TODAY)).toHaveLength(0)
  })
})

describe('weekly targets', () => {
  const h = habit({ schedule: { type: 'weekly', timesPerWeek: 3 } })

  it('counts streaks in weeks and keeps the current week pending', () => {
    const logs = [
      ...['2026-11-09', '2026-11-11', '2026-11-13'], // week of 9th: met
      ...['2026-11-16', '2026-11-17', '2026-11-21'], // week of 16th: met
      ...['2026-11-24'], // current week: 1 of 3 so far
    ].map((d) => log('h', d))
    expect(currentStreak(h, logs, TODAY)).toBe(2)
    expect(longestStreak(h, logs, TODAY)).toBe(2)
  })

  it('a week below target breaks the streak', () => {
    const logs = ['2026-11-16', '2026-11-17', '2026-11-23', '2026-11-24', '2026-11-25'].map((d) => log('h', d))
    expect(currentStreak(h, logs, TODAY)).toBe(1)
  })

  it('stays on the today list only until the weekly target is met', () => {
    const met = ['2026-11-23', '2026-11-24', '2026-11-25'].map((d) => log('h', d))
    expect(habitsForToday([h], met, TODAY)).toHaveLength(0)
    expect(habitsForToday([h], met.slice(0, 2), TODAY)).toHaveLength(1)
  })

  it('completion rate caps each week at its target', () => {
    const logs = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'].map((d) => log('h', d))
    const r = completionRate(h, logs, '2026-11-16', '2026-11-22', TODAY)
    expect(r).toEqual({ done: 3, expected: 3, rate: 1 })
  })
})

describe('completion rate', () => {
  it('ignores today until it is done and future days entirely', () => {
    const logs = ['2026-11-26', '2026-11-27'].map((d) => log('h', d))
    expect(completionRate(habit(), logs, '2026-11-25', '2026-12-05', TODAY)).toEqual({ done: 2, expected: 3, rate: 2 / 3 })
  })
})

describe('records that never passed validateHabit (backup file, other device)', () => {
  const nothing = { done: 0, expected: 0, rate: null }

  it('report nothing for dates that are not real dates', () => {
    const shapes = (startDate) => [
      { startDate },
      { startDate, schedule: { type: 'days', days: [] } },
      { startDate, schedule: { type: 'weekly', timesPerWeek: 2 } },
    ]
    for (const startDate of ['0001-01-01', '0999-12-31', '99-12-31', '100000-01-01', '2026-02-30', '2026-1-5']) {
      for (const over of shapes(startDate)) {
        const h = habit(over)
        expect(currentStreak(h, [], TODAY)).toBe(0)
        expect(longestStreak(h, [], TODAY)).toBe(0)
        expect(completionRate(h, [], h.startDate, TODAY, TODAY)).toEqual(nothing)
      }
    }
    for (const over of [{ archivedAt: '0001-01-01' }, { pausedRanges: [{ from: '0001-01-01', to: null }] }, { pausedRanges: [{ from: '2026-11-02', to: '99-01-01' }] }]) {
      const h = habit(over)
      expect(currentStreak(h, [log('h', '2026-11-27')], TODAY)).toBe(0)
      expect(completionRate(h, [], '2026-11-01', TODAY, TODAY)).toEqual(nothing)
    }
  })

  it('stay quick across many habits that are never scheduled', () => {
    const shapes = [
      { schedule: { type: 'days', days: [] } },
      { archivedAt: '1000-01-01' },
      { pausedRanges: [{ from: '1000-01-01', to: null }] },
      { schedule: { type: 'weekly', timesPerWeek: 1 }, archivedAt: '1000-01-01' },
    ]
    for (let i = 0; i < 2000; i += 1) {
      const h = habit({ id: `x${i}`, startDate: '1000-01-01', ...shapes[i % shapes.length] })
      expect(currentStreak(h, [], TODAY)).toBe(0)
      expect(longestStreak(h, [], TODAY)).toBe(0)
      expect(completionRate(h, [], h.startDate, TODAY, TODAY).expected).toBe(0)
    }
  })

  it('count a habit started centuries ago from its records, not day by day', () => {
    const h = habit({ startDate: '1000-01-01' })
    const logs = [log('h', '1000-01-01'), ...['2026-11-25', '2026-11-26', '2026-11-27'].map((d) => log('h', d))]
    expect(currentStreak(h, logs, TODAY)).toBe(3)
    expect(longestStreak(h, logs, TODAY)).toBe(3)
    const days = Math.round((Date.UTC(2026, 10, 28) - Date.UTC(1000, 0, 1)) / 86400000) + 1
    expect(completionRate(h, logs, h.startDate, TODAY, TODAY)).toEqual({ done: 4, expected: days - 1, rate: 4 / (days - 1) })
  })

  it('weekly targets still skip paused weeks and count every open week', () => {
    const w = habit({ startDate: '2026-11-02', schedule: { type: 'weekly', timesPerWeek: 3 }, pausedRanges: [{ from: '2026-11-09', to: '2026-11-16' }] })
    const logs = ['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-23', '2026-11-24'].map((d) => log('h', d))
    expect(currentStreak(w, logs, TODAY)).toBe(2)
    expect(longestStreak(w, logs, TODAY)).toBe(2)
    expect(completionRate(w, logs, '2026-11-02', TODAY, TODAY)).toEqual({ done: 8, expected: 8, rate: 1 })
    // 46 weeks from Jan 5 to Nov 16, two of them paused, 2 expected per open week.
    const long = habit({ startDate: '2026-01-05', schedule: { type: 'weekly', timesPerWeek: 2 }, pausedRanges: [{ from: '2026-03-02', to: '2026-03-16' }] })
    expect(completionRate(long, [log('h', '2026-06-03')], '2026-01-05', '2026-11-22', TODAY)).toEqual({ done: 1, expected: 88, rate: 1 / 88 })
  })
})

describe('validation', () => {
  it('rejects bad input', () => {
    expect(() => validateHabit(habit({ name: '  ' }))).toThrow(/name/)
    expect(() => validateHabit(habit({ schedule: { type: 'days', days: [] } }))).toThrow(/day/)
    expect(() => validateHabit(habit({ schedule: { type: 'weekly', timesPerWeek: 9 } }))).toThrow(/week/)
    expect(() => validateHabit(habit({ dailyTarget: 0 }))).toThrow(/target/)
    expect(() => validateHabit(habit())).not.toThrow()
  })
})
