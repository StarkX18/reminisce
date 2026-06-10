import { useState, useRef, useEffect } from 'react'

function fmt(seconds) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

function fmtDate(iso) {
  if (!iso) return ''
  const d = new Date(iso.replace(' ', 'T') + 'Z')
  if (isNaN(d.getTime())) return ''
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `${date}, ${time}`
}

function jumpUrl(videoUrl, seconds) {
  try {
    const url = new URL(videoUrl)
    if (url.hostname.includes('youtube.com')) {
      url.searchParams.set('t', Math.floor(seconds))
      return url.toString()
    }
  } catch {}
  return videoUrl
}

export default function TagItem({ tag, videoUrl, onDelete, onUpdate }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(tag.note || '')
  const [saving, setSaving] = useState(false)
  const textareaRef = useRef(null)

  useEffect(() => {
    if (editing && textareaRef.current) {
      const el = textareaRef.current
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }
  }, [editing])

  async function save() {
    if (draft === (tag.note || '')) { setEditing(false); return }
    setSaving(true)
    try {
      await fetch(`/tags/${tag.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: draft.trim() || null }),
      })
      onUpdate(tag.id, draft.trim() || null)
    } finally {
      setSaving(false)
      setEditing(false)
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save()
    if (e.key === 'Escape') { setDraft(tag.note || ''); setEditing(false) }
  }

  return (
    <div className="tag-item">
      <a
        className="tag-ts"
        href={jumpUrl(videoUrl, tag.timestamp_seconds)}
        target="_blank"
        rel="noreferrer"
        title="Open at this timestamp"
        onClick={e => e.stopPropagation()}
      >
        {fmt(tag.timestamp_seconds)}
      </a>

      <div className="tag-body">
        {editing ? (
          <div className="tag-edit">
            <textarea
              ref={textareaRef}
              className="tag-edit-input"
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Add a note…"
              rows={Math.max(2, draft.split('\n').length)}
            />
            <div className="tag-edit-actions">
              <button className="edit-save" onClick={save} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button className="edit-cancel" onClick={() => { setDraft(tag.note || ''); setEditing(false) }}>
                Cancel
              </button>
              <span className="edit-hint">⌘↵ to save · Esc to cancel</span>
            </div>
          </div>
        ) : (
          <div
            className={`tag-note ${!tag.note ? 'empty-note' : ''}`}
            onClick={() => setEditing(true)}
            title="Click to edit"
          >
            {tag.note || 'add a note…'}
          </div>
        )}
        <div className="tag-meta">
          <span className="tag-date" title={tag.created_at ? new Date((tag.created_at + '').replace(' ', 'T') + 'Z').toLocaleString() : ''}>
            {tag.created_at ? `Added ${fmtDate(tag.created_at)}` : ''}
          </span>
          {!editing && (
            <button className="edit-btn" onClick={() => setEditing(true)} title="Edit note">
              Edit
            </button>
          )}
        </div>
      </div>

      <button className="delete-btn" onClick={onDelete} title="Delete tag">×</button>
    </div>
  )
}
