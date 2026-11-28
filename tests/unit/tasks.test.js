import { describe, expect, it } from 'vitest'
import { overdueTasks, todaysTasks, upcomingDeadlines } from '../../src/lib/tasks.js'

const TODAY = '2026-11-30' // Monday
const recurring = (over = {}) => ({ id: 'r', title: 'Inbox zero', status: 'active', due: '2026-11-23', recurrence: { freq: 'weekdays', interval: 1 }, doneDates: [], ...over })

describe('repeating tasks in task lists', () => {
  it('are never overdue — their first due date is only an anchor', () => {
    expect(overdueTasks([recurring(), { id: 'n', status: 'active', due: '2026-11-28' }], TODAY).map((t) => t.id)).toEqual(['n'])
  })

  it('appear in today only on days they occur and are not done', () => {
    expect(todaysTasks([recurring()], TODAY)).toHaveLength(1)
    expect(todaysTasks([recurring({ doneDates: [TODAY] })], TODAY)).toHaveLength(0)
    expect(todaysTasks([recurring()], '2026-11-29')).toHaveLength(0) // Sunday
  })

  it('are left out of upcoming deadlines', () => {
    expect(upcomingDeadlines([recurring({ due: '2026-12-02' })], 14, TODAY)).toHaveLength(0)
  })
})
