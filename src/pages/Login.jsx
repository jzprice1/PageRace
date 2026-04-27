import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Login() {
  const [mode, setMode] = useState('login') // 'login' | 'signup'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState(null)

  const handleSubmit = async () => {
    setLoading(true)
    setError(null)
    setMessage(null)

    if (mode === 'signup') {
      if (!username.trim() || !displayName.trim()) {
        setError('Please fill in all fields.')
        setLoading(false)
        return
      }
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { username: username.trim(), display_name: displayName.trim() }
        }
      })
      if (error) setError(error.message)
      else setMessage('Account created! Check your email to confirm, then log in.')
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setError(error.message)
    }
    setLoading(false)
  }

  const input = {
    width: '100%', padding: '12px 16px', borderRadius: 10, fontSize: 15,
    background: 'var(--input-bg)', border: '1px solid var(--input-border)',
    color: '#fff', fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'DM Sans', sans-serif", padding: 24 }}>
      <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;900&family=DM+Sans:wght@400;500;700&display=swap" rel="stylesheet" />

      <div style={{ width: '100%', maxWidth: 420 }}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 40 }}>
          <div style={{ fontSize: 48, marginBottom: 12 }}>📚</div>
          <h1 style={{ fontFamily: "'Playfair Display', serif", fontSize: 36, fontWeight: 900, color: 'var(--primary-light)', margin: 0 }}>PageRace</h1>
          <p style={{ color: 'var(--text-faint)', marginTop: 8 }}>Track your reading. Beat your friends.</p>
        </div>

        {/* Card */}
        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--card-border)', borderRadius: 20, padding: 32 }}>
          {/* Toggle */}
          <div style={{ display: 'flex', background: 'var(--toggle-bg)', borderRadius: 10, padding: 4, marginBottom: 28 }}>
            {['login', 'signup'].map(m => (
              <button key={m} onClick={() => { setMode(m); setError(null); setMessage(null) }} style={{
                flex: 1, padding: '9px 0', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 13,
                fontFamily: 'inherit', textTransform: 'uppercase', letterSpacing: 0.5,
                background: mode === m ? 'var(--grad-btn)' : 'transparent',
                color: mode === m ? '#fff' : 'var(--text-faint)', transition: 'all 0.2s',
              }}>
                {m === 'login' ? 'Log In' : 'Sign Up'}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {mode === 'signup' && (
              <>
                <input style={input} placeholder="Display name (e.g. Jane Smith)" value={displayName} onChange={e => setDisplayName(e.target.value)} />
                <input style={input} placeholder="Username (e.g. jane_reads)" value={username} onChange={e => setUsername(e.target.value.toLowerCase().replace(/\s/g, '_'))} />
              </>
            )}
            <input style={input} placeholder="Email" type="email" value={email} onChange={e => setEmail(e.target.value)} />
            <input style={input} placeholder="Password" type="password" value={password} onChange={e => setPassword(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
          </div>

          {error && <div style={{ marginTop: 16, padding: '12px 16px', background: 'var(--error-bg)', border: '1px solid var(--error-border)', borderRadius: 10, color: 'var(--error-text)', fontSize: 13 }}>{error}</div>}
          {message && <div style={{ marginTop: 16, padding: '12px 16px', background: 'var(--warn-bg)', border: '1px solid var(--warn-border)', borderRadius: 10, color: 'var(--green)', fontSize: 13 }}>{message}</div>}

          <button onClick={handleSubmit} disabled={loading} style={{
            width: '100%', marginTop: 20, padding: '13px 0', borderRadius: 10, border: 'none',
            background: 'var(--grad-btn)', color: '#fff',
            fontWeight: 700, fontSize: 15, fontFamily: 'inherit', cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.6 : 1,
          }}>
            {loading ? 'Please wait…' : mode === 'login' ? 'Log In' : 'Create Account'}
          </button>
        </div>
      </div>
    </div>
  )
}