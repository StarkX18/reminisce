import { useState, useEffect } from 'react'
import VideoCard from './components/VideoCard.jsx'
import HighlightCard from './components/HighlightCard.jsx'

export default function App() {
  const [activeTab, setActiveTab] = useState('videos')
  const [videos, setVideos] = useState([])
  const [pages, setPages] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState('')

  async function load() {
    try {
      const [tagsRes, hlRes] = await Promise.all([
        fetch('/tags'),
        fetch('/highlights'),
      ])
      if (!tagsRes.ok || !hlRes.ok) throw new Error('Server error')
      setVideos(await tagsRes.json())
      setPages(await hlRes.json())
      setError(null)
    } catch {
      setError("Cannot reach server. Make sure it's running on port 3333.")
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

  async function deleteHighlight(id) {
    await fetch(`/highlights/${id}`, { method: 'DELETE' })
    setPages(prev =>
      prev
        .map(p => ({ ...p, highlights: p.highlights.filter(h => h.id !== id) }))
        .filter(p => p.highlights.length > 0)
    )
  }

  function updateHighlight(id, note) {
    setPages(prev =>
      prev.map(p => ({
        ...p,
        highlights: p.highlights.map(h => h.id === id ? { ...h, note } : h),
      }))
    )
  }

  const q = query.toLowerCase()

  const filteredVideos = q
    ? videos.filter(v =>
        v.video_title?.toLowerCase().includes(q) ||
        v.tags.some(t => t.note?.toLowerCase().includes(q))
      )
    : videos

  const filteredPages = q
    ? pages.filter(p =>
        p.page_title?.toLowerCase().includes(q) ||
        p.highlights.some(h =>
          h.selected_text?.toLowerCase().includes(q) ||
          h.note?.toLowerCase().includes(q)
        )
      )
    : pages

  const totalTags = videos.reduce((n, v) => n + v.tags.length, 0)
  const totalHighlights = pages.reduce((n, p) => n + p.highlights.length, 0)

  return (
    <div className="app">
      <div className="header">
        <h1>Video Tagger</h1>
        <p>Your private library of tagged moments and highlights</p>
      </div>

      <div className="tabs">
        <button
          className={`tab ${activeTab === 'videos' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('videos')}
        >
          Videos
          {totalTags > 0 && <span className="tab-count">{totalTags}</span>}
        </button>
        <button
          className={`tab ${activeTab === 'highlights' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('highlights')}
        >
          Highlights
          {totalHighlights > 0 && <span className="tab-count">{totalHighlights}</span>}
        </button>
      </div>

      {!loading && !error && (
        <div className="controls">
          <input
            className="search"
            placeholder={activeTab === 'videos' ? 'Search videos or notes…' : 'Search highlights or notes…'}
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <span className="count">
            {activeTab === 'videos'
              ? `${totalTags} tag${totalTags !== 1 ? 's' : ''} across ${videos.length} video${videos.length !== 1 ? 's' : ''}`
              : `${totalHighlights} highlight${totalHighlights !== 1 ? 's' : ''} across ${pages.length} page${pages.length !== 1 ? 's' : ''}`
            }
          </span>
        </div>
      )}

      {loading && <div className="empty"><p>Loading…</p></div>}
      {error && <div className="empty"><p style={{ color: '#e05a5a' }}>{error}</p></div>}

      {!loading && !error && activeTab === 'videos' && (
        filteredVideos.length === 0
          ? <div className="empty"><p>{query ? 'No results.' : 'No tags yet. Press ⌘⇧S on any video to start.'}</p></div>
          : <div className="video-list">
              {filteredVideos.map(video => (
                <VideoCard key={video.video_url} video={video} onDelete={deleteTag} onUpdate={updateTag} />
              ))}
            </div>
      )}

      {!loading && !error && activeTab === 'highlights' && (
        filteredPages.length === 0
          ? <div className="empty"><p>{query ? 'No results.' : 'No highlights yet. Select text and press ⌘⇧H to start.'}</p></div>
          : <div className="video-list">
              {filteredPages.map(page => (
                <HighlightCard key={page.page_url} page={page} onDelete={deleteHighlight} onUpdate={updateHighlight} />
              ))}
            </div>
      )}
    </div>
  )
}
