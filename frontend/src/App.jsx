import { useState, useEffect } from 'react'
import VideoCard from './components/VideoCard.jsx'

export default function App() {
  const [videos, setVideos] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState('')

  async function load() {
    try {
      const res = await fetch('/tags')
      if (!res.ok) throw new Error('Server error')
      setVideos(await res.json())
      setError(null)
    } catch {
      setError('Cannot reach server. Make sure it\'s running on port 3333.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  async function deleteTag(id) {
    await fetch(`/tags/${id}`, { method: 'DELETE' })
    setVideos(prev =>
      prev
        .map(v => ({ ...v, tags: v.tags.filter(t => t.id !== id) }))
        .filter(v => v.tags.length > 0)
    )
  }

  function updateTag(id, note) {
    setVideos(prev =>
      prev.map(v => ({
        ...v,
        tags: v.tags.map(t => t.id === id ? { ...t, note } : t),
      }))
    )
  }

  const filtered = query.trim()
    ? videos.filter(v =>
        v.video_title?.toLowerCase().includes(query.toLowerCase()) ||
        v.tags.some(t => t.note?.toLowerCase().includes(query.toLowerCase()))
      )
    : videos

  const totalTags = videos.reduce((n, v) => n + v.tags.length, 0)

  return (
    <div className="app">
      <div className="header">
        <h1>Video Tagger</h1>
        <p>Your private library of tagged moments</p>
      </div>

      {!loading && !error && (
        <div className="controls">
          <input
            className="search"
            placeholder="Search videos or notes…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <span className="count">
            {totalTags} tag{totalTags !== 1 ? 's' : ''} across {videos.length} video{videos.length !== 1 ? 's' : ''}
          </span>
        </div>
      )}

      {loading && <div className="empty"><p>Loading…</p></div>}

      {error && <div className="empty"><p style={{ color: '#e05a5a' }}>{error}</p></div>}

      {!loading && !error && filtered.length === 0 && (
        <div className="empty">
          <p>{query ? 'No results.' : 'No tags yet. Press ⌘⇧S on any video to start.'}</p>
        </div>
      )}

      <div className="video-list">
        {filtered.map(video => (
          <VideoCard key={video.video_url} video={video} onDelete={deleteTag} onUpdate={updateTag} />
        ))}
      </div>
    </div>
  )
}
