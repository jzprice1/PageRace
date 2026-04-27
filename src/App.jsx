import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { applyTheme, getSavedTheme } from './lib/themes'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'

// Apply saved theme before first paint
applyTheme(getSavedTheme())

export default function App() {
  const [session, setSession] = useState(undefined)

  useEffect(() => {
    // Get current session on load
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
    })

    // Listen for login/logout
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
    })

    return () => subscription.unsubscribe()
  }, [])

  // Still loading
  if (session === undefined) {
    return (
      <div style={{ minHeight:'100vh', background:'#0a0a0f', display:'flex', alignItems:'center', justifyContent:'center', color:'#666', fontFamily:'sans-serif' }}>
        <div style={{ fontSize:48 }}>📚</div>
      </div>
    )
  }

  return session ? <Dashboard session={session} /> : <Login />
}