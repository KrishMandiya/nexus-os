import { useLiveQuery } from 'dexie-react-hooks'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Coffee,
  GripVertical,
  Lock,
  LockOpen,
  Play,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
  Undo2,
  Pencil,
  Clock3,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { addBlock, db, deleteBlock, detachOccurrence, updateBlock } from '../lib/db.js'
import { addDaysKey, dueLabel, formatLongDate, parseKey, todayKey } from '../lib/date.js'
import {
  blocksForDate,
  candidateTasks,
  completeBlock,
  conflictsWith,
  dayBounds,
  daySummary,
  estimateOf,
  findConflicts,
  formatMin,
  isBlockDone,
  planRange,
  remainingMinutes,
  snap,
  uncompleteBlock,
  viewBounds,
} from '../lib/planner.js'
import { PRIORITY_META } from '../lib/tasks.js'
import { cn, formatMinutes } from '../lib/utils.js'
import { useSettings } from '../store/SettingsContext.jsx'
import { useToast } from '../store/ToastContext.jsx'
import { setFocusTask } from '../lib/focus.js'
import { Badge, EmptyState } from '../components/ui/Display.jsx'
import { Button } from '../components/ui/Button.jsx'
import { Input, SegmentedControl } from '../components/ui/Field.jsx'
import { Panel } from '../components/ui/Panel.jsx'
import { ConfirmDialog, Modal } from '../components/ui/Modal.jsx'
import BlockForm from '../components/planner/BlockForm.jsx'
import AutoPlanModal from '../components/planner/AutoPlanModal.jsx'
import { useTaskDrawer } from '../components/tasks/TaskDrawer.jsx'
import { navigate } from '../lib/router.js'

const HOUR_PX = 52
const MIN_BLOCK_PX = 26
const COMPACT_BLOCK_PX = 40
const MIN_DURATION = 5
// A block shorter than this many minutes still renders MIN_BLOCK_PX tall, so
// lane assignment must use the *visual* extent or short neighbours collide.
const MIN_VISUAL_MIN = Math.ceil((MIN_BLOCK_PX / HOUR_PX) * 60)
const PRIORITY_BAR = { urgent: 'bg-danger', high: 'bg-warn', medium: 'bg-info', low: 'bg-line/40' }

/** Assigns side-by-side lanes to visually overlapping blocks so labels never collide. */
function layoutLanes(effective) {
  const sorted = [...effective].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin)
  let cluster = []
  let clusterEnd = -1
  const out = []
  const flush = () => {
    const lanes = cluster.reduce((m, b) => Math.max(m, b.lane + 1), 0)
    for (const b of cluster) out.push({ ...b, lanes })
    cluster = []
    clusterEnd = -1
  }
  for (const b of sorted) {
    const visualEnd = b.startMin + Math.max(b.endMin - b.startMin, MIN_VISUAL_MIN)
    if (cluster.length && b.startMin >= clusterEnd) flush()
    let lane = 0
    while (cluster.some((x) => x.lane === lane && x.visualEnd > b.startMin)) lane += 1
    cluster.push({ ...b, lane, visualEnd })
    clusterEnd = Math.max(clusterEnd, visualEnd)
  }
  if (cluster.length) flush()
  return out
}

export default function Planner({ param, onNavigate }) {
  const { settings, setSetting } = useSettings()
  const toast = useToast()
  const drawer = useTaskDrawer()
  const today = todayKey()
  const [date, setDate] = useState(today)
  const [now, setNow] = useState(() => Date.now())

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null) // effective block being edited
  const [defaults, setDefaults] = useState(null) // prefill for a new block
  const [planOpen, setPlanOpen] = useState(false)
  const [plan, setPlan] = useState(null)
  const [planDays, setPlanDays] = useState(7)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [seriesDelete, setSeriesDelete] = useState(null)

  const [preview, setPreview] = useState(null) // {id, startMin, endMin} while dragging/resizing
  const [previewInvalid, setPreviewInvalid] = useState(false)
  const [dragging, setDragging] = useState(false)
  const scrollRef = useRef(null)
  const gridRef = useRef(null)
  const dragRef = useRef(null) // pointer drag session
  const previewRef = useRef(null)
  const suppressClickRef = useRef(false)
  const dragMetaRef = useRef(null) // native dnd session (unscheduled list)

  const blocks = useLiveQuery(() => db.timeBlocks.toArray(), [])
  const tasks = useLiveQuery(() => db.tasks.toArray(), [])

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(t)
  }, [])

  const bounds = useMemo(() => viewBounds(settings), [settings])
  const hour12 = settings.hour12 !== false
  const fmt = (m) => formatMin(m, hour12)
  const fmtEnd = (m) => (m >= 1440 ? (hour12 ? 'midnight' : '24:00') : formatMin(m, hour12))
  const taskMap = useMemo(() => new Map((tasks || []).map((t) => [t.id, t])), [tasks])
  const effective = useMemo(() => (blocks ? blocksForDate(blocks, date) : null), [blocks, date])
  const laidOut = useMemo(() => (effective ? layoutLanes(effective) : null), [effective])
  const conflictIds = useMemo(
    () => new Set(effective ? findConflicts(effective).flatMap((c) => [c.a.id, c.b.id]) : []),
    [effective],
  )
  const summary = useMemo(
    () => (effective && tasks ? daySummary(blocks, tasks, date, bounds) : null),
    [blocks, tasks, date, bounds, effective],
  )
  const unscheduled = useMemo(
    () =>
      tasks && blocks
        ? candidateTasks(tasks, blocks, date).sort(
            (a, b) =>
              (PRIORITY_META[b.priority]?.rank ?? 0) - (PRIORITY_META[a.priority]?.rank ?? 0) ||
              (a.due || '9999').localeCompare(b.due || '9999'),
          )
        : null,
    [tasks, blocks, date],
  )

  const effectiveRef = useRef(effective)
  const boundsRef = useRef(bounds)
  useEffect(() => {
    effectiveRef.current = effective
    boundsRef.current = bounds
    previewRef.current = preview
  }, [effective, bounds, preview])

  const isDone = (b) => isBlockDone(b, b.taskId ? taskMap.get(b.taskId) : null, date)

  const blockTitle = (b) => (b.kind === 'task' ? taskMap.get(b.taskId)?.title || 'Deleted task' : b.title || (b.kind === 'break' ? 'Break' : 'Block'))

  /* ---------------- timeline geometry ---------------- */

  const totalPx = ((bounds.end - bounds.start) / 60) * HOUR_PX
  const minFromEvent = (clientY) => {
    const rect = gridRef.current?.getBoundingClientRect()
    if (!rect) return null
    return bounds.start + ((clientY - rect.top) / HOUR_PX) * 60
  }
  const nowMin = useMemo(() => {
    const d = new Date(now)
    return date === today ? d.getHours() * 60 + d.getMinutes() : null
  }, [date, today, now])

  // Position the current time in view when today's planner opens or the window changes.
  const ready = Boolean(laidOut)
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !ready) return
    const d = new Date()
    const target = date === today ? d.getHours() * 60 + d.getMinutes() : bounds.start + 90
    el.scrollTop = Math.max(0, ((target - bounds.start) / 60) * HOUR_PX - el.clientHeight / 2)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, bounds.start, bounds.end, ready])

  /* ---------------- pointer drag & resize ---------------- */

  // On touch screens a block only starts moving after a short press-and-hold,
  // so a swipe that begins on a block scrolls the timeline instead of moving it.
  const TOUCH_HOLD_MS = 350
  const TOUCH_SLOP_PX = 8

  const endPointerSession = () => {
    const session = dragRef.current
    if (session?.holdTimer) clearTimeout(session.holdTimer)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerCancel)
    window.removeEventListener('touchmove', blockTouchScroll)
    document.body.style.cursor = ''
    document.body.classList.remove('nexus-dragging')
  }

  const commitPointer = async (session, p) => {
    try {
      await commitPointerUnsafe(session, p)
    } catch (err) {
      toast.error('Could not update the block', { description: err.message })
    }
  }

  const commitPointerUnsafe = async (session, p) => {
    const list = effectiveRef.current || []
    const b = list.find((x) => x.id === session.id)
    if (!b) return
    if (session.mode === 'move') {
      const clashes = conflictsWith({ id: b.id, startMin: p.startMin, endMin: p.endMin }, list)
      if (clashes.length) {
        toast.error('Drop cancelled — schedule conflict', {
          description: `${fmt(p.startMin)}–${fmt(p.endMin)} overlaps "${blockTitle(clashes[0])}".`,
        })
        return
      }
      if (b.repeat) {
        await detachOccurrence(b.id, date, { startMin: p.startMin, endMin: p.endMin })
        toast.success('Occurrence moved', { description: 'The rest of the series is unchanged.' })
      } else {
        await updateBlock(b.id, { startMin: p.startMin, endMin: p.endMin })
      }
      return
    }
    // resize (top or bottom edge)
    if (p.startMin === b.startMin && p.endMin === b.endMin) return
    const clashes = conflictsWith({ id: b.id, startMin: p.startMin, endMin: p.endMin }, list)
    if (clashes.length) {
      toast.error('Resize cancelled — conflict', { description: `Would overlap "${blockTitle(clashes[0])}".` })
      return
    }
    if (b.repeat) {
      await detachOccurrence(b.id, date, { startMin: p.startMin, endMin: p.endMin })
      toast.success('Occurrence resized', { description: 'The rest of the series is unchanged.' })
    } else {
      await updateBlock(b.id, { startMin: p.startMin, endMin: p.endMin })
    }
  }

  function onPointerMove(e) {
    const session = dragRef.current
    if (!session) return
    const bd = boundsRef.current
    const list = effectiveRef.current || []
    const b = list.find((x) => x.id === session.id)
    if (!b) return
    if (session.locked) {
      // Locked blocks never move. Remember the attempt so the release isn't read as a
      // click on the empty timeline; a plain tap still opens the block.
      if (!session.moved && Math.abs(e.clientY - session.startY) > 3) {
        session.moved = true
        if (!session.touch) toast.info('This block is locked', { description: 'Unlock it to move or resize it.' })
      }
      return
    }
    if (session.touch && !session.armed) {
      // Finger moved before the hold finished: this is a scroll, not a drag.
      if (Math.abs(e.clientY - session.startY) > TOUCH_SLOP_PX) cancelPointer()
      return
    }
    if (!session.moved && Math.abs(e.clientY - session.startY) > 3) {
      session.moved = true
      setDragging(true)
      document.body.classList.add('nexus-dragging')
      document.body.style.cursor = session.mode === 'move' ? 'grabbing' : 'ns-resize'
    }
    if (!session.moved) return
    const raw = minFromEvent(e.clientY)
    if (raw === null) return
    const dur = session.orig.endMin - session.orig.startMin
    let next = null
    if (session.mode === 'move') {
      const startMin = Math.max(bd.start, Math.min(snap(raw - session.grabMin), bd.end - dur))
      next = { id: b.id, startMin, endMin: startMin + dur }
    } else if (session.mode === 'top') {
      const startMin = Math.max(bd.start, Math.min(snap(raw), session.orig.endMin - MIN_DURATION))
      next = { id: b.id, startMin, endMin: session.orig.endMin }
    } else {
      const endMin = Math.min(bd.end, Math.max(snap(raw), session.orig.startMin + MIN_DURATION))
      next = { id: b.id, startMin: session.orig.startMin, endMin }
    }
    previewRef.current = next
    setPreview(next)
    setPreviewInvalid(conflictsWith(next, list).length > 0)
  }

  // Stops scrolling while a touch drag is in progress.
  function blockTouchScroll(e) {
    if (dragRef.current?.armed && e.cancelable) e.preventDefault()
  }

  function cancelPointer() {
    endPointerSession()
    dragRef.current = null
    previewRef.current = null
    setPreview(null)
    setPreviewInvalid(false)
    setDragging(false)
  }

  // The browser took over the gesture (for example to scroll).
  function onPointerCancel() {
    cancelPointer()
  }

  function onPointerUp() {
    const session = dragRef.current
    endPointerSession()
    dragRef.current = null
    const p = previewRef.current
    setPreview(null)
    setPreviewInvalid(false)
    setDragging(false)
    if (!session) return
    if (session.moved) {
      suppressClickRef.current = true
      setTimeout(() => {
        suppressClickRef.current = false
      }, 0)
      if (p) commitPointer(session, p)
      return
    }
    // No movement: treat as a click on the block.
    const b = (effectiveRef.current || []).find((x) => x.id === session.id)
    if (!b) return
    if (b.kind === 'task' && b.taskId) drawer.open(b.taskId)
    else {
      setEditing(b)
      setDefaults(null)
      setFormOpen(true)
    }
  }

  const startPointer = (e, b, mode) => {
    if (e.button !== 0) return
    if (dragRef.current) cancelPointer()
    const touch = e.pointerType === 'touch'
    // Leave touches alone so the browser can still scroll the timeline.
    if (!touch) e.preventDefault()
    e.stopPropagation()
    const raw = minFromEvent(e.clientY)
    const session = {
      id: b.id,
      mode,
      startY: e.clientY,
      grabMin: mode === 'move' && raw !== null ? raw - b.startMin : (b.endMin - b.startMin) / 2,
      orig: { startMin: b.startMin, endMin: b.endMin },
      moved: false,
      locked: !!b.locked,
      touch,
      armed: !touch,
      holdTimer: null,
    }
    if (touch && !session.locked) {
      session.holdTimer = setTimeout(() => {
        if (dragRef.current !== session) return
        session.armed = true
        navigator.vibrate?.(15)
      }, TOUCH_HOLD_MS)
      window.addEventListener('touchmove', blockTouchScroll, { passive: false })
    }
    dragRef.current = session
    previewRef.current = null
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
  }

  const toggleLock = async (b) => {
    try {
      await updateBlock(b.id, { locked: !b.locked })
      if (b.locked) toast.info('Block unlocked', { description: 'You can move and resize it again.' })
      else toast.success(b.repeat ? 'Repeating block locked' : 'Block locked', { description: b.repeat ? 'Every repeat stays put until you unlock it.' : 'It stays put until you unlock it.' })
    } catch (err) {
      toast.error('Could not update the block', { description: err.message })
    }
  }

  /* ---------------- native dnd from the unscheduled list ---------------- */

  // Minutes still to schedule for a task (its estimate minus blocks already planned).
  const minutesLeft = (t) => remainingMinutes(t, blocks, date) || estimateOf(t)

  const onGridDragOver = (e) => {
    const meta = dragMetaRef.current
    if (!meta) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const raw = minFromEvent(e.clientY)
    if (raw === null) return
    const target = snap(raw - (meta.grabMin ?? 0))
    if (meta.type === 'block') {
      const b = effective.find((x) => x.id === meta.id)
      if (b) setPreview({ id: b.id, startMin: target, endMin: target + (b.endMin - b.startMin) })
    } else if (meta.type === 'task') {
      const t = taskMap.get(meta.taskId)
      const dur = t ? minutesLeft(t) : 30
      const bd = bounds
      const startMin = Math.max(bd.start, Math.min(target, bd.end - dur))
      setPreview({ id: `task-${meta.taskId}`, startMin, endMin: startMin + dur })
    }
    setPreviewInvalid(false)
  }

  const onGridDrop = async (e) => {
    e.preventDefault()
    const meta = dragMetaRef.current
    dragMetaRef.current = null
    setPreview(null)
    setPreviewInvalid(false)
    if (!meta || meta.type !== 'task') return
    const raw = minFromEvent(e.clientY)
    if (raw === null) return
    const t = taskMap.get(meta.taskId)
    if (!t) return
    const duration = minutesLeft(t)
    const target = snap(raw - (meta.grabMin ?? 0))
    const startMin = Math.max(bounds.start, Math.min(target, bounds.end - duration))
    const placed = { id: null, startMin, endMin: startMin + duration }
    const clashes = conflictsWith(placed, effective)
    if (clashes.length) {
      toast.error('Cannot schedule here — conflict', {
        description: `"${t.title}" at ${fmt(startMin)} would overlap "${blockTitle(clashes[0])}".`,
      })
      return
    }
    try {
      await addBlock({ date, startMin, endMin: startMin + duration, kind: 'task', taskId: t.id })
    } catch (err) {
      toast.error('Could not schedule the task', { description: err.message })
      return
    }
    toast.success('Task scheduled', {
      description: `${t.title} · ${fmt(startMin)}–${fmt(startMin + duration)}${t.estimateMinutes ? '' : ' (30m default — set an estimate for better plans)'}`,
    })
  }

  /* ---------------- actions ---------------- */

  const toggleDone = async (b) => {
    const task = b.taskId ? taskMap.get(b.taskId) : null
    try {
      if (isDone(b)) {
        await uncompleteBlock(b, task, date)
        return
      }
      await completeBlock(b, task, date)
      if (b.kind === 'task' && task) {
        toast.success(task.recurrence?.freq ? `Occurrence completed · ${date}` : 'Task completed', { description: task.title })
      }
    } catch (err) {
      toast.error('Could not update the block', { description: err.message })
    }
  }

  const computePlan = (days) => {
    const work = dayBounds(settings)
    const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes()
    // Only plan "from now" while working hours still remain today; otherwise
    // lay out the whole day so the plan stays useful in the evening.
    const fromMin = date === today && nowMinutes < work.end ? Math.max(work.start, snap(nowMinutes)) : work.start
    return planRange({ startKey: date, days, tasks, blocks, settings, fromMin })
  }

  const openAutoPlan = () => {
    setPlan(computePlan(planDays))
    setPlanOpen(true)
  }

  const unschedule = async (b) => {
    if (b.repeat) {
      const base = await db.timeBlocks.get(b.id)
      if (!base) return
      await updateBlock(b.id, { exceptDates: [...new Set([...(base.exceptDates || []), date])] })
      toast.info('Occurrence removed', { description: 'The rest of the series is unchanged.' })
    } else {
      await deleteBlock(b.id)
      toast.info('Block removed')
    }
  }

  const requestDelete = (b) => {
    if (b.repeat) setSeriesDelete(b)
    else setPendingDelete(b)
  }

  const confirmDelete = async () => {
    if (!pendingDelete) return
    await unschedule(pendingDelete)
    setPendingDelete(null)
  }

  const deleteSeriesChoice = async (mode) => {
    const b = seriesDelete
    setSeriesDelete(null)
    if (!b) return
    if (mode === 'occurrence') await unschedule(b)
    else {
      await deleteBlock(b.id)
      toast.info('Repeating block deleted', { description: 'The whole series was removed.' })
    }
  }

  const focusOn = (b) => {
    const task = b.taskId ? taskMap.get(b.taskId) : null
    if (task) setFocusTask({ id: task.id, title: task.title })
    onNavigate?.('focus')
  }

  // "Schedule" from the task drawer arrives as #/planner/schedule:<taskId>.
  // The request travels in the URL so it survives this section loading lazily.
  useEffect(() => {
    if (!param?.startsWith('schedule:')) return
    const taskId = param.slice('schedule:'.length)
    setEditing(null)
    setDefaults({ date, kind: 'task', taskId, startMin: Math.max(bounds.start, Math.min(snap((nowMin ?? 9 * 60) + 15, 15), bounds.end - 30)) })
    setFormOpen(true)
    navigate('planner', null, { replace: true })
    // Only react to a new request, not to clock or view changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [param])

  if (!blocks || !tasks || !effective || !laidOut || !summary || !unscheduled) {
    return (
      <div className="mx-auto max-w-6xl space-y-3 p-5">
        <div className="skeleton h-10 w-full rounded-xl" />
        <div className="skeleton h-64 w-full rounded-xl" />
      </div>
    )
  }

  const hours = []
  for (let m = bounds.start; m <= bounds.end; m += 60) hours.push(m)
  const view = settings.plannerView || 'full'

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col gap-4 p-4 sm:p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Previous day" onClick={() => setDate(addDaysKey(date, -1))}>
            <ChevronLeft size={15} />
          </Button>
          <Button variant={date === today ? 'subtleAccent' : 'secondary'} size="sm" onClick={() => setDate(today)}>
            Today
          </Button>
          <Button variant={date === addDaysKey(today, 1) ? 'subtleAccent' : 'secondary'} size="sm" onClick={() => setDate(addDaysKey(today, 1))}>
            Tomorrow
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next day" onClick={() => setDate(addDaysKey(date, 1))}>
            <ChevronRight size={15} />
          </Button>
        </div>
        <Input
          type="date"
          aria-label="Pick a date"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="h-8 w-auto text-2xs"
        />
        <div className="min-w-0">
          <p className="truncate text-[0.8125rem] font-semibold text-ink">{formatLongDate(parseKey(date))}</p>
          <p className="text-2xs text-faint">
            Showing {fmt(bounds.start)} – {fmtEnd(bounds.end)}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {summary.conflicts.length > 0 && (
            <Badge tone="danger" icon={AlertTriangle}>
              {summary.conflicts.length} conflict{summary.conflicts.length === 1 ? '' : 's'}
            </Badge>
          )}
          <Button variant="secondary" size="sm" onClick={() => { setEditing(null); setDefaults({ date, startMin: Math.max(bounds.start, Math.min(snap((nowMin ?? bounds.start) + 15, 15), bounds.end - 15)), kind: 'commitment' }); setFormOpen(true) }}>
            <Plus size={14} /> Block
          </Button>
          <Button variant="primary" size="sm" onClick={openAutoPlan}>
            <Sparkles size={14} /> Auto-plan
          </Button>
        </div>
      </div>

      {/* View selector */}
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          value={view}
          onChange={(v) => setSetting('plannerView', v)}
          options={[
            { value: 'full', label: 'Full day' },
            { value: 'work', label: 'Working hours' },
            { value: 'custom', label: 'Custom' },
          ]}
        />
        {view === 'custom' && (
          <div className="flex items-center gap-1.5">
            <Input type="time" aria-label="Custom view starts" value={settings.plannerCustomStart || '07:00'} onChange={(e) => e.target.value && setSetting('plannerCustomStart', e.target.value)} className="h-8 w-auto text-2xs" />
            <span className="text-2xs text-faint">to</span>
            <Input type="time" aria-label="Custom view ends" value={settings.plannerCustomEnd || '22:00'} onChange={(e) => e.target.value && setSetting('plannerCustomEnd', e.target.value)} className="h-8 w-auto text-2xs" />
          </div>
        )}
        <Button
          variant="ghost"
          size="xs"
          title="Toggle 12/24 hour clock"
          aria-label="Toggle 12/24 hour clock"
          onClick={() => setSetting('hour12', !hour12)}
        >
          <Clock3 size={12} /> {hour12 ? '12h' : '24h'}
        </Button>
        <span className="text-2xs text-faint">Changing the visible window never edits or deletes scheduled blocks.</span>
      </div>

      {summary.conflicts.length > 0 && (
        <div className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-2xs leading-relaxed text-danger">
          {summary.conflicts.map((c, i) => (
            <p key={i}>
              <AlertTriangle size={11} className="mr-1 inline" />
              "{blockTitle(c.a)}" ({fmt(c.a.startMin)}–{fmt(c.a.endMin)}) overlaps "{blockTitle(c.b)}" ({fmt(c.b.startMin)}–{fmt(c.b.endMin)})
            </p>
          ))}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
        {/* Timeline */}
        <div ref={scrollRef} className="panel min-h-[24rem] min-w-0 flex-1 overflow-y-auto overscroll-contain">
          <div
            ref={gridRef}
            className="relative select-none"
            style={{ height: totalPx, marginLeft: 64, marginRight: 12, marginTop: 8, marginBottom: 8 }}
            onDragOver={onGridDragOver}
            onDragLeave={() => { if (dragMetaRef.current) { setPreview(null); setPreviewInvalid(false) } }}
            onDrop={onGridDrop}
            onClick={(e) => {
              if (suppressClickRef.current) return
              if (e.target !== e.currentTarget) return
              const raw = minFromEvent(e.clientY)
              if (raw === null) return
              const startMin = Math.max(bounds.start, Math.min(snap(raw, 15), bounds.end - 15))
              setEditing(null)
              setDefaults({ date, startMin, kind: 'commitment' })
              setFormOpen(true)
            }}
          >
            {/* hour lines */}
            {hours.map((m) => (
              <div key={m} className="pointer-events-none absolute left-0 right-0" style={{ top: ((m - bounds.start) / 60) * HOUR_PX }}>
                <span className="absolute -left-16 -top-2 w-14 text-right font-mono text-[0.625rem] tabular-nums text-faint">
                  {fmt(m)}
                </span>
                <div className="h-px w-full bg-line/10" />
                {m + 30 <= bounds.end && <div className="mt-[25px] h-px w-full bg-line/[0.05]" />}
              </div>
            ))}

            {/* current time */}
            {nowMin !== null && nowMin >= bounds.start && nowMin <= bounds.end && (
              <div className="pointer-events-none absolute left-0 right-0 z-20" style={{ top: ((nowMin - bounds.start) / 60) * HOUR_PX }}>
                <div className="relative h-px w-full bg-danger/60">
                  <span className="absolute -left-1 -top-[3px] h-[7px] w-[7px] rounded-full bg-danger" />
                  <span className="absolute -left-16 -top-2 w-14 rounded bg-danger/90 px-1 text-right font-mono text-[0.5625rem] font-semibold tabular-nums text-white">
                    {fmt(nowMin)}
                  </span>
                </div>
              </div>
            )}

            {/* drag / drop preview */}
            {preview && (
              <div
                className={cn(
                  'pointer-events-none absolute z-30 rounded-lg border border-dashed',
                  previewInvalid ? 'border-danger/70 bg-danger/15' : 'border-accent/60 bg-accent/10',
                )}
                style={{
                  left: 2,
                  right: 2,
                  top: ((Math.max(preview.startMin, bounds.start) - bounds.start) / 60) * HOUR_PX,
                  height: Math.max(8, ((preview.endMin - preview.startMin) / 60) * HOUR_PX),
                }}
              >
                <span className={cn('absolute left-1.5 top-0.5 font-mono text-[0.5625rem] font-semibold tabular-nums', previewInvalid ? 'text-danger' : 'text-accent')}>
                  {fmt(preview.startMin)}–{fmt(preview.endMin)}
                  {previewInvalid ? ' · conflict' : ''}
                </span>
              </div>
            )}

            {/* blocks */}
            <AnimatePresence initial={false}>
              {laidOut.map((b) => {
                const pv = preview && String(preview.id) === String(b.id) ? preview : null
                const startMin = pv ? pv.startMin : b.startMin
                const endMin = pv ? pv.endMin : b.endMin
                const task = b.taskId ? taskMap.get(b.taskId) : null
                const done = isDone(b)
                const conflicted = conflictIds.has(b.id)
                const widthPct = 100 / b.lanes
                const height = Math.max(MIN_BLOCK_PX, ((endMin - startMin) / 60) * HOUR_PX - 3)
                const compact = height < COMPACT_BLOCK_PX
                return (
                  <motion.div
                    key={`${b.id}-${date}`}
                    layout={!dragging && !preview}
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.16 }}
                    onPointerDown={(e) => startPointer(e, b, 'move')}
                    className={cn(
                      'group absolute z-10 touch-pan-y overflow-hidden rounded-xl border px-2.5 text-left shadow-card transition-colors',
                      b.locked ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing',
                      compact ? 'py-0.5' : 'py-1.5',
                      b.kind === 'task' && 'border-accent/25 bg-accent-soft',
                      b.kind === 'commitment' && 'border-info/25 bg-info/10',
                      b.kind === 'break' && 'border-ok/25 bg-ok/10',
                      done && 'opacity-55',
                      conflicted && 'border-danger/70 ring-1 ring-danger/40',
                      dragging && pv && 'ring-2 ring-accent/50',
                    )}
                    style={{
                      top: ((Math.max(startMin, bounds.start) - bounds.start) / 60) * HOUR_PX,
                      height,
                      left: `calc(${b.lane * widthPct}% + 2px)`,
                      width: `calc(${widthPct}% - 6px)`,
                    }}
                    title={`${blockTitle(b)} · ${fmt(startMin)}–${fmt(endMin)}${b.locked ? ' · locked' : ''}`}
                  >
                    <span className={cn('absolute inset-y-1 left-0 w-[3px] rounded-full', b.kind === 'task' ? PRIORITY_BAR[task?.priority || 'medium'] : b.kind === 'break' ? 'bg-ok' : 'bg-info')} />
                    <div className={cn('flex items-start gap-1.5 pl-1.5', compact && 'items-center')}>
                      {!compact && !b.locked && <GripVertical size={11} className="mt-0.5 shrink-0 text-faint opacity-0 transition-opacity group-hover:opacity-100" />}
                      <div className="min-w-0 flex-1">
                        {compact ? (
                          <p className={cn('truncate text-2xs font-semibold leading-[1.35rem]', b.kind === 'task' ? 'text-ink' : b.kind === 'break' ? 'text-ok' : 'text-info', done && 'line-through')}>
                            {b.locked && <Lock size={9} className="mr-1 inline text-faint" aria-label="Locked" />}
                            {b.kind === 'break' && <Coffee size={10} className="mr-1 inline" />}
                            {blockTitle(b)}
                            {b.lanes === 1 && (
                              <span className="ml-1.5 font-mono text-[0.5625rem] font-normal tabular-nums text-muted">
                                {fmt(startMin)}–{fmt(endMin)}
                              </span>
                            )}
                          </p>
                        ) : (
                          <>
                            <p className={cn('truncate text-2xs font-semibold leading-tight', b.kind === 'task' ? 'text-ink' : b.kind === 'break' ? 'text-ok' : 'text-info', done && 'line-through')}>
                              {b.locked && <Lock size={9} className="mr-1 inline text-faint" aria-label="Locked" />}
                              {b.kind === 'break' && <Coffee size={10} className="mr-1 inline" />}
                              {blockTitle(b)}
                            </p>
                            <p className="truncate font-mono text-[0.625rem] tabular-nums text-muted">
                              {fmt(startMin)}–{fmt(endMin)}
                              {b.repeat && <Repeat size={9} className="ml-1 inline text-faint" />}
                              {task?.due && task.status === 'active' && !task.recurrence?.freq && <span className="ml-1.5 text-faint">{dueLabel(task.due, today)}</span>}
                            </p>
                          </>
                        )}
                      </div>
                      <div className="absolute right-1 top-1 flex shrink-0 items-center gap-0.5 rounded-md bg-surface/70 backdrop-blur-sm transition-opacity focus-within:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100" onPointerDown={(e) => e.stopPropagation()}>
                        {b.kind === 'task' && task && (
                          <button type="button" title="Focus on this task" aria-label="Focus on this task" onClick={(e) => { e.stopPropagation(); focusOn(b) }} className="rounded p-0.5 text-faint hover:bg-line/10 hover:text-accent">
                            <Play size={11} />
                          </button>
                        )}
                        <button type="button" title={b.locked ? 'Unlock block' : 'Lock block in place'} aria-label={b.locked ? 'Unlock block' : 'Lock block in place'} aria-pressed={!!b.locked} onClick={(e) => { e.stopPropagation(); toggleLock(b) }} className={cn('rounded p-0.5 hover:bg-line/10', b.locked ? 'text-accent' : 'text-faint hover:text-ink')}>
                          {b.locked ? <Lock size={11} /> : <LockOpen size={11} />}
                        </button>
                        <button type="button" title={done ? 'Mark not done' : 'Mark done'} aria-label={done ? 'Mark not done' : 'Mark done'} onClick={(e) => { e.stopPropagation(); toggleDone(b) }} className={cn('rounded p-0.5 hover:bg-line/10', done ? 'text-ok' : 'text-faint hover:text-ok')}>
                          {done ? <Undo2 size={11} /> : <Check size={11} />}
                        </button>
                        <button type="button" title="Edit block" aria-label="Edit block" onClick={(e) => { e.stopPropagation(); setEditing(b); setDefaults(null); setFormOpen(true) }} className="rounded p-0.5 text-faint hover:bg-line/10 hover:text-ink">
                          <Pencil size={11} />
                        </button>
                        <button type="button" title="Delete block" aria-label="Delete block" onClick={(e) => { e.stopPropagation(); requestDelete(b) }} className="rounded p-0.5 text-faint hover:bg-danger/12 hover:text-danger">
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                    {/* resize handles (hidden while locked) */}
                    {!b.locked && (
                      <>
                        <div
                          role="separator"
                          aria-label="Resize start time"
                          onPointerDown={(e) => startPointer(e, b, 'top')}
                          className="absolute inset-x-0 top-0 h-1.5 cursor-ns-resize opacity-0 transition-opacity group-hover:opacity-100"
                        >
                          <div className="mx-auto mt-0.5 h-0.5 w-6 rounded-full bg-line/40" />
                        </div>
                        <div
                          role="separator"
                          aria-label="Resize end time"
                          onPointerDown={(e) => startPointer(e, b, 'bottom')}
                          className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize opacity-0 transition-opacity group-hover:opacity-100"
                        >
                          <div className="mx-auto mt-0.5 h-0.5 w-6 rounded-full bg-line/40" />
                        </div>
                      </>
                    )}
                  </motion.div>
                )
              })}
            </AnimatePresence>
          </div>
        </div>

        {/* Right column */}
        <div className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto no-scrollbar lg:w-72">
          <Panel className="p-3.5">
            <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">Day load</p>
            <div className="mt-2.5 grid grid-cols-2 gap-2 text-center">
              <div className="rounded-xl bg-sunken/60 px-2 py-2">
                <p className="font-mono text-lg font-semibold tabular-nums text-accent">{formatMinutes(summary.scheduledMin)}</p>
                <p className="text-[0.625rem] text-faint">scheduled</p>
              </div>
              <div className="rounded-xl bg-sunken/60 px-2 py-2">
                <p className="font-mono text-lg font-semibold tabular-nums text-ink">{formatMinutes(summary.freeMin)}</p>
                <p className="text-[0.625rem] text-faint">free</p>
              </div>
            </div>
            <div className="mt-2 rounded-xl bg-sunken/60 px-3 py-2">
              <p className="text-2xs text-muted">
                <span className="font-mono font-semibold tabular-nums text-warn">{formatMinutes(summary.remainingMin)}</span> of unscheduled work remains
              </p>
              <p className="mt-0.5 text-[0.625rem] leading-relaxed text-faint">
                Recalculated live as tasks are completed, postponed or scheduled.
              </p>
            </div>
          </Panel>

          <Panel className="flex min-h-0 flex-1 flex-col p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">Unscheduled</p>
              <Badge tone="neutral">{unscheduled.length}</Badge>
            </div>
            {unscheduled.length === 0 ? (
              <EmptyState compact className="mt-2" icon={CalendarDays} title="All planned" description="Every candidate task for this date has a time block." />
            ) : (
              <ul className="mt-2 space-y-1.5 overflow-y-auto pr-0.5">
                {unscheduled.map((t) => (
                  <li key={t.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => drawer.open(t.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') drawer.open(t.id)
                      }}
                      draggable
                      onDragStart={(e) => {
                        dragMetaRef.current = { type: 'task', taskId: t.id, grabMin: 0 }
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('text/plain', String(t.id))
                      }}
                      onDragEnd={() => { dragMetaRef.current = null; setPreview(null); setPreviewInvalid(false) }}
                      className="group cursor-grab rounded-xl border hairline bg-sunken/40 px-2.5 py-2 transition-colors hover:border-accent/35 active:cursor-grabbing"
                    >
                      <div className="flex items-start gap-2">
                        <span className={cn('mt-1 h-1.5 w-1.5 shrink-0 rounded-full', PRIORITY_BAR[t.priority])} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-2xs font-medium text-ink">{t.title}</p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[0.625rem] text-faint">
                            <span>
                              {minutesLeft(t)}m{t.estimateMinutes ? '' : ' (default)'}
                              {minutesLeft(t) < estimateOf(t) && <> left of {estimateOf(t)}m</>}
                            </span>
                            {t.due && !t.recurrence?.freq && <Badge tone={t.due <= today ? 'danger' : 'neutral'}>{dueLabel(t.due, today)}</Badge>}
                            {t.recurrence?.freq && <Badge tone="accent" icon={Repeat}>{t.recurrence.freq}</Badge>}
                          </p>
                        </div>
                        <button
                          type="button"
                          title="Schedule with the planner form"
                          aria-label={`Schedule ${t.title}`}
                          onClick={(e) => { e.stopPropagation(); setEditing(null); setDefaults({ date, kind: 'task', taskId: t.id, startMin: Math.max(bounds.start, Math.min(snap((nowMin ?? bounds.start) + 15, 15), bounds.end - 15)) }); setFormOpen(true) }}
                          className="rounded-md p-1 text-faint transition-opacity hover:bg-accent-soft hover:text-accent focus:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2.5 border-t hairline pt-2 text-[0.625rem] leading-relaxed text-faint">
              Drag a task onto the timeline to schedule it, or click it for details. Conflicting drops are rejected, never forced.
            </p>
          </Panel>
        </div>
      </div>

      <BlockForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        block={editing}
        defaults={defaults}
        tasks={tasks}
        blocks={blocks}
        onDelete={(b) => { setFormOpen(false); requestDelete(b) }}
      />

      <AutoPlanModal
        open={planOpen}
        onClose={() => setPlanOpen(false)}
        plan={plan}
        onReplan={(days) => {
          setPlanDays(days)
          setPlan(computePlan(days))
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
        title="Remove this block?"
        message={
          pendingDelete?.kind === 'task'
            ? `"${blockTitle(pendingDelete)}" will be unscheduled from ${formatLongDate(parseKey(date))}. The task itself is kept.`
            : `"${blockTitle(pendingDelete || {})}" will be removed from ${formatLongDate(parseKey(date))}.`
        }
        confirmLabel="Remove"
      />

      <Modal
        open={Boolean(seriesDelete)}
        onClose={() => setSeriesDelete(null)}
        size="sm"
        title="Repeating block"
        subtitle={`"${blockTitle(seriesDelete || { kind: 'commitment', title: '' })}" repeats. What should be deleted?`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setSeriesDelete(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => deleteSeriesChoice('occurrence')}>
              This occurrence
            </Button>
            <Button variant="danger" onClick={() => deleteSeriesChoice('series')}>
              Entire series
            </Button>
          </>
        }
      >
        <p className="text-2xs leading-relaxed text-muted">
          Deleting the occurrence only skips {formatLongDate(parseKey(date))}. Deleting the series removes the block from
          every date.
        </p>
      </Modal>
    </div>
  )
}
