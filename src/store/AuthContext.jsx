import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { auth, firebaseEnabled, googleSignInEnabled } from '../lib/firebase.js'

const AuthContext = createContext(null)

/** Maps Firebase error codes to messages a person can act on. */
export function authErrorMessage(err) {
  const code = err?.code || ''
  const map = {
    'auth/invalid-email': 'That email address is not valid.',
    'auth/missing-email': 'Enter your email address.',
    'auth/missing-password': 'Enter your password.',
    'auth/invalid-credential': 'Email or password is incorrect.',
    'auth/wrong-password': 'Email or password is incorrect.',
    'auth/user-not-found': 'Email or password is incorrect.',
    'auth/user-disabled': 'This account has been disabled.',
    'auth/email-already-in-use': 'An account with this email already exists. Sign in instead.',
    'auth/weak-password': 'Choose a stronger password (at least 8 characters).',
    'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
    'auth/network-request-failed': 'No connection to the sign-in service. Check your internet connection.',
    'auth/popup-closed-by-user': 'The Google sign-in window was closed before finishing.',
    'auth/popup-blocked': 'The browser blocked the Google sign-in window. Allow pop-ups for this site.',
    'auth/requires-recent-login': 'For security, sign in again before doing this.',
    'auth/operation-not-allowed': 'This sign-in method is not enabled for this Firebase project.',
    // Sign-up turned off in the Firebase console (User actions → Enable create).
    'auth/admin-restricted-operation': 'New accounts cannot be created here. Sign in with an existing account.',
    'auth/unauthorized-domain': 'This domain is not authorised for sign-in in the Firebase console.',
  }
  return map[code] || 'Something went wrong. Please try again.'
}

export function validatePassword(password) {
  if (!password || password.length < 8) return 'Use at least 8 characters.'
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Use both letters and numbers.'
  return null
}

export function AuthProvider({ children }) {
  // 'local' = Firebase not configured; the app runs offline-only on this device.
  const [state, setState] = useState(() => (firebaseEnabled ? { status: 'loading', user: null } : { status: 'local', user: null }))

  useEffect(() => {
    if (!firebaseEnabled) return undefined
    return onAuthStateChanged(auth, (user) => {
      setState({ status: user ? 'signedIn' : 'signedOut', user })
    })
  }, [])

  const signIn = useCallback((email, password) => signInWithEmailAndPassword(auth, email.trim(), password), [])

  const register = useCallback(async (email, password, displayName) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password)
    if (displayName?.trim()) await updateProfile(cred.user, { displayName: displayName.trim() })
    return cred
  }, [])

  const resetPassword = useCallback((email) => sendPasswordResetEmail(auth, email.trim()), [])

  const signInWithGoogle = useCallback(() => signInWithPopup(auth, new GoogleAuthProvider()), [])

  const signOut = useCallback(() => fbSignOut(auth), [])

  const changePassword = useCallback(async (currentPassword, nextPassword) => {
    const user = auth.currentUser
    if (!user?.email) throw Object.assign(new Error('No signed-in user'), { code: 'auth/requires-recent-login' })
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, currentPassword))
    await updatePassword(user, nextPassword)
  }, [])

  /** Proves the person is present before a sensitive action (password, or a Google popup). */
  const reauthenticate = useCallback(async (currentPassword) => {
    const user = auth.currentUser
    if (!user) throw Object.assign(new Error('No signed-in user'), { code: 'auth/requires-recent-login' })
    const isPassword = user.providerData.some((p) => p.providerId === 'password')
    if (isPassword) await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, currentPassword || ''))
    else await reauthenticateWithPopup(user, new GoogleAuthProvider())
  }, [])

  /** Deletes the auth user. Call reauthenticate() and remove cloud data first. */
  const deleteAccount = useCallback(async () => {
    if (auth.currentUser) await deleteUser(auth.currentUser)
  }, [])

  const value = useMemo(
    () => ({
      ...state,
      accountId: state.user?.uid ?? null,
      firebaseEnabled,
      googleSignInEnabled,
      isPasswordAccount: Boolean(state.user?.providerData?.some((p) => p.providerId === 'password')),
      signIn,
      register,
      resetPassword,
      signInWithGoogle,
      signOut,
      changePassword,
      reauthenticate,
      deleteAccount,
    }),
    [state, signIn, register, resetPassword, signInWithGoogle, signOut, changePassword, reauthenticate, deleteAccount],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
