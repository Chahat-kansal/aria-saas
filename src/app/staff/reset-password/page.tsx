'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { Btn, Card, FIELD, fs, Label, LinkBtn, Note, PageTop, Skeleton, T } from '@/components/staff-app/ui'

type Status = 'loading' | 'form' | 'success' | 'error'

export default function StaffResetPasswordPage() {
  const [status,          setStatus]          = useState<Status>('loading')
  const [message,         setMessage]         = useState('')
  const [password,        setPassword]        = useState('')
  const [confirm,         setConfirm]         = useState('')
  const [submitting,      setSubmitting]      = useState(false)
  const [validationError, setValidationError] = useState('')
  const router = useRouter()

  // ── useEffect — PRESERVED EXACTLY (PASSWORD_RECOVERY listener + fallback) ─
  useEffect(() => {
    if (!supabase) { setStatus('error'); setMessage('Authentication unavailable.'); return }

    let resolved = false

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event: string) => {
      if (event === 'PASSWORD_RECOVERY' && !resolved) {
        resolved = true
        setStatus('form')
      }
    })

    const init = async () => {
      const { data: { session } } = await supabase!.auth.getSession()

      if (session && !resolved) {
        resolved = true
        setStatus('form')
        return
      }

      if (!session) {
        const hash = window.location.hash
        if (hash.includes('access_token')) {
          const p = new URLSearchParams(hash.slice(1))
          const accessToken = p.get('access_token')
          const refreshToken = p.get('refresh_token')
          if (accessToken && refreshToken) {
            const { error } = await supabase!.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
            if (error) {
              setStatus('error')
              setMessage('Reset link is invalid or has expired. Please request a new one from the login page.')
            }
          } else {
            setStatus('error')
            setMessage('Reset link is missing credentials. Please request a new one.')
          }
        } else if (!resolved) {
          setStatus('error')
          setMessage('No reset session found. Please use the link from your email.')
        }
      }
    }
    init()

    return () => subscription.unsubscribe()
  }, [])

  // ── submit — PRESERVED EXACTLY (updateUser + signOut + redirect) ──────────
  const submit = async () => {
    setValidationError('')
    if (password.length < 8) { setValidationError('Password must be at least 8 characters.'); return }
    if (password !== confirm) { setValidationError('Passwords do not match.'); return }
    if (!supabase) return

    setSubmitting(true)
    const { error } = await supabase.auth.updateUser({ password })
    setSubmitting(false)

    if (error) { setValidationError(error.message); return }

    setStatus('success')
    setMessage('Password updated! Redirecting to sign in…')
    // SEC-H3: a password RESET (forgotten / possible compromise) revokes ALL sessions, every device.
    await supabase.auth.signOut({ scope: 'global' })
    setTimeout(() => router.replace('/staff/login'), 1500)
  }

  return (
    <main style={{ minHeight: '100vh', background: T.bg, color: T.ink, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'calc(20px + env(safe-area-inset-top)) 16px calc(20px + env(safe-area-inset-bottom))' }}>
      <div style={{ width: '100%', maxWidth: 400 }}>
        <p style={{ margin: '0 4px 14px', fontSize: fs(15), color: T.muted }}><b style={{ color: T.deep, fontSize: fs(18) }}>Aria</b> staff app</p>
        {status === 'loading' && <><p role="status" style={{ margin: '0 4px 12px', fontSize: fs(15) }}>Checking your link…</p><Skeleton blocks={[220]} /></>}
        {(status === 'success' || status === 'error') && (
          <Card style={{ padding: 20 }}>
            <PageTop title={status === 'success' ? 'Password changed' : 'That link did not work'} />
            <Note tone={status === 'success' ? 'good' : 'bad'}>{message}</Note>
            {status === 'error' && <LinkBtn href="/staff/login" style={{ width: '100%', marginTop: 16 }}>Back to sign in</LinkBtn>}
          </Card>
        )}
        {status === 'form' && (
          <Card style={{ padding: 20 }}>
            <form onSubmit={e => { e.preventDefault(); void submit() }}>
              <PageTop title="Set a new password" sub="You will use it to sign in to the staff app." />
              <Label text="New password, 8 characters or more"><input type="password" name="new-password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} style={FIELD} /></Label>
              <Label text="The same password again"><input type="password" name="confirm-password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} style={FIELD} /></Label>
              {validationError && <Note>{validationError}</Note>}
              <Btn type="submit" disabled={submitting || !password || !confirm} style={{ width: '100%', marginTop: 18 }}>{submitting ? 'Saving…' : 'Set password'}</Btn>
            </form>
          </Card>
        )}
      </div>
    </main>
  )
}
