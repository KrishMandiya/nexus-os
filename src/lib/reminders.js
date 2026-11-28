import { useEffect } from 'react'
import { db } from './db.js'
import { todayKey } from './date.js'
import { isDueToday } from './habits.js'
import { useToast } from '../store/ToastContext.jsx'

/**
 * Habit reminders.
 *
 * Honest scope: these run inside the open app (tab or installed window).
 * There is no push server, so nothing is delivered while NEXUS OS is closed.
 * Every 30 s the hook checks habits whose reminder time has passed today and
 * that are still due; each reminder fires at most once per habit per day
 * (tracked in localStorage so reloads and multiple tabs do not repeat it).
 */

const firedKey = (day) => `nexus.reminders.${day}`

function readFired(day) {
  try {
    return new Set(JSON.parse(window.localStorage.getItem(firedKey(day))) || [])
  } catch {
    return new Set()
  }
}

function markFired(day, ids) {
  try {
    window.localStorage.setItem(firedKey(day), JSON.stringify([...ids]))
    // Drop older days' bookkeeping.
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const k = window.localStorage.key(i)
      if (k?.startsWith('nexus.reminders.') && k !== firedKey(day)) window.localStorage.removeItem(k)
    }
  } catch {
    /* storage unavailable: worst case a reminder repeats after reload */
  }
}

export function useHabitReminders(enabled, weekStartsMonday = true) {
  const toast = useToast()
  useEffect(() => {
    if (!enabled) return undefined
    let cancelled = false
    const check = async () => {
      if (!db) return
      const day = todayKey()
      const now = new Date()
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      try {
        const habits = (await db.habits.where('status').equals('active').toArray()).filter((h) => h.reminder?.enabled && h.reminder.time <= hhmm)
        if (!habits.length || cancelled) return
        const fired = readFired(day)
        const due = []
        for (const h of habits) {
          if (fired.has(h.id)) continue
          const logs = await db.habitLogs.where('habitId').equals(h.id).toArray()
          if (isDueToday(h, logs, day, weekStartsMonday)) due.push(h)
        }
        if (!due.length || cancelled) return
        for (const h of due) fired.add(h.id)
        markFired(day, fired)
        const names = due.map((h) => h.name).join(', ')
        toast.info(due.length === 1 ? `Reminder: ${names}` : `${due.length} habits still to do`, { description: due.length === 1 ? 'Not checked off yet today.' : names, timeout: 8000 })
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
          new Notification('NEXUS OS habit reminder', { body: names, tag: `nexus-habits-${day}` })
        }
      } catch (err) {
        console.warn('[nexus] habit reminder check failed:', err?.message)
      }
    }
    check()
    const id = setInterval(check, 30000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [enabled, toast, weekStartsMonday])
}
