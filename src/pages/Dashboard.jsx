import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { THEMES, applyTheme, getSavedTheme } from '../lib/themes'

// ── Constants ─────────────────────────────────────────────────────────────────
const READING_LEVELS = ['Beginner','Elementary','Middle Grade','Young Adult','Adult','Advanced','Scholar']

// ── Book search via Google Books API ─────────────────────────────────────────
const GENRES = ['Fiction','Non-Fiction','Mystery','Sci-Fi','Fantasy','Biography','History','Romance','Thriller','Self-Help','Science','Poetry','Graphic Novel','Classic']

function parseBooks(data) {
  if (!data.items || !data.items.length) return []
  return data.items.map(item => {
    const info = item.volumeInfo
    const pages = info.pageCount || 250
    const isNonFiction = info.categories?.some(c =>
      ['biography','history','science','self-help','non-fiction'].some(k => c.toLowerCase().includes(k))
    )
    const words = pages * (isNonFiction ? 200 : 250)
    const rawGenre = info.categories?.[0] || ''
    const genre = GENRES.find(g => rawGenre.toLowerCase().includes(g.toLowerCase())) || 'Fiction'
    return {
      id: item.id,
      title: info.title || 'Unknown Title',
      author: (info.authors || ['Unknown']).join(', '),
      pages, words, genre,
      description: info.description?.slice(0, 300) || 'No description available.',
      publishedDate: info.publishedDate?.slice(0, 4) || '',
      cover: info.imageLinks?.thumbnail?.replace('http://', 'https://') || null,
    }
  })
}

async function searchBooks(query, setSearchSource) {
  if (!query.trim()) return { results: [], source: 'none' }
  setSearchSource('fetching')

  const isAuthorSearch = query.toLowerCase().startsWith('author:')
  const cleanQuery = isAuthorSearch ? query.slice(7).trim() : query
  const cacheKey = (isAuthorSearch ? 'author:' + cleanQuery : cleanQuery).toLowerCase().trim()

  // Check Supabase cache first (6-month TTL)
  const sixMonthsAgo = new Date(Date.now() - 1000 * 60 * 60 * 24 * 180).toISOString()
  const { data: cached } = await supabase
    .from('book_search_cache')
    .select('results')
    .eq('query', cacheKey)
    .gte('cached_at', sixMonthsAgo)
    .single()

  if (cached) return { results: cached.results, source: 'cache' }

  const apiQuery = isAuthorSearch ? 'inauthor:' + cleanQuery : cleanQuery
  const url = 'https://www.googleapis.com/books/v1/volumes?q='
    + encodeURIComponent(apiQuery)
    + '&maxResults=8&langRestrict=en&printType=books'

  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url)
      if (res.status === 429) return { results: [], source: 'ratelimit' }
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const data = await res.json()
      const results = parseBooks(data)
      if (results.length > 0) {
        // Store in cache (upsert so re-searches refresh the timestamp)
        await supabase.from('book_search_cache').upsert({ query: cacheKey, results, cached_at: new Date().toISOString() })
        return { results, source: 'google' }
      }
      if (attempt < 5) await new Promise(r => setTimeout(r, 800))
    } catch (e) {
      if (attempt < 5) await new Promise(r => setTimeout(r, 800))
    }
  }
  return { results: [], source: 'none' }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function calcLevel(wordsRead) {
  const sc = wordsRead / 60000
  return READING_LEVELS[sc<1?0:sc<2?1:sc<4?2:sc<8?3:sc<14?4:sc<22?5:6]
}

function calcDiversity(genres) {
  const vals = Object.values(genres)
  const total = vals.reduce((a, b) => a + b, 0)
  if (!total) return 0
  const e = vals.reduce((acc, c) => { const p = c / total; return acc - p * Math.log2(p) }, 0)
  return Math.round((e / Math.log2(14)) * 100)
}

function fmt(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M'
  if (n >= 1000) return Math.round(n / 1000) + 'K'
  return '' + n
}

// ── Styles ────────────────────────────────────────────────────────────────────
const IS = { background:'var(--input-bg)', border:'1px solid var(--input-border)', borderRadius:10, padding:'10px 14px', color:'#fff', fontSize:14, fontFamily:'inherit', outline:'none', boxSizing:'border-box' }
const CS = { background:'var(--bg-card)', border:'1px solid var(--card-border)', borderRadius:18, padding:24 }
const SEC = { maxWidth:1100, margin:'0 auto', padding:'40px 24px' }

function Btn({ variant='primary', onClick, disabled, children, style }) {
  const s = {
    padding:'10px 20px', borderRadius:10, border:'none', cursor:disabled?'not-allowed':'pointer',
    fontWeight:700, fontSize:13, fontFamily:'inherit', opacity:disabled?0.5:1,
    ...(variant==='primary' ? { background:'var(--grad-btn)', color:'#fff' }
      : variant==='ghost' ? { background:'var(--input-bg)', color:'var(--text-sub)' }
      : { background:'var(--primary-bg)', color:'var(--primary-light)', border:'1px solid var(--primary-border)' }),
    ...style
  }
  return <button style={s} onClick={onClick} disabled={disabled}>{children}</button>
}

function Card({ children, style }) { return <div style={{ ...CS, ...style }}>{children}</div> }
function Avi({ e, size=40 }) { return <div style={{ width:size, height:size, borderRadius:'50%', background:'var(--grad-book)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:size*0.45, flexShrink:0, border:'2px solid rgba(255,255,255,0.15)' }}>{e}</div> }
function Medal({ rank }) { return rank<=3 ? <span style={{ fontSize:20 }}>{'🥇🥈🥉'[rank-1]}</span> : <span style={{ color:'var(--text-faint)', fontWeight:700, fontSize:14 }}>#{rank}</span> }
function Tag({ children, purple }) { return <span style={{ background:purple?'var(--primary-bg-hi)':'var(--input-bg)', color:purple?'var(--primary-light)':'var(--text-sub)', borderRadius:6, padding:'2px 10px', fontSize:12 }}>{children}</span> }
function BookIcon() { return <div style={{ width:56, height:80, borderRadius:8, background:'var(--grad-book)', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', fontSize:28 }}>📖</div> }

// ── Goodreads CSV helpers ─────────────────────────────────────────────────────
function parseCSVLine(line) {
  const result = []
  let cur = '', inQuote = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuote && line[i + 1] === '"') { cur += '"'; i++ }
      else inQuote = !inQuote
    } else if (ch === ',' && !inQuote) {
      result.push(cur); cur = ''
    } else {
      cur += ch
    }
  }
  result.push(cur)
  return result
}

function GoodreadsImport({ profile, onImported, showToast, existingTitles }) {
  const [preview, setPreview] = useState(null)
  const [importing, setImporting] = useState(false)
  const [done, setDone] = useState(false)

  const handleFile = (e) => {
    const f = e.target.files[0]
    if (!f) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const lines = ev.target.result.split('\n').filter(l => l.trim())
      if (lines.length < 2) { showToast('❌ File looks empty'); return }
      const headers = parseCSVLine(lines[0])
      const col = (name) => headers.findIndex(h => h.replace(/"/g,'').toLowerCase().includes(name.toLowerCase()))
      const titleIdx = col('title'), authorIdx = col('author'), pagesIdx = col('number of pages')
      const dateReadIdx = col('date read'), shelfIdx = col('exclusive shelf'), shelvesIdx = col('bookshelves')

      const books = []
      for (let i = 1; i < lines.length; i++) {
        const c = parseCSVLine(lines[i])
        if (c[shelfIdx]?.toLowerCase() !== 'read') continue
        const title = c[titleIdx]?.trim() || ''
        if (!title || existingTitles.has(title.toLowerCase())) continue
        const author = c[authorIdx]?.trim() || 'Unknown'
        const pages = parseInt(c[pagesIdx]) || 250
        const dateRaw = c[dateReadIdx]?.trim() || ''
        const dateRead = dateRaw ? dateRaw.replace(/\//g, '-') : null
        const shelves = (c[shelvesIdx] || '').toLowerCase()
        const isNonFiction = ['biography','history','science','self-help','non-fiction'].some(k => shelves.includes(k))
        const genre = GENRES.find(g => shelves.includes(g.toLowerCase())) || 'Fiction'
        const words = pages * (isNonFiction ? 200 : 250)
        books.push({ title, author, pages, words, genre, dateRead })
      }
      setPreview(books)
    }
    reader.readAsText(f)
  }

  const importAll = async () => {
    setImporting(true)
    const rows = preview.map(b => ({ user_id:profile.id, title:b.title, author:b.author, genre:b.genre, words:b.words, pages:b.pages, date_read:b.dateRead }))
    for (let i = 0; i < rows.length; i += 50)
      await supabase.from('user_books').insert(rows.slice(i, i + 50))
    setImporting(false)
    setDone(true)
    showToast(`✅ Imported ${rows.length} books!`)
    onImported()
  }

  if (done) return (
    <div style={{ textAlign:'center', padding:'40px 0' }}>
      <div style={{ fontSize:48, marginBottom:12 }}>✅</div>
      <div style={{ fontWeight:700, color:'var(--primary-light)', marginBottom:8 }}>Import complete!</div>
      <div style={{ color:'var(--text-dim)' }}>Your Goodreads books have been added to your library.</div>
    </div>
  )

  if (preview) return (
    <div>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
        <div style={{ color:'var(--text-sub)', fontSize:14 }}>{preview.length} books ready to import{preview.length === 0 ? ' (none new)' : ''}</div>
        <div style={{ display:'flex', gap:8 }}>
          <Btn variant='ghost' onClick={() => setPreview(null)}>← Back</Btn>
          {preview.length > 0 && <Btn onClick={importAll} disabled={importing}>{importing ? 'Importing…' : `Import ${preview.length} Books`}</Btn>}
        </div>
      </div>
      <div style={{ maxHeight:400, overflowY:'auto', display:'flex', flexDirection:'column', gap:8 }}>
        {preview.slice(0, 100).map((b, i) => (
          <Card key={i} style={{ display:'flex', gap:12, alignItems:'center', padding:'10px 14px' }}>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontWeight:700, fontSize:14, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{b.title}</div>
              <div style={{ color:'var(--text-dim)', fontSize:12 }}>{b.author}</div>
            </div>
            <Tag purple>{b.genre}</Tag>
            {b.dateRead && <span style={{ color:'var(--text-faint)', fontSize:11, flexShrink:0 }}>📅 {b.dateRead}</span>}
          </Card>
        ))}
        {preview.length > 100 && <div style={{ color:'var(--text-faint)', textAlign:'center', fontSize:13 }}>…and {preview.length - 100} more</div>}
      </div>
    </div>
  )

  return (
    <div>
      <p style={{ color:'var(--text-dim)', margin:'0 0 20px', fontSize:14 }}>
        Export from Goodreads: <strong style={{ color:'var(--text-sub)' }}>My Books → Import/Export → Export Library</strong>. Then upload the CSV here. Books you've already logged will be skipped.
      </p>
      <label style={{ display:'block', border:'2px dashed var(--input-border)', borderRadius:14, padding:'48px', textAlign:'center', cursor:'pointer' }}>
        <div style={{ fontSize:40, marginBottom:12 }}>📂</div>
        <div style={{ fontWeight:700, marginBottom:4 }}>Upload goodreads_library_export.csv</div>
        <div style={{ color:'var(--text-faint)', fontSize:13 }}>Click to choose file</div>
        <input type='file' accept='.csv' onChange={handleFile} style={{ display:'none' }} />
      </label>
    </div>
  )
}

// ── LogBook ───────────────────────────────────────────────────────────────────
function LogBook({ profile, onBookAdded, showToast, existingTitles }) {
  const [mode, setMode] = useState('search')
  const [q, setQ] = useState('')
  const [results, setResults] = useState([])
  const [searchSource, setSearchSource] = useState('idle')
  const [adding, setAdding] = useState(null)
  const [dateRead, setDateRead] = useState('')
  const [saving, setSaving] = useState(false)

  const go = async () => {
  if (!q.trim()) return
  setSearchSource('searching')
  setResults([])
  const { results: books, source } = await searchBooks(q, setSearchSource)
  setResults(books)
  setSearchSource(books.length === 0 ? 'none' : source)
}

  const add = async (book) => {
    if (existingTitles.has(book.title.toLowerCase())) {
      showToast('📖 You\'ve already logged this book!')
      setAdding(null)
      return
    }
    setSaving(true)
    const { error } = await supabase.from('user_books').insert({
      user_id: profile.id,
      title: book.title,
      author: book.author,
      genre: book.genre,
      words: book.words,
      pages: book.pages,
      published_date: book.publishedDate,
      description: book.description,
      date_read: dateRead || null,
    })
    setSaving(false)
    if (error) { showToast('❌ Error saving book'); return }
    setAdding(null)
    setDateRead('')
    showToast('✅ "' + book.title + '" added!')
    onBookAdded()
  }

  const busy = searchSource === 'searching' || searchSource === 'fetching'

  return (
    <div style={SEC}>
      <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:16, marginBottom:24, flexWrap:'wrap' }}>
        <div>
          <h2 style={{ fontFamily:"'Playfair Display',serif", fontSize:28, margin:'0 0 4px' }}>Log a Book</h2>
          <p style={{ color:'var(--text-dim)', margin:0 }}>{mode === 'search' ? 'Search by title, author, or genre.' : 'Import your read books from Goodreads.'}</p>
        </div>
        <div style={{ display:'flex', background:'var(--border-divider)', borderRadius:10, padding:4, flexShrink:0 }}>
          {[{key:'search',label:'Search'},{key:'import',label:'Import from Goodreads'}].map(m => (
            <button key={m.key} onClick={() => setMode(m.key)} style={{ padding:'8px 16px', borderRadius:8, border:'none', cursor:'pointer', fontWeight:700, fontSize:12, fontFamily:'inherit', background:mode===m.key?'var(--grad-btn)':'transparent', color:mode===m.key?'#fff':'var(--text-faint)', transition:'all 0.2s', whiteSpace:'nowrap' }}>{m.label}</button>
          ))}
        </div>
      </div>

      {mode === 'import' && <GoodreadsImport profile={profile} onImported={onBookAdded} showToast={showToast} existingTitles={existingTitles} />}
      {mode === 'search' && <>

      <div style={{ display:'flex', gap:8, marginBottom:24 }}>
        <input style={{ ...IS, flex:1, width:'auto' }} placeholder="e.g. Dune, Agatha Christie, Fantasy…"
          value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && go()} />
        <Btn onClick={go} disabled={busy} style={{ flexShrink:0, whiteSpace:'nowrap' }}>
          {busy ? 'Searching…' : 'Search'}
        </Btn>
      </div>

      {(searchSource === 'searching' || searchSource === 'fetching') && (
  <div style={{ textAlign:'center', padding:'40px 0', color:'var(--text-dim)' }}>
    <div style={{ fontSize:48, marginBottom:12 }}>🔍</div>
    <div>Searching Google Books…</div>
  </div>
)}

{searchSource === 'none' && (
  <div style={{ textAlign:'center', padding:'40px 0', color:'var(--text-dim)' }}>
    <div style={{ fontSize:48, marginBottom:12 }}>📭</div>
    <div style={{ fontWeight:700, marginBottom:8 }}>No results found</div>
    <div style={{ fontSize:13 }}>Try a different title, author, or ISBN.</div>
  </div>
)}

{searchSource === 'error' && (
  <div style={{ background:'var(--error-bg)', border:'1px solid var(--error-border)', borderRadius:12, padding:'14px 18px', color:'var(--error-text)', fontSize:13 }}>
    ⚠️ Could not reach Google Books. Check your internet connection and try again.
  </div>
)}

{searchSource === 'ratelimit' && (
  <div style={{ background:'var(--warn-bg)', border:'1px solid var(--warn-border)', borderRadius:12, padding:'14px 18px', color:'var(--warn-text)', fontSize:13 }}>
    ⏳ Google Books is rate-limiting requests right now. Wait 30–60 seconds and try again.
  </div>
)}

      <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
        {results.map(book => (
          <Card key={book.id} style={{ display:'flex', gap:16, alignItems:'flex-start' }}>
            {book.cover
  ? <img src={book.cover} alt={book.title} style={{ width:56, height:80, objectFit:'cover', borderRadius:8, flexShrink:0 }} />
  : <BookIcon />
}
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontWeight:700, fontSize:16, marginBottom:4 }}>{book.title}</div>
              <div style={{ color:'var(--text-sub)', fontSize:13, marginBottom:8 }}>{book.author} · {book.publishedDate}</div>
              <div style={{ display:'flex', gap:8, flexWrap:'wrap', marginBottom:8 }}>
                <Tag purple>{book.genre}</Tag>
                <Tag>~{fmt(book.words)} words</Tag>
                <Tag>{book.pages} pages</Tag>
              </div>
              <p style={{ color:'var(--text-dim)', fontSize:12, margin:0, lineHeight:1.5 }}>{book.description}</p>
            </div>
            <div style={{ flexShrink:0 }}>
              {existingTitles.has(book.title.toLowerCase()) ? (
                <span style={{ color:'var(--text-faint)', fontSize:12, fontWeight:700 }}>✓ Added</span>
              ) : adding?.id === book.id ? (
                <div style={{ display:'flex', flexDirection:'column', gap:8, width:160 }}>
                  <label style={{ color:'var(--text-sub)', fontSize:11 }}>Date read (optional)</label>
                  <input type='date' style={{ ...IS, fontSize:12, padding:'8px 10px' }}
                    value={dateRead} onChange={e => setDateRead(e.target.value)} />
                  <Btn onClick={() => add(book)} disabled={saving}>{saving ? 'Saving…' : '✓ Confirm'}</Btn>
                  <Btn variant='ghost' onClick={() => { setAdding(null); setDateRead('') }}>Cancel</Btn>
                </div>
              ) : (
                <Btn variant='outline' onClick={() => setAdding(book)}>+ Add</Btn>
              )}
            </div>
          </Card>
        ))}
      </div>
      </>}
    </div>
  )
}

// ── BookRow — book entry with editable date ──────────────────────────────────
function BookRow({ book, onRemove, onDateChange }) {
  const [editing, setEditing] = useState(false)
  const [dateVal, setDateVal] = useState(book.date_read ? book.date_read.slice(0, 10) : '')

  useEffect(() => {
    setDateVal(book.date_read ? book.date_read.slice(0, 10) : '')
  }, [book.date_read])

  const save = async () => {
    await onDateChange(book.id, dateVal)
    setEditing(false)
  }

  return (
    <div style={{ display:'flex', gap:14, alignItems:'center', padding:'12px 0', borderBottom:'1px solid rgba(255,255,255,0.05)' }}>
      <div style={{ width:36, height:50, borderRadius:6, background:'var(--grad-book)', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', fontSize:18 }}>📖</div>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontWeight:700, fontSize:14, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{book.title}</div>
        <div style={{ color:'var(--text-dim)', fontSize:12, marginBottom:4 }}>{book.author}</div>
        {editing ? (
          <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
            <input type='date' value={dateVal} onChange={e => setDateVal(e.target.value)}
              style={{ background:'var(--input-bg)', border:'1px solid var(--input-border)', borderRadius:6, padding:'4px 8px', color:'#fff', fontSize:12, fontFamily:'inherit', outline:'none' }} />
            <button onClick={save} style={{ background:'var(--grad-btn)', border:'none', color:'#fff', borderRadius:6, padding:'4px 10px', cursor:'pointer', fontSize:12, fontFamily:'inherit' }}>Save</button>
            <button onClick={() => setEditing(false)} style={{ background:'var(--input-bg)', border:'none', color:'var(--text-sub)', borderRadius:6, padding:'4px 10px', cursor:'pointer', fontSize:12, fontFamily:'inherit' }}>Cancel</button>
          </div>
        ) : (
          <button onClick={() => setEditing(true)} style={{ background:'none', border:'none', color:'var(--text-faint)', cursor:'pointer', fontSize:11, padding:0, fontFamily:'inherit', textAlign:'left' }}>
            📅 {book.date_read ? new Date(book.date_read).toLocaleDateString() : 'Add date read'}
          </button>
        )}
      </div>
      <div style={{ display:'flex', flexDirection:'column', alignItems:'flex-end', gap:4, flexShrink:0 }}>
        <span style={{ background:'var(--primary-bg-hi)', color:'var(--primary-light)', borderRadius:6, padding:'2px 10px', fontSize:12 }}>{book.genre}</span>
        <span style={{ color:'var(--text-faint)', fontSize:12 }}>{Math.round(book.words / 1000)}K words</span>
        <button onClick={() => onRemove(book.id, book.title)} style={{ background:'none', border:'none', color:'var(--text-ghost)', cursor:'pointer', fontSize:11, padding:0, fontFamily:'inherit' }}>🗑 Remove</button>
      </div>
    </div>
  )
}

// ── FriendProfileModal ────────────────────────────────────────────────────────
function FriendProfileModal({ friend, onClose }) {
  const [books, setBooks] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase
      .from('user_books')
      .select('*')
      .eq('user_id', friend.id)
      .order('added_at', { ascending: false })
      .then(({ data }) => { setBooks(data || []); setLoading(false) })
  }, [friend.id])

  const wordsRead = books.reduce((sum, b) => sum + b.words, 0)
  const genres = books.reduce((acc, b) => { acc[b.genre] = (acc[b.genre] || 0) + 1; return acc }, {})
  const level = calcLevel(wordsRead)
  const dv = calcDiversity(genres)
  const lvIdx = READING_LEVELS.indexOf(level)
  const genreEntries = Object.entries(genres).sort((a, b) => b[1] - a[1])
  const maxG = Math.max(...genreEntries.map(([, v]) => v), 1)

  return (
    <div onClick={onClose} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.8)', backdropFilter:'blur(4px)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}>
      <div onClick={e => e.stopPropagation()} style={{ background:'var(--bg)', border:'1px solid var(--card-border-hi)', borderRadius:20, width:'100%', maxWidth:820, maxHeight:'90vh', display:'flex', flexDirection:'column', overflow:'hidden' }}>

        {/* Header */}
        <div style={{ padding:'24px 28px 20px', borderBottom:'1px solid var(--card-border)', display:'flex', alignItems:'center', gap:14, flexShrink:0 }}>
          <Avi e={friend.avatar || '📚'} size={52} />
          <div style={{ flex:1 }}>
            <div style={{ fontFamily:"'Playfair Display',serif", fontWeight:900, fontSize:22 }}>{friend.display_name}</div>
            <div style={{ color:'var(--text-faint)', fontSize:13 }}>@{friend.username}{!loading && <> · <span style={{ color:'var(--primary-muted)' }}>{level}</span></>}</div>
          </div>
          <button onClick={onClose} style={{ background:'var(--input-bg)', border:'none', color:'var(--text-sub)', borderRadius:8, width:36, height:36, cursor:'pointer', fontSize:18, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>✕</button>
        </div>

        <div style={{ overflowY:'auto', flex:1, padding:'24px 28px' }}>
          {loading ? (
            <div style={{ textAlign:'center', padding:'60px 0', color:'var(--text-dim)' }}>
              <div style={{ fontSize:48, marginBottom:12 }}>📚</div>
              <div>Loading {friend.display_name}'s library…</div>
            </div>
          ) : (
            <>
              {/* Stats cards */}
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(160px,1fr))', gap:14, marginBottom:24 }}>
                {[
                  { label:'Words Read', value:fmt(wordsRead), sub:'lifetime', accent:'var(--primary)' },
                  { label:'Books Read', value:books.length, sub:'completed', accent:'var(--blue)' },
                  { label:'Genre Diversity', value:dv+'%', sub:Object.keys(genres).length+' genres', accent:'var(--amber)' },
                  { label:'Reading Level', value:level.split(' ')[0], sub:level.includes(' ')?level.split(' ').slice(1).join(' '):'', accent:'var(--green)' },
                ].map(s => (
                  <div key={s.label} style={{ background:'var(--bg-card-hi)', border:'1px solid '+(s.accent||'var(--card-border-hi)'), borderRadius:14, padding:'16px 18px', position:'relative', overflow:'hidden' }}>
                    <div style={{ position:'absolute', top:0, right:0, width:60, height:60, background:`radial-gradient(circle at top right,${s.accent}22,transparent 70%)` }} />
                    <div style={{ fontSize:11, textTransform:'uppercase', letterSpacing:2, color:'var(--text-sub)' }}>{s.label}</div>
                    <div style={{ fontSize:26, fontWeight:800, color:'#fff', fontFamily:"'Playfair Display',serif", lineHeight:1.1 }}>{s.value}</div>
                    {s.sub && <div style={{ fontSize:12, color:'var(--text-dim)' }}>{s.sub}</div>}
                  </div>
                ))}
              </div>

              {/* Recently read + Genre breakdown */}
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:20, marginBottom:20 }}>
                <Card>
                  <h3 style={{ margin:'0 0 16px', fontFamily:"'Playfair Display',serif", fontSize:16 }}>Recently Read</h3>
                  {books.length === 0
                    ? <div style={{ textAlign:'center', padding:'20px 0', color:'var(--text-faint)' }}>No books logged yet.</div>
                    : books.slice(0, 6).map(book => (
                      <div key={book.id} style={{ display:'flex', gap:10, alignItems:'center', padding:'8px 0', borderBottom:'1px solid rgba(255,255,255,0.04)' }}>
                        <div style={{ width:28, height:40, borderRadius:4, background:'var(--grad-book)', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', fontSize:14 }}>📖</div>
                        <div style={{ flex:1, minWidth:0 }}>
                          <div style={{ fontWeight:700, fontSize:13, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{book.title}</div>
                          <div style={{ color:'var(--text-dim)', fontSize:11 }}>{book.author}</div>
                          {book.date_read && <div style={{ color:'var(--text-ghost)', fontSize:10 }}>📅 {new Date(book.date_read).toLocaleDateString()}</div>}
                        </div>
                        <Tag purple>{book.genre}</Tag>
                      </div>
                    ))
                  }
                </Card>
                <Card>
                  <h3 style={{ margin:'0 0 16px', fontFamily:"'Playfair Display',serif", fontSize:16 }}>Genre Breakdown</h3>
                  {genreEntries.length === 0
                    ? <div style={{ textAlign:'center', padding:'20px 0', color:'var(--text-faint)' }}>No genre data yet.</div>
                    : genreEntries.map(([g, c]) => (
                      <div key={g} style={{ marginBottom:8 }}>
                        <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, marginBottom:3 }}><span>{g}</span><span style={{ color:'var(--text-dim)' }}>{c}</span></div>
                        <div style={{ height:5, background:'var(--input-bg)', borderRadius:2, overflow:'hidden' }}>
                          <div style={{ height:'100%', borderRadius:2, background:'var(--grad-progress)', width:(c/maxG*100)+'%' }} />
                        </div>
                      </div>
                    ))
                  }
                </Card>
              </div>

              {/* Reading level */}
              <Card style={{ marginBottom:20 }}>
                <h3 style={{ margin:'0 0 16px', fontFamily:"'Playfair Display',serif", fontSize:16 }}>Reading Level</h3>
                <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                  {READING_LEVELS.map((lvl, i) => (
                    <div key={lvl} style={{ display:'flex', alignItems:'center', gap:6, padding:'6px 12px', borderRadius:8, background:i===lvIdx?'var(--primary-bg-hi)':i<lvIdx?'var(--bg-card-hi)':'transparent', border:'1px solid '+(i===lvIdx?'var(--primary-border-hi)':'var(--bg-card-hi)') }}>
                      <div style={{ width:6, height:6, borderRadius:'50%', background:i===lvIdx?'var(--primary-light)':i<lvIdx?'var(--primary-2)':'var(--text-disabled)' }} />
                      <span style={{ fontSize:12, color:i===lvIdx?'var(--primary-light)':i<lvIdx?'var(--text-dim)':'var(--text-disabled)', fontWeight:i===lvIdx?700:400 }}>{lvl}</span>
                    </div>
                  ))}
                </div>
              </Card>

              {/* Achievements */}
              <Card>
                <h3 style={{ margin:'0 0 16px', fontFamily:"'Playfair Display',serif", fontSize:16 }}>Achievements</h3>
                <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(130px,1fr))', gap:10 }}>
                  {[
                    { icon:'📖', label:'First Book', earned:books.length>=1 },
                    { icon:'📚', label:'Bookworm', earned:books.length>=5 },
                    { icon:'🏆', label:'Century Club', earned:books.length>=10 },
                    { icon:'🌍', label:'Genre Explorer', earned:Object.keys(genres).length>=5 },
                    { icon:'🎭', label:'Genre Master', earned:Object.keys(genres).length>=10 },
                    { icon:'💎', label:'Million Words', earned:wordsRead>=1e6 },
                  ].map(a => (
                    <div key={a.label} style={{ background:a.earned?'var(--primary-bg)':'var(--bg-card)', border:'1px solid '+(a.earned?'var(--primary-border)':'var(--border-divider)'), borderRadius:10, padding:'12px 10px', textAlign:'center', opacity:a.earned?1:0.4 }}>
                      <div style={{ fontSize:24, marginBottom:6 }}>{a.icon}</div>
                      <div style={{ fontSize:11, fontWeight:700, color:a.earned?'var(--primary-light)':'var(--text-faint)' }}>{a.label}</div>
                    </div>
                  ))}
                </div>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Friends ───────────────────────────────────────────────────────────────────
function Friends({ profile, showToast }) {
  const [q, setQ] = useState('')
  const [friends, setFriends] = useState([])
  const [searchResults, setSearchResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [viewingBooks, setViewingBooks] = useState(null)

  useEffect(() => { loadFriends() }, [])

  const loadFriends = async () => {
    const { data } = await supabase
      .from('friendships')
      .select('friend_id, profiles!friendships_friend_id_fkey(id, display_name, username, avatar)')
      .eq('user_id', profile.id)
    if (data) setFriends(data.map(f => f.profiles))
  }

  const searchUsers = async () => {
    if (!q.trim()) return
    setSearching(true)
    const { data } = await supabase
      .from('profiles')
      .select('id, display_name, username, avatar')
      .or(`username.ilike.%${q}%,display_name.ilike.%${q}%`)
      .neq('id', profile.id)
      .limit(10)
    setSearchResults(data || [])
    setSearching(false)
  }

  const addFriend = async (friendId) => {
    const { error } = await supabase.from('friendships').insert({ user_id: profile.id, friend_id: friendId })
    if (error) { showToast('❌ Could not add friend'); return }
    showToast('👋 Friend added!')
    loadFriends()
    setSearchResults(prev => prev.filter(u => u.id !== friendId))
  }

  const friendIds = new Set(friends.map(f => f.id))

  return (
    <div style={SEC}>
      <h2 style={{ fontFamily:"'Playfair Display',serif", fontSize:28, margin:'0 0 8px' }}>Friends</h2>
      <p style={{ color:'var(--text-dim)', margin:'0 0 32px' }}>Find readers by username or display name and compete together.</p>

      {friends.length > 0 && (
        <div style={{ marginBottom:40 }}>
          <div style={{ fontSize:11, textTransform:'uppercase', letterSpacing:2, color:'var(--text-faint)', marginBottom:16 }}>Your Friends</div>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(260px,1fr))', gap:14 }}>
            {friends.map(u => (
              <Card key={u.id}>
                <div style={{ display:'flex', gap:12, alignItems:'center' }}>
                  <Avi e={u.avatar || '📚'} size={44} />
                  <div style={{ flex:1 }}>
                    <div style={{ fontWeight:700 }}>{u.display_name}</div>
                    <div style={{ color:'var(--text-faint)', fontSize:12 }}>@{u.username}</div>
                  </div>
                  <Btn variant='outline' onClick={() => setViewingBooks(u)} style={{ flexShrink:0, fontSize:12, padding:'6px 12px' }}>View books</Btn>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      <div style={{ fontSize:11, textTransform:'uppercase', letterSpacing:2, color:'var(--text-faint)', marginBottom:16 }}>Find Readers</div>
      <div style={{ display:'flex', gap:8, marginBottom:20 }}>
        <input style={{ ...IS, flex:1, width:'auto' }} placeholder="Search by name or username…"
          value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && searchUsers()} />
        <Btn onClick={searchUsers} disabled={searching} style={{ flexShrink:0, whiteSpace:'nowrap' }}>
          {searching ? 'Searching…' : 'Search'}
        </Btn>
      </div>

      <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
        {searchResults.filter(u => !friendIds.has(u.id)).map(u => (
          <Card key={u.id} style={{ display:'flex', alignItems:'center', gap:14 }}>
            <Avi e={u.avatar || '📚'} size={44} />
            <div style={{ flex:1 }}>
              <div style={{ fontWeight:700 }}>{u.display_name}</div>
              <div style={{ color:'var(--text-faint)', fontSize:12 }}>@{u.username}</div>
            </div>
            <Btn variant='outline' onClick={() => addFriend(u.id)}>+ Add</Btn>
          </Card>
        ))}
      </div>

      {viewingBooks && <FriendProfileModal friend={viewingBooks} onClose={() => setViewingBooks(null)} />}
    </div>
  )
}

// ── ThemePicker ───────────────────────────────────────────────────────────────
function ThemePicker() {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(getSavedTheme)
  const [pos, setPos] = useState({ top: 0, right: 0 })
  const btnRef = useRef(null)
  const dropRef = useRef(null)

  useEffect(() => {
    const handler = (e) => {
      if (btnRef.current && !btnRef.current.contains(e.target) &&
          dropRef.current && !dropRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const toggle = () => {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect()
      setPos({ top: r.bottom + 8, right: window.innerWidth - r.right })
    }
    setOpen(o => !o)
  }

  const pick = (key) => {
    applyTheme(key)
    setActive(key)
    setOpen(false)
  }

  return (
    <>
      <button ref={btnRef} onClick={toggle} title="Change theme"
        style={{ background:'var(--input-bg)', border:'1px solid var(--card-border)', color:'var(--text-sub)', borderRadius:8, padding:'6px 10px', cursor:'pointer', fontSize:16, display:'flex', alignItems:'center', gap:6, fontFamily:'inherit', flexShrink:0 }}>
        🎨 <span style={{ fontSize:12, fontWeight:600 }}>{THEMES[active]?.label}</span>
      </button>
      {open && (
        <div ref={dropRef} style={{ position:'fixed', top:pos.top, right:pos.right, background:'var(--bg-nav)', border:'1px solid var(--card-border)', borderRadius:14, padding:10, zIndex:9999, display:'flex', flexDirection:'column', gap:6, minWidth:160, boxShadow:'0 8px 32px rgba(0,0,0,0.4)', backdropFilter:'blur(20px)' }}>
          {Object.entries(THEMES).map(([key, theme]) => (
            <button key={key} onClick={() => pick(key)}
              style={{ display:'flex', alignItems:'center', gap:10, background:active===key?'var(--primary-bg)':'transparent', border:'1px solid '+(active===key?'var(--primary-border)':'transparent'), borderRadius:8, padding:'8px 12px', cursor:'pointer', fontFamily:'inherit', textAlign:'left', width:'100%' }}>
              <div style={{ display:'flex', gap:3, flexShrink:0 }}>
                {theme.preview.map((c, i) => (
                  <div key={i} style={{ width:14, height:14, borderRadius:'50%', background:c, border:'1px solid rgba(255,255,255,0.15)' }} />
                ))}
              </div>
              <span style={{ fontSize:13, fontWeight:active===key?700:500, color:active===key?'var(--primary-light)':'var(--text-sub)' }}>{theme.label}</span>
              {active===key && <span style={{ marginLeft:'auto', color:'var(--primary-light)', fontSize:12 }}>✓</span>}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

// ── Goals ─────────────────────────────────────────────────────────────────────
function Goals({ profile, books, onGoalUpdate }) {
  const [editing, setEditing] = useState(false)
  const [goalInput, setGoalInput] = useState(profile.books_goal || '')
  const [saving, setSaving] = useState(false)

  const currentYear = new Date().getFullYear()
  const goal = profile.books_goal || 0

  const byYear = {}
  for (const book of books) {
    if (!book.date_read) continue
    const y = new Date(book.date_read).getFullYear()
    byYear[y] = (byYear[y] || 0) + 1
  }
  const thisYearCount = byYear[currentYear] || 0
  const pct = goal > 0 ? Math.min(thisYearCount / goal, 1) : 0
  const pastYears = Object.entries(byYear).filter(([y]) => parseInt(y) < currentYear).sort((a, b) => b[0] - a[0])

  const saveGoal = async () => {
    setSaving(true)
    await supabase.from('profiles').update({ books_goal: parseInt(goalInput) || null }).eq('id', profile.id)
    await onGoalUpdate()
    setSaving(false)
    setEditing(false)
  }

  // SVG donut chart
  const r = 70, sz = 180, cx = 90, cy = 90
  const circ = 2 * Math.PI * r
  const dash = pct * circ

  return (
    <div style={SEC}>
      <h2 style={{ fontFamily:"'Playfair Display',serif", fontSize:28, margin:'0 0 8px' }}>Reading Goals</h2>
      <p style={{ color:'var(--text-dim)', margin:'0 0 32px' }}>Set a yearly target and track your progress. Books need a date read to count.</p>

      {/* Goal setter */}
      <Card style={{ marginBottom:24 }}>
        <div style={{ fontSize:11, textTransform:'uppercase', letterSpacing:2, color:'var(--text-faint)', marginBottom:8 }}>{currentYear} Goal</div>
        {editing ? (
          <div style={{ display:'flex', gap:8, alignItems:'center' }}>
            <input type='number' min={1} max={999} style={{ ...IS, width:100 }}
              value={goalInput} onChange={e => setGoalInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && saveGoal()} autoFocus />
            <span style={{ color:'var(--text-dim)', fontSize:14 }}>books</span>
            <Btn onClick={saveGoal} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Btn>
            <Btn variant='ghost' onClick={() => { setEditing(false); setGoalInput(profile.books_goal || '') }}>Cancel</Btn>
          </div>
        ) : (
          <div style={{ display:'flex', alignItems:'center', gap:14 }}>
            <span style={{ fontFamily:"'Playfair Display',serif", fontSize:34, fontWeight:800 }}>
              {goal ? goal + ' books' : 'No goal set'}
            </span>
            <Btn variant='outline' onClick={() => setEditing(true)} style={{ fontSize:12, padding:'6px 14px' }}>
              {goal ? 'Edit' : 'Set Goal'}
            </Btn>
          </div>
        )}
      </Card>

      {/* Donut chart + progress */}
      {goal > 0 && (
        <Card style={{ marginBottom:24, display:'flex', gap:40, alignItems:'center', flexWrap:'wrap' }}>
          <svg width={sz} height={sz} style={{ flexShrink:0 }}>
            <defs>
              <linearGradient id="goalGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#7c3aed" />
                <stop offset="100%" stopColor="#c4b5fd" />
              </linearGradient>
            </defs>
            <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={20} />
            {dash > 0 && (
              <circle cx={cx} cy={cy} r={r} fill="none" stroke="url(#goalGrad)" strokeWidth={20}
                strokeDasharray={`${dash} ${circ - dash}`} strokeLinecap="round"
                transform={`rotate(-90 ${cx} ${cy})`} style={{ transition:'stroke-dasharray 0.8s' }} />
            )}
            <text x={cx} y={cy - 8} textAnchor="middle" fill="#fff" fontSize={30} fontWeight={800} fontFamily="'Playfair Display',serif">{thisYearCount}</text>
            <text x={cx} y={cy + 16} textAnchor="middle" fill="#666" fontSize={13} fontFamily="sans-serif">of {goal}</text>
          </svg>
          <div>
            <div style={{ fontSize:11, textTransform:'uppercase', letterSpacing:2, color:'var(--text-faint)', marginBottom:8 }}>{currentYear} Progress</div>
            <div style={{ fontFamily:"'Playfair Display',serif", fontSize:40, fontWeight:800, marginBottom:4 }}>{Math.round(pct * 100)}%</div>
            <div style={{ color:'var(--text-sub)', marginBottom:12 }}>{thisYearCount} of {goal} books read this year</div>
            {thisYearCount >= goal
              ? <div style={{ color:'var(--green)', fontWeight:700, fontSize:15 }}>🎉 Goal reached!</div>
              : <div style={{ color:'var(--primary-muted)', fontSize:14 }}>{goal - thisYearCount} more to go</div>
            }
          </div>
        </Card>
      )}

      {/* Past years */}
      {pastYears.length > 0 && (
        <Card>
          <h3 style={{ margin:'0 0 20px', fontFamily:"'Playfair Display',serif", fontSize:18 }}>Past Years</h3>
          {pastYears.map(([year, count]) => (
            <div key={year} style={{ display:'flex', alignItems:'center', gap:14, padding:'12px 0', borderBottom:'1px solid rgba(255,255,255,0.05)' }}>
              <span style={{ color:'var(--text-faint)', fontWeight:700, fontSize:14, width:44, flexShrink:0 }}>{year}</span>
              <div style={{ flex:1, height:8, background:'var(--input-bg)', borderRadius:4, overflow:'hidden' }}>
                <div style={{ height:'100%', borderRadius:4, background:'var(--grad-progress)', width:goal ? Math.min(count / goal * 100, 100) + '%' : '30%', transition:'width 0.8s' }} />
              </div>
              <span style={{ color:'var(--primary-light)', fontWeight:700, fontSize:14, width:64, textAlign:'right', flexShrink:0 }}>{count} {count === 1 ? 'book' : 'books'}</span>
              {goal > 0 && (
                <span style={{ color:count >= goal ? 'var(--green)' : 'var(--text-faint)', fontSize:12, width:36, textAlign:'right', flexShrink:0 }}>
                  {count >= goal ? '✓' : Math.round(count / goal * 100) + '%'}
                </span>
              )}
            </div>
          ))}
        </Card>
      )}

      {!goal && pastYears.length === 0 && (
        <Card style={{ textAlign:'center', padding:'48px 40px' }}>
          <div style={{ fontSize:52, marginBottom:16 }}>🎯</div>
          <h3 style={{ fontFamily:"'Playfair Display',serif", margin:'0 0 8px' }}>Set your first goal</h3>
          <p style={{ color:'var(--text-dim)', marginBottom:0 }}>Track how many books you want to read each year. Use the 📅 date on each book to count toward your yearly total.</p>
        </Card>
      )}
    </div>
  )
}

// ── Main Dashboard ────────────────────────────────────────────────────────────
export default function Dashboard({ session }) {
  const [view, setView] = useState('dashboard')
  const [profile, setProfile] = useState(null)
  const [books, setBooks] = useState([])
  const [leaderboard, setLeaderboard] = useState([])
  const [friendBoard, setFriendBoard] = useState([])
  const [sort, setSort] = useState('wordsRead')
  const [toast, setToast] = useState(null)
  const [loading, setLoading] = useState(true)

  const showToast = useCallback(msg => { setToast(msg); setTimeout(() => setToast(null), 3000) }, [])

  useEffect(() => { loadAll() }, [])

  const loadAll = async () => {
    setLoading(true)
    await Promise.all([loadProfile(), loadBooks(), loadLeaderboard()])
    setLoading(false)
  }

  const loadProfile = async () => {
    const { data } = await supabase.from('profiles').select('*').eq('id', session.user.id).single()
    if (data) setProfile(data)
  }

  const loadBooks = async () => {
    const { data } = await supabase.from('user_books').select('*').eq('user_id', session.user.id).order('added_at', { ascending: false })
    if (data) setBooks(data)
  }

  const loadLeaderboard = async () => {
    // Load all profiles with their books for stats
    const { data: profiles } = await supabase.from('profiles').select('*')
    const { data: allBooks } = await supabase.from('user_books').select('*')
    const { data: friendships } = await supabase.from('friendships').select('friend_id').eq('user_id', session.user.id)

    if (!profiles || !allBooks) return

    const friendIds = new Set((friendships || []).map(f => f.friend_id))

    const stats = profiles.map(p => {
      const pBooks = allBooks.filter(b => b.user_id === p.id)
      const genres = {}
      let wordsRead = 0
      for (const b of pBooks) {
        wordsRead += b.words
        genres[b.genre] = (genres[b.genre] || 0) + 1
      }
      return { ...p, wordsRead, booksRead: pBooks.length, genres, isFriend: friendIds.has(p.id), isMe: p.id === session.user.id }
    })

    setLeaderboard(stats.sort((a, b) => b.wordsRead - a.wordsRead))
    const myStats = stats.find(s => s.isMe)
    setFriendBoard(stats.filter(s => s.isMe || s.isFriend).sort((a, b) => b.wordsRead - a.wordsRead))
    if (myStats) setProfile(prev => ({ ...prev, ...myStats }))
  }

  const removeBook = async (bookId, bookTitle) => {
    const { error } = await supabase.from('user_books').delete().eq('id', bookId).eq('user_id', session.user.id)
    if (error) { showToast('❌ Error removing book'); return }
    showToast('🗑️ "' + bookTitle + '" removed')
    loadAll()
  }

  const updateDateRead = async (bookId, date) => {
    const { error } = await supabase.from('user_books').update({ date_read: date || null }).eq('id', bookId).eq('user_id', session.user.id)
    if (error) { showToast('❌ Error updating date'); return }
    showToast('📅 Date updated!')
    loadBooks()
  }

  const signOut = () => supabase.auth.signOut()

  if (loading || !profile) {
    return (
      <div style={{ minHeight:'100vh', background:'var(--bg)', display:'flex', alignItems:'center', justifyContent:'center', color:'var(--text-dim)', fontFamily:"'DM Sans',sans-serif" }}>
        <div style={{ textAlign:'center' }}>
          <div style={{ fontSize:48, marginBottom:16 }}>📚</div>
          <div>Loading your library…</div>
        </div>
      </div>
    )
  }

  const wordsRead = books.reduce((sum, b) => sum + b.words, 0)
  const genres = books.reduce((acc, b) => { acc[b.genre] = (acc[b.genre] || 0) + 1; return acc }, {})
  const level = calcLevel(wordsRead)
  const dv = calcDiversity(genres)
  const lvIdx = READING_LEVELS.indexOf(level)
  const genreEntries = Object.entries(genres).sort((a, b) => b[1] - a[1])
  const maxG = Math.max(...genreEntries.map(([, v]) => v), 1)

  const getSortVal = (u) => sort === 'wordsRead' ? fmt(u.wordsRead) : sort === 'booksRead' ? u.booksRead + ' books' : calcDiversity(u.genres) + '%'

  const NAV = [
    { key:'dashboard', label:'Dashboard' },
    { key:'goals', label:'Goals' },
    { key:'log', label:'Log Book' },
    { key:'leaderboard', label:'Leaderboard' },
    { key:'friends', label:'Friends' },
    { key:'stats', label:'My Stats' },
  ]

  function SC({ label, value, sub, accent }) {
    return (
      <div style={{ background:'var(--bg-card-hi)', border:'1px solid '+(accent||'var(--card-border-hi)'), borderRadius:16, padding:'20px 24px', display:'flex', flexDirection:'column', gap:4, position:'relative', overflow:'hidden' }}>
        <div style={{ position:'absolute', top:0, right:0, width:70, height:70, background:accent||'var(--primary)', borderRadius:'50%', filter:'blur(24px)', opacity:0.18, pointerEvents:'none' }} />
        <span style={{ fontSize:11, textTransform:'uppercase', letterSpacing:2, color:'var(--text-sub)' }}>{label}</span>
        <span style={{ fontSize:32, fontWeight:800, color:'#fff', fontFamily:"'Playfair Display',serif", lineHeight:1.1 }}>{value}</span>
        {sub && <span style={{ fontSize:12, color:'var(--text-dim)' }}>{sub}</span>}
      </div>
    )
  }

  function Row({ u, i }) {
    return (
      <div style={{ display:'flex', alignItems:'center', gap:12, borderBottom:'1px solid rgba(255,255,255,0.05)', background:u.isMe?'var(--primary-bg-row)':'transparent', margin:'0 -24px', padding:'14px 24px' }}>
        <div style={{ width:32, textAlign:'center' }}><Medal rank={i+1} /></div>
        <Avi e={u.avatar||'📚'} size={36} />
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontWeight:u.isMe?700:500, fontSize:14 }}>{u.display_name}{u.isMe && <span style={{ color:'var(--primary)', fontSize:11, marginLeft:6 }}>YOU</span>}</div>
          <div style={{ color:'var(--text-faint)', fontSize:11 }}>@{u.username}</div>
        </div>
        <div style={{ textAlign:'right' }}>
          <div style={{ fontWeight:700, color:'var(--primary-light)', fontSize:15 }}>{getSortVal(u)}</div>
          <div style={{ fontSize:11, color:'var(--text-ghost)' }}>{calcLevel(u.wordsRead)}</div>
        </div>
      </div>
    )
  }

  const DashboardView = (
    <div style={SEC}>
      <div style={{ display:'flex', alignItems:'center', gap:16, marginBottom:32 }}>
        <Avi e={profile.avatar||'📚'} size={56} />
        <div>
          <h1 style={{ margin:0, fontFamily:"'Playfair Display',serif", fontSize:28, fontWeight:900 }}>{profile.display_name}</h1>
          <p style={{ margin:0, color:'var(--text-dim)', fontSize:14 }}>@{profile.username} · <span style={{ color:'var(--primary-muted)' }}>{level}</span></p>
        </div>
      </div>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(200px,1fr))', gap:16, marginBottom:32 }}>
        <SC label="Words Read" value={fmt(wordsRead)} sub="lifetime" accent="var(--primary)" />
        <SC label="Books Read" value={books.length} sub="completed" accent="var(--blue)" />
        <SC label="Genre Diversity" value={dv+'%'} sub={Object.keys(genres).length+' genres'} accent="var(--amber)" />
        <SC label="Reading Level" value={level.split(' ')[0]} sub={level.includes(' ')?level.split(' ').slice(1).join(' '):''} accent="var(--green)" />
      </div>
      {books.length === 0 ? (
        <Card style={{ textAlign:'center', padding:'60px 40px' }}>
          <div style={{ fontSize:64, marginBottom:16 }}>📖</div>
          <h2 style={{ fontFamily:"'Playfair Display',serif", margin:'0 0 8px' }}>Start Your Journey</h2>
          <p style={{ color:'var(--text-dim)', marginBottom:24 }}>Log your first book to track stats and compete with friends.</p>
          <Btn onClick={() => setView('log')}>Log a Book</Btn>
        </Card>
      ) : (
        <Card>
          <h3 style={{ margin:'0 0 20px', fontFamily:"'Playfair Display',serif", fontSize:18 }}>Recently Read</h3>
          {books.slice(0, 5).map((book, i) => (
            <div key={book.id} style={{ display:'flex', gap:14, alignItems:'center', padding:'12px 0', borderBottom:'1px solid rgba(255,255,255,0.05)' }}>
              <div style={{ width:40, height:56, borderRadius:6, background:'var(--grad-book)', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', fontSize:20 }}>📖</div>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontWeight:700, fontSize:14, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{book.title}</div>
                <div style={{ color:'var(--text-dim)', fontSize:12 }}>{book.author}</div>
              </div>
              <div style={{ display:'flex', flexDirection:'column', alignItems:'flex-end', gap:6, flexShrink:0 }}>
                <div style={{ color:'var(--primary-muted)', fontWeight:700, fontSize:13 }}>{fmt(book.words)} words</div>
                <Tag purple>{book.genre}</Tag>
                <button onClick={() => removeBook(book.id, book.title)} style={{ background:'none', border:'none', color:'var(--text-ghost)', cursor:'pointer', fontSize:11, padding:0, fontFamily:'inherit' }}>🗑 Remove</button>
              </div>
            </div>
          ))}
        </Card>
      )}
      {friendBoard.length > 1 && (
        <Card style={{ marginTop:24 }}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
            <h3 style={{ margin:0, fontFamily:"'Playfair Display',serif", fontSize:18 }}>Friends Activity</h3>
            <Btn variant='ghost' onClick={() => setView('leaderboard')}>Full Leaderboard →</Btn>
          </div>
          {friendBoard.slice(0, 4).map((u, i) => (
            <div key={u.id} style={{ display:'flex', alignItems:'center', gap:12, padding:'8px 0' }}>
              <Medal rank={i+1} /><Avi e={u.avatar||'📚'} size={32} />
              <span style={{ flex:1, fontWeight:u.isMe?700:500 }}>{u.display_name}{u.isMe?' (you)':''}</span>
              <span style={{ color:'var(--primary-muted)', fontWeight:700 }}>{fmt(u.wordsRead)}</span>
            </div>
          ))}
        </Card>
      )}
    </div>
  )

  const LeaderboardView = (
    <div style={SEC}>
      <h2 style={{ fontFamily:"'Playfair Display',serif", fontSize:28, margin:'0 0 8px' }}>Leaderboards</h2>
      <p style={{ color:'var(--text-dim)', margin:'0 0 24px' }}>See how you stack up against friends and the world.</p>
      <div style={{ display:'flex', gap:8, marginBottom:32, flexWrap:'wrap', alignItems:'center' }}>
        <span style={{ color:'var(--text-faint)', fontSize:13, marginRight:4 }}>Rank by:</span>
        {[{key:'wordsRead',label:'Words Read'},{key:'booksRead',label:'Books'},{key:'diversity',label:'Genre Diversity'}].map(o => (
          <Btn key={o.key} variant={sort===o.key?'primary':'ghost'} onClick={() => setSort(o.key)} style={{ padding:'8px 16px', fontSize:12 }}>{o.label}</Btn>
        ))}
      </div>
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:24 }}>
        <Card>
          <h3 style={{ margin:'0 0 20px', fontFamily:"'Playfair Display',serif", fontSize:18 }}>🤝 Friends</h3>
          {friendBoard.length <= 1
            ? <div style={{ textAlign:'center', padding:'30px 0', color:'var(--text-faint)' }}><div style={{ fontSize:32, marginBottom:8 }}>👥</div>Add friends to compete!</div>
            : friendBoard.sort((a,b) => sort==='wordsRead'?b.wordsRead-a.wordsRead:sort==='booksRead'?b.booksRead-a.booksRead:calcDiversity(b.genres)-calcDiversity(a.genres)).map((u, i) => <Row key={u.id} u={u} i={i} />)
          }
        </Card>
        <Card>
          <h3 style={{ margin:'0 0 20px', fontFamily:"'Playfair Display',serif", fontSize:18 }}>🌍 Global</h3>
          {leaderboard.sort((a,b) => sort==='wordsRead'?b.wordsRead-a.wordsRead:sort==='booksRead'?b.booksRead-a.booksRead:calcDiversity(b.genres)-calcDiversity(a.genres)).map((u, i) => <Row key={u.id} u={u} i={i} />)}
        </Card>
      </div>
    </div>
  )

  const StatsView = (
    <div style={SEC}>
      <h2 style={{ fontFamily:"'Playfair Display',serif", fontSize:28, margin:'0 0 8px' }}>Your Stats</h2>
      <p style={{ color:'var(--text-dim)', margin:'0 0 32px' }}>Your reading profile and achievements.</p>
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:24, marginBottom:24 }}>
        <Card>
          <h3 style={{ margin:'0 0 20px', fontFamily:"'Playfair Display',serif", fontSize:18 }}>Reading Level</h3>
          {READING_LEVELS.map((lvl, i) => (
            <div key={lvl} style={{ display:'flex', alignItems:'center', gap:12, padding:'10px 0', borderBottom:i<READING_LEVELS.length-1?'1px solid rgba(255,255,255,0.04)':'none' }}>
              <div style={{ width:8, height:8, borderRadius:'50%', background:i===lvIdx?'var(--primary-light)':i<lvIdx?'var(--primary-2)':'#222' }} />
              <span style={{ fontWeight:i===lvIdx?800:400, color:i===lvIdx?'var(--primary-light)':i<lvIdx?'var(--text-dim)':'var(--text-disabled)', fontSize:i===lvIdx?15:13 }}>{lvl}</span>
              {i===lvIdx && <span style={{ marginLeft:'auto', background:'var(--primary-bg-strong)', color:'var(--primary-light)', borderRadius:6, padding:'2px 10px', fontSize:11, fontWeight:700 }}>CURRENT</span>}
            </div>
          ))}
        </Card>
        <Card>
          <h3 style={{ margin:'0 0 20px', fontFamily:"'Playfair Display',serif", fontSize:18 }}>Genre Breakdown</h3>
          {genreEntries.length === 0
            ? <div style={{ textAlign:'center', padding:'30px 0', color:'var(--text-faint)' }}>Log books to see genre stats</div>
            : genreEntries.map(([g, c]) => (
              <div key={g} style={{ marginBottom:10 }}>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, marginBottom:4 }}><span>{g}</span><span style={{ color:'var(--text-dim)' }}>{c} {c===1?'book':'books'}</span></div>
                <div style={{ height:6, background:'var(--input-bg)', borderRadius:3, overflow:'hidden' }}>
                  <div style={{ height:'100%', borderRadius:3, background:'var(--grad-progress)', width:(c/maxG*100)+'%' }} />
                </div>
              </div>
            ))
          }
          {genreEntries.length > 0 && (
            <div style={{ marginTop:16, paddingTop:16, borderTop:'1px solid rgba(255,255,255,0.06)', display:'flex', justifyContent:'space-between' }}>
              <span style={{ color:'var(--text-dim)', fontSize:13 }}>Diversity score</span>
              <span style={{ color:'var(--primary-light)', fontWeight:700 }}>{dv}%</span>
            </div>
          )}
        </Card>
      </div>
      <Card style={{ marginBottom:24 }}>
        <h3 style={{ margin:'0 0 20px', fontFamily:"'Playfair Display',serif", fontSize:18 }}>All Books</h3>
        {books.length === 0
          ? <div style={{ textAlign:'center', padding:'20px 0', color:'var(--text-faint)' }}>No books logged yet.</div>
          : books.map(book => <BookRow key={book.id} book={book} onRemove={removeBook} onDateChange={updateDateRead} />)
        }
      </Card>

      <Card>
        <h3 style={{ margin:'0 0 20px', fontFamily:"'Playfair Display',serif", fontSize:18 }}>Achievements</h3>
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(160px,1fr))', gap:12 }}>
          {[
            { icon:'📖', label:'First Book', earned:books.length>=1 },
            { icon:'📚', label:'Bookworm', earned:books.length>=5 },
            { icon:'🏆', label:'Century Club', earned:books.length>=10 },
            { icon:'🌍', label:'Genre Explorer', earned:Object.keys(genres).length>=5 },
            { icon:'🎭', label:'Genre Master', earned:Object.keys(genres).length>=10 },
            { icon:'💎', label:'Million Words', earned:wordsRead>=1e6 },
          ].map(a => (
            <div key={a.label} style={{ background:a.earned?'var(--primary-bg)':'var(--bg-card)', border:'1px solid '+(a.earned?'var(--primary-border)':'var(--border-divider)'), borderRadius:12, padding:'16px 14px', textAlign:'center', opacity:a.earned?1:0.4 }}>
              <div style={{ fontSize:28, marginBottom:8 }}>{a.icon}</div>
              <div style={{ fontSize:12, fontWeight:700, color:a.earned?'var(--primary-light)':'var(--text-faint)' }}>{a.label}</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )

  return (
    <>
      <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;900&family=DM+Sans:wght@400;500;700&display=swap" rel="stylesheet" />
      <div style={{ minHeight:'100vh', background:'var(--bg)', color:'var(--text)', fontFamily:"'DM Sans',sans-serif", display:'flex', flexDirection:'column' }}>
        <nav style={{ background:'var(--bg-nav)', backdropFilter:'blur(20px)', borderBottom:'1px solid rgba(255,255,255,0.06)', padding:'0 24px', display:'flex', alignItems:'center', position:'sticky', top:0, zIndex:100 }}>
          <div style={{ display:'flex', alignItems:'center', gap:8, marginRight:24, padding:'18px 0', flexShrink:0 }}>
            <span style={{ fontSize:20 }}>📚</span>
            <span style={{ fontFamily:"'Playfair Display',serif", fontWeight:900, fontSize:18, color:'var(--primary-light)' }}>PageRace</span>
          </div>
          {NAV.map(n => (
            <div key={n.key} onClick={() => setView(n.key)} style={{ padding:'18px 14px', cursor:'pointer', fontSize:13, fontWeight:view===n.key?700:500, color:view===n.key?'var(--primary-light)':'var(--text-dim)', borderBottom:view===n.key?'2px solid #c4b5fd':'2px solid transparent', transition:'all 0.2s', letterSpacing:0.5, textTransform:'uppercase', whiteSpace:'nowrap', flexShrink:0 }}>
              {n.label}
            </div>
          ))}
          <div style={{ marginLeft:'auto', display:'flex', alignItems:'center', gap:10, flexShrink:0, paddingLeft:16 }}>
            <ThemePicker />
            <Avi e={profile.avatar||'📚'} size={32} />
            <span style={{ fontSize:13, color:'var(--text-sub)' }}>{profile.display_name}</span>
            <button onClick={signOut} style={{ background:'var(--input-bg)', border:'none', color:'var(--text-dim)', borderRadius:8, padding:'6px 12px', cursor:'pointer', fontSize:12, fontFamily:'inherit' }}>Sign out</button>
          </div>
        </nav>

        <div style={{ background:'var(--grad-hero)', borderBottom:'1px solid var(--hero-border)', padding:'10px 24px', display:'flex', alignItems:'center', gap:16 }}>
          <span style={{ color:'var(--primary-muted)', fontSize:12, fontWeight:700, letterSpacing:1, textTransform:'uppercase', flexShrink:0 }}>{level}</span>
          <div style={{ flex:1, height:4, background:'var(--input-bg)', borderRadius:2 }}>
            <div style={{ height:'100%', borderRadius:2, background:'var(--grad-progress-2)', width:Math.min(wordsRead/5000, 100)+'%', transition:'width 0.8s' }} />
          </div>
          <span style={{ color:'var(--text-faint)', fontSize:12, flexShrink:0 }}>{fmt(wordsRead)} / 500K words</span>
        </div>

        <div style={{ flex:1 }}>
          {view === 'dashboard' && DashboardView}
          {view === 'goals' && <Goals profile={profile} books={books} onGoalUpdate={loadProfile} />}
          {view === 'log' && <LogBook profile={{ id: session.user.id }} onBookAdded={loadAll} showToast={showToast} existingTitles={new Set(books.map(b => b.title.toLowerCase()))} />}
          {view === 'leaderboard' && LeaderboardView}
          {view === 'friends' && <Friends profile={{ id: session.user.id }} showToast={showToast} />}
          {view === 'stats' && StatsView}
        </div>

        {toast && (
          <div style={{ position:'fixed', bottom:32, left:'50%', transform:'translateX(-50%)', background:'var(--toast-bg)', border:'1px solid var(--primary-border)', borderRadius:12, padding:'14px 24px', color:'#fff', boxShadow:'0 8px 32px rgba(0,0,0,0.5)', zIndex:1000, fontSize:14, fontWeight:600, whiteSpace:'nowrap' }}>
            {toast}
          </div>
        )}
      </div>
    </>
  )
}