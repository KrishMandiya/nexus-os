/**
 * Ambient sound engine — everything is synthesized locally with the Web Audio
 * API. No audio files, no network, works fully offline.
 */

const PREFS_KEY = 'nexus.ambient'

export const SOUNDS = [
  { id: 'rain', label: 'Rain', description: 'Soft rainfall' },
  { id: 'brown', label: 'Brown noise', description: 'Deep, warm static' },
  { id: 'white', label: 'White noise', description: 'Even static hiss' },
  { id: 'waves', label: 'Waves', description: 'Slow ocean swell' },
]

let ctx = null
let nodes = null // { source, gain, extras }
let listeners = new Set()

function loadPrefs() {
  try {
    return JSON.parse(window.localStorage.getItem(PREFS_KEY)) || {}
  } catch {
    return {}
  }
}

const saved = loadPrefs()

const ambientState = {
  sound: saved.sound ?? null, // sound id or null
  volume: typeof saved.volume === 'number' ? saved.volume : 0.4,
  playing: false,
}

let snapshot = { ...ambientState }

function persist() {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify({ sound: ambientState.sound, volume: ambientState.volume }))
  } catch {
    /* storage unavailable — preference applies for this session */
  }
}

function emit() {
  snapshot = { ...ambientState }
  for (const fn of listeners) fn()
}

export function subscribeAmbient(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function getAmbientSnapshot() {
  return snapshot
}

function ensureContext() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    ctx = new AC()
  }
  if (ctx.state === 'suspended') ctx.resume()
  return ctx
}

function noiseBuffer(context, seconds = 4, brown = false) {
  const buffer = context.createBuffer(1, context.sampleRate * seconds, context.sampleRate)
  const data = buffer.getChannelData(0)
  let last = 0
  for (let i = 0; i < data.length; i += 1) {
    const white = Math.random() * 2 - 1
    if (brown) {
      last = (last + 0.02 * white) / 1.02
      data[i] = last * 3.5
    } else {
      data[i] = white
    }
  }
  return buffer
}

function buildGraph(soundId) {
  const context = ensureContext()
  if (!context) return null
  const gain = context.createGain()
  gain.gain.value = 0
  gain.connect(context.destination)

  const source = context.createBufferSource()
  source.loop = true
  const extras = []

  if (soundId === 'rain') {
    source.buffer = noiseBuffer(context, 4, false)
    const lowpass = context.createBiquadFilter()
    lowpass.type = 'lowpass'
    lowpass.frequency.value = 1100
    const highpass = context.createBiquadFilter()
    highpass.type = 'highpass'
    highpass.frequency.value = 320
    source.connect(highpass).connect(lowpass).connect(gain)
    // gentle shimmer so the loop feels less mechanical
    const lfo = context.createOscillator()
    lfo.frequency.value = 0.11
    const lfoGain = context.createGain()
    lfoGain.gain.value = 180
    lfo.connect(lfoGain).connect(lowpass.frequency)
    lfo.start()
    extras.push(lfo, lowpass, highpass, lfoGain)
  } else if (soundId === 'brown') {
    source.buffer = noiseBuffer(context, 4, true)
    const lowpass = context.createBiquadFilter()
    lowpass.type = 'lowpass'
    lowpass.frequency.value = 900
    source.connect(lowpass).connect(gain)
    extras.push(lowpass)
  } else if (soundId === 'white') {
    source.buffer = noiseBuffer(context, 4, false)
    source.connect(gain)
  } else if (soundId === 'waves') {
    source.buffer = noiseBuffer(context, 6, true)
    const lowpass = context.createBiquadFilter()
    lowpass.type = 'lowpass'
    lowpass.frequency.value = 480
    const swell = context.createGain()
    swell.gain.value = 0.6
    const lfo = context.createOscillator()
    lfo.frequency.value = 0.09
    const lfoGain = context.createGain()
    lfoGain.gain.value = 0.45
    lfo.connect(lfoGain).connect(swell.gain)
    lfo.start()
    source.connect(lowpass).connect(swell).connect(gain)
    extras.push(lowpass, swell, lfo, lfoGain)
  } else {
    return null
  }

  source.start()
  gain.gain.linearRampToValueAtTime(ambientState.volume, context.currentTime + 1.2)
  return { source, gain, extras }
}

function teardown() {
  if (!nodes || !ctx) return
  const { source, gain, extras } = nodes
  try {
    gain.gain.cancelScheduledValues(ctx.currentTime)
    gain.gain.setTargetAtTime(0, ctx.currentTime, 0.15)
    setTimeout(() => {
      try {
        source.stop()
        for (const x of extras) {
          if (x.stop) x.stop()
          x.disconnect?.()
        }
        source.disconnect()
        gain.disconnect()
        // Nothing playing: suspend the audio context so no audio thread keeps running.
        if (!nodes && ctx?.state === 'running') ctx.suspend().catch(() => {})
      } catch {
        /* already torn down */
      }
    }, 500)
  } catch {
    /* context closed */
  }
  nodes = null
}

/** Start or switch the ambient sound. Pass null to stop. */
export function playAmbient(soundId) {
  if (!soundId) {
    teardown()
    ambientState.playing = false
    emit()
    return
  }
  ambientState.sound = soundId
  teardown()
  nodes = buildGraph(soundId)
  ambientState.playing = Boolean(nodes)
  persist()
  emit()
}

export function toggleAmbient() {
  if (ambientState.playing) playAmbient(null)
  else playAmbient(ambientState.sound || 'rain')
}

export function setAmbientVolume(v) {
  ambientState.volume = Math.max(0, Math.min(1, v))
  if (nodes && ctx) nodes.gain.gain.setTargetAtTime(ambientState.volume, ctx.currentTime, 0.08)
  persist()
  emit()
}

/** Two-tone completion chime for the focus timer. */
export function chime(kind = 'focus') {
  const context = ensureContext()
  if (!context) return
  const now = context.currentTime
  const notes = kind === 'break' ? [523.25, 659.25] : [659.25, 987.77]
  notes.forEach((freq, i) => {
    const osc = context.createOscillator()
    const gain = context.createGain()
    osc.type = 'sine'
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0, now + i * 0.28)
    gain.gain.linearRampToValueAtTime(0.16, now + i * 0.28 + 0.03)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.28 + 0.7)
    osc.connect(gain).connect(context.destination)
    osc.start(now + i * 0.28)
    osc.stop(now + i * 0.28 + 0.75)
  })
}
