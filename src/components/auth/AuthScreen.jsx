import { motion } from 'framer-motion'
import { ArrowLeft, Eye, EyeOff, KeyRound, LogIn, Mail, Sparkles, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { authErrorMessage, useAuth, validatePassword } from '../../store/AuthContext.jsx'
import { Button } from '../ui/Button.jsx'
import { Field, Input } from '../ui/Field.jsx'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Sign in, create account and password reset — the gate in front of the app. */
export default function AuthScreen() {
  const { signIn, register, resetPassword, signInWithGoogle, googleSignInEnabled } = useAuth()
  const [mode, setMode] = useState('signin') // 'signin' | 'register' | 'reset'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [name, setName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)

  const switchMode = (next) => {
    setMode(next)
    setErrors({})
    setFormError(null)
    setNotice(null)
    setPassword('')
    setConfirm('')
  }

  const validate = () => {
    const next = {}
    if (!EMAIL_RE.test(email.trim())) next.email = 'Enter a valid email address.'
    if (mode !== 'reset') {
      if (!password) next.password = 'Enter your password.'
      else if (mode === 'register') {
        const problem = validatePassword(password)
        if (problem) next.password = problem
      }
    }
    if (mode === 'register' && password && confirm !== password) next.confirm = 'Passwords do not match.'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const submit = async (e) => {
    e.preventDefault()
    setFormError(null)
    setNotice(null)
    if (busy || !validate()) return
    setBusy(true)
    try {
      if (mode === 'signin') await signIn(email, password)
      else if (mode === 'register') await register(email, password, name)
      else {
        await resetPassword(email)
        // Same message whether or not the account exists (no account enumeration).
        setNotice('If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.')
      }
    } catch (err) {
      if (mode === 'reset' && err?.code === 'auth/user-not-found') {
        setNotice('If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.')
      } else {
        setFormError(authErrorMessage(err))
      }
    } finally {
      setBusy(false)
    }
  }

  const google = async () => {
    setFormError(null)
    setBusy(true)
    try {
      await signInWithGoogle()
    } catch (err) {
      setFormError(authErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const title = mode === 'signin' ? 'Sign in to NEXUS OS' : mode === 'register' ? 'Create your account' : 'Reset your password'
  const subtitle =
    mode === 'signin'
      ? 'Your tasks, plans, habits and journal — on every device you sign in to.'
      : mode === 'register'
        ? 'One account keeps your data in sync across your laptop and phone. Your records are private to you.'
        : 'Enter the email you signed up with and we will send you a reset link.'

  return (
    <div className="relative flex h-full w-full items-start justify-center overflow-y-auto bg-app p-4 sm:items-center sm:p-6">
      <div className="pointer-events-none fixed inset-0 hero-gradient noise" aria-hidden="true" />
      <motion.main
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="panel relative w-full max-w-md overflow-hidden shadow-pop"
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/70 to-transparent" />
        <div className="px-6 pb-6 pt-7">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-accent-ink shadow-glow">
              <Sparkles size={17} strokeWidth={2.2} />
            </span>
            <p className="text-[0.8125rem] font-semibold tracking-[0.14em] text-ink">NEXUS OS</p>
          </div>
          <h1 className="mt-5 text-xl font-semibold tracking-tight text-ink">{title}</h1>
          <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-muted">{subtitle}</p>

          <form onSubmit={submit} noValidate className="mt-5 space-y-4">
            {mode === 'register' && (
              <Field label="Name (optional)" htmlFor="auth-name">
                <Input id="auth-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={40} placeholder="What should NEXUS call you?" />
              </Field>
            )}
            <Field label="Email" htmlFor="auth-email" error={errors.email}>
              <Input
                id="auth-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                value={email}
                invalid={Boolean(errors.email)}
                aria-invalid={Boolean(errors.email)}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </Field>
            {mode !== 'reset' && (
              <Field
                label="Password"
                htmlFor="auth-password"
                error={errors.password}
                hint={mode === 'register' ? 'At least 8 characters, with letters and numbers.' : undefined}
                action={
                  mode === 'signin' && (
                    <button type="button" onClick={() => switchMode('reset')} className="text-2xs font-medium text-accent hover:underline">
                      Forgot password?
                    </button>
                  )
                }
              >
                <div className="relative">
                  <Input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    invalid={Boolean(errors.password)}
                    aria-invalid={Boolean(errors.password)}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-faint hover:text-ink"
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </Field>
            )}
            {mode === 'register' && (
              <Field label="Confirm password" htmlFor="auth-confirm" error={errors.confirm}>
                <Input
                  id="auth-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirm}
                  invalid={Boolean(errors.confirm)}
                  aria-invalid={Boolean(errors.confirm)}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </Field>
            )}

            {formError && (
              <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-2xs font-medium text-danger">
                {formError}
              </p>
            )}
            {notice && (
              <p role="status" className="rounded-xl border border-ok/30 bg-ok/10 px-3 py-2 text-2xs font-medium text-ok">
                {notice}
              </p>
            )}

            <Button type="submit" variant="primary" size="md" className="w-full justify-center" disabled={busy}>
              {mode === 'signin' && <LogIn size={15} />}
              {mode === 'register' && <UserPlus size={15} />}
              {mode === 'reset' && <Mail size={15} />}
              {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Send reset link'}
            </Button>
          </form>

          {googleSignInEnabled && mode !== 'reset' && (
            <>
              <div className="my-4 flex items-center gap-3 text-[0.625rem] uppercase tracking-[0.14em] text-faint">
                <span className="h-px flex-1 bg-line/12" /> or <span className="h-px flex-1 bg-line/12" />
              </div>
              <Button type="button" variant="secondary" size="md" className="w-full justify-center" onClick={google} disabled={busy}>
                <KeyRound size={15} /> Continue with Google
              </Button>
            </>
          )}

          <div className="mt-5 border-t hairline pt-4 text-center text-2xs text-muted">
            {mode === 'signin' && (
              <>
                New to NEXUS OS?{' '}
                <button type="button" onClick={() => switchMode('register')} className="font-semibold text-accent hover:underline">
                  Create an account
                </button>
              </>
            )}
            {mode === 'register' && (
              <>
                Already have an account?{' '}
                <button type="button" onClick={() => switchMode('signin')} className="font-semibold text-accent hover:underline">
                  Sign in
                </button>
              </>
            )}
            {mode === 'reset' && (
              <button type="button" onClick={() => switchMode('signin')} className="inline-flex items-center gap-1 font-semibold text-accent hover:underline">
                <ArrowLeft size={12} /> Back to sign in
              </button>
            )}
          </div>
        </div>
      </motion.main>
    </div>
  )
}
