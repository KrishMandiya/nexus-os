import {
  Activity, BookOpen, Brain, Code2, Coffee, Droplet, Dumbbell, Heart, Leaf, Moon, Music, PenLine, Shield, Star, Sun, Wallet,
} from 'lucide-react'

export const ICONS = {
  activity: Activity,
  book: BookOpen,
  droplet: Droplet,
  dumbbell: Dumbbell,
  brain: Brain,
  moon: Moon,
  sun: Sun,
  heart: Heart,
  pen: PenLine,
  leaf: Leaf,
  coffee: Coffee,
  music: Music,
  shield: Shield,
  star: Star,
  code: Code2,
  wallet: Wallet,
}

export default function HabitIcon({ habit, size = 16, className = '' }) {
  const Icon = ICONS[habit?.icon] || Activity
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-lg ${className}`}
      style={{ background: `${habit?.color || '#6366f1'}22`, color: habit?.color || '#6366f1', width: size + 14, height: size + 14 }}
      aria-hidden="true"
    >
      <Icon size={size} strokeWidth={2.1} />
    </span>
  )
}
