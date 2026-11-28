import { addDaysKey, dateKey, todayKey } from './date.js'
import { db, makeTask } from './db.js'

const DAY = 86400000

/**
 * Optional demonstration dataset. Every record is tagged `demo: true` so it is
 * visibly separate from real user data and can be removed in one action.
 */
export async function loadDemoData() {
  const today = todayKey()
  const now = Date.now()

  await db.transaction(
    'rw',
    [db.tasks, db.focusSessions, db.habits, db.habitLogs, db.notes, db.journal, db.goals, db.xpEvents],
    async () => {
      const tasks = []

      const push = (daysAgo, partial) => {
        const t = makeTask({ ...partial, demo: true })
        t.createdAt = now - daysAgo * DAY
        tasks.push(t)
      }

      // Completed earlier this week
      ;[
        [6, 'Review monthly budget', 'Finance', 'medium', 35],
        [5, 'Morning run - 5km', 'Health', 'medium', 45],
        [4, 'Write project proposal draft', 'Work', 'high', 90],
        [3, 'Read 30 pages', 'Learning', 'low', 30],
        [2, 'Fix the leaking tap', 'Home', 'medium', 40],
        [1, 'Prepare slides for Thursday', 'Work', 'high', 75],
      ].forEach(([ago, title, category, priority, mins]) => {
        push(ago, {
          title,
          category,
          priority,
          estimateMinutes: mins,
          status: 'done',
          completedAt: now - ago * DAY + 3600000,
          due: addDaysKey(today, -ago),
        })
      })

      // Today
      push(0, { title: 'Deep work: NEXUS OS phase 1', category: 'Work', priority: 'urgent', estimateMinutes: 90, due: today, dueTime: '09:30', status: 'done', completedAt: now - 7200000 })
      push(0, { title: 'Reply to outstanding emails', category: 'Work', priority: 'high', estimateMinutes: 25, due: today, dueTime: '13:00' })
      push(0, { title: 'Plan the week ahead', category: 'Personal', priority: 'medium', estimateMinutes: 20, due: today, dueTime: '17:30' })
      push(0, { title: 'Stretch + mobility routine', category: 'Health', priority: 'low', estimateMinutes: 15, due: today, status: 'done', completedAt: now - 3600000 })

      // Upcoming
      push(0, { title: 'Dentist appointment', category: 'Health', priority: 'high', estimateMinutes: 60, due: addDaysKey(today, 1), dueTime: '10:30' })
      push(0, { title: 'Submit quarterly report', category: 'Work', priority: 'urgent', estimateMinutes: 120, due: addDaysKey(today, 3) })
      push(0, { title: 'Buy groceries', category: 'Home', priority: 'medium', estimateMinutes: 40, due: addDaysKey(today, 2) })
      push(0, { title: 'Renew passport', category: 'Admin', priority: 'high', estimateMinutes: 30, due: addDaysKey(today, 9) })

      // Overdue
      push(2, { title: 'Call the insurance company', category: 'Admin', priority: 'high', estimateMinutes: 20, due: addDaysKey(today, -1), postponeCount: 1 })

      const parent = makeTask({
        title: 'Redesign personal website',
        category: 'Work',
        priority: 'high',
        estimateMinutes: 240,
        due: addDaysKey(today, 6),
        demo: true,
        createdAt: now - 4 * DAY,
      })
      const parentId = await db.tasks.add(parent)
      const subtasks = ['Collect references', 'Draft the layout', 'Build the hero section', 'Write the copy']
      const subIds = []
      for (const [i, title] of subtasks.entries()) {
        const id = await db.tasks.add(
          makeTask({
            title,
            category: 'Work',
            priority: 'medium',
            estimateMinutes: 45,
            parentId,
            due: addDaysKey(today, 2 + i),
            status: i < 2 ? 'done' : 'active',
            completedAt: i < 2 ? now - (2 - i) * DAY : null,
            demo: true,
            createdAt: now - 4 * DAY,
          }),
        )
        subIds.push(id)
      }
      await db.tasks.update(parentId, { subtaskIds: subIds })
      await db.tasks.bulkAdd(tasks)

      // Focus sessions for the last 7 days
      const sessions = []
      for (let d = 6; d >= 0; d -= 1) {
        const dayStart = now - d * DAY
        const count = d === 0 ? 3 : 2 + (d % 3)
        for (let i = 0; i < count; i += 1) {
          const startedAt = dayStart - (10 - i * 2) * 3600000
          sessions.push({
            kind: 'pomodoro',
            startedAt,
            endedAt: startedAt + 25 * 60000,
            seconds: 25 * 60,
            taskId: null,
            demo: true,
          })
        }
      }
      await db.focusSessions.bulkAdd(sessions)

      // Habits
      const habitDefs = [
        { name: 'Morning run', category: 'Health', frequency: 'daily', icon: 'activity' },
        { name: 'Read 20 pages', category: 'Learning', frequency: 'daily', icon: 'book' },
        { name: 'No social media before noon', category: 'Discipline', frequency: 'daily', icon: 'shield', kind: 'negative' },
        { name: 'Weekly review', category: 'Work', frequency: 'weekly', days: [5], icon: 'calendar' },
      ]
      const logs = []
      for (const def of habitDefs) {
        const id = await db.habits.add({
          ...def,
          archived: false,
          demo: true,
          createdAt: now - 30 * DAY,
          targetPerWeek: def.frequency === 'daily' ? 7 : 1,
        })
        for (let d = 29; d >= 0; d -= 1) {
          const key = addDaysKey(today, -d)
          const date = new Date(`${key}T00:00:00`)
          if (def.frequency === 'weekly' && date.getDay() !== 5) continue
          // Deterministic pattern, no invented perfection
          if ((d + def.name.length) % 4 === 0) continue
          logs.push({ habitId: id, date: key, note: '', at: now - d * DAY, demo: true })
        }
      }
      await db.habitLogs.bulkAdd(logs)

      await db.notes.bulkAdd([
        {
          title: 'Second brain - how I want to use this',
          body: '# Intent\n\nCapture fast, review weekly.\n\n- Quick notes go in unsorted\n- Anything actionable becomes a task\n- Sunday: prune and link\n',
          category: 'System',
          tags: ['method'],
          pinned: true,
          demo: true,
          createdAt: now - 12 * DAY,
          updatedAt: now - 12 * DAY,
        },
        {
          title: 'Book: Deep Work',
          body: '**Key idea** — attention residue is real. Batch shallow work into one block.\n\n> "Clarity about what matters provides clarity about what does not."',
          category: 'Learning',
          tags: ['books', 'focus'],
          pinned: false,
          demo: true,
          createdAt: now - 8 * DAY,
          updatedAt: now - 8 * DAY,
        },
      ])

      await db.goals.add({
        title: 'Run a half marathon',
        description: 'Build up to 21km by spring.',
        horizon: 'yearly',
        priority: 'high',
        deadline: addDaysKey(today, 120),
        progress: 35,
        status: 'active',
        milestones: [
          { id: 'm1', title: 'Run 5km without stopping', done: true },
          { id: 'm2', title: 'Run 10km', done: true },
          { id: 'm3', title: 'Run 15km', done: false },
          { id: 'm4', title: 'Register for the race', done: false },
        ],
        demo: true,
        createdAt: now - 30 * DAY,
      })

      await db.journal.add({
        date: addDaysKey(today, -1),
        wentWell: 'Finished the proposal draft earlier than expected.',
        improve: 'Lost the afternoon to context switching.',
        accomplishment: 'Proposal draft done in one sitting.',
        lessons: 'Protect the first two hours after lunch.',
        tomorrow: 'Deep work block, then the website hero section.',
        mood: 'good',
        demo: true,
        createdAt: now - DAY,
      })

      await db.xpEvents.bulkAdd([
        { kind: 'task', amount: 10, at: now - 2 * DAY, demo: true },
        { kind: 'focus', amount: 15, at: now - 2 * DAY, demo: true },
        { kind: 'habit', amount: 5, at: now - DAY, demo: true },
      ])
    },
  )

  return { dateKey, tasks: 0 }
}
