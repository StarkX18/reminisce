import { useState } from 'react'
import TagItem from './TagItem.jsx'

const PLATFORM_EMOJI = {
  youtube: 'YT',
  netflix: 'NF',
  twitch: 'TV',
  vimeo: 'VI',
  other: '▶',
}

export default function VideoCard({ video, onDelete, onUpdate }) {
  const [open, setOpen] = useState(false)

  const sorted = [...video.tags].sort((a, b) => a.timestamp_seconds - b.timestamp_seconds)

  return (
    <div className="video-card">
      <div className="video-header" onClick={() => setOpen(o => !o)}>
        <div className="thumb-wrap">
          {video.thumbnail_url
            ? <img src={video.thumbnail_url} alt="" loading="lazy" />
            : <div className="thumb-placeholder">▶</div>}
        </div>

        <div className="video-meta">
          <div className="video-title" title={video.video_title}>
            {video.video_title || video.video_url}
          </div>
          <div className="video-sub">
            <span className="platform-badge">
              {PLATFORM_EMOJI[video.platform] ?? '▶'} {video.platform}
            </span>
            <span className="tag-count">
              {video.tags.length} tag{video.tags.length !== 1 ? 's' : ''}
            </span>
          </div>
        </div>

        <span className={`chevron ${open ? 'open' : ''}`}>▶</span>
      </div>

      {open && (
        <div className="tags-list">
          {sorted.map(tag => (
            <TagItem
              key={tag.id}
              tag={tag}
              videoUrl={video.video_url}
              onDelete={() => onDelete(tag.id)}
              onUpdate={onUpdate}
            />
          ))}
        </div>
      )}
    </div>
  )
}
