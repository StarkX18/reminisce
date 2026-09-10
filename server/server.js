const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const os = require('node:os');

const PORT = 3333;
const DB_DIR = path.join(os.homedir(), '.video-tagger');
const DB_PATH = path.join(DB_DIR, 'tags.db');
const FRONTEND = path.join(__dirname, '../frontend/dist');

fs.mkdirSync(DB_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_url TEXT NOT NULL,
    video_title TEXT,
    platform TEXT,
    thumbnail_url TEXT,
    timestamp_seconds REAL NOT NULL,
    note TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_video_url ON tags(video_url);
  CREATE TABLE IF NOT EXISTS highlights (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    page_url TEXT NOT NULL,
    page_title TEXT,
    selected_text TEXT NOT NULL,
    context_before TEXT,
    context_after TEXT,
    note TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_highlight_page_url ON highlights(page_url);
`);

const stmts = {
  all:    db.prepare(`SELECT * FROM tags ORDER BY created_at DESC, timestamp_seconds ASC`),
  insert: db.prepare(`INSERT INTO tags (video_url,video_title,platform,thumbnail_url,timestamp_seconds,note) VALUES (?,?,?,?,?,?)`),
  one:    db.prepare(`SELECT * FROM tags WHERE id = ?`),
  del:    db.prepare(`DELETE FROM tags WHERE id = ?`),
};

const MIME = {
  '.html': 'text/html', '.js': 'application/javascript',
  '.css': 'text/css',   '.svg': 'image/svg+xml',
  '.png': 'image/png',  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(body);
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404); res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

function groupByVideo(rows) {
  const map = new Map();
  for (const tag of rows) {
    if (!map.has(tag.video_url)) {
      map.set(tag.video_url, {
        video_url: tag.video_url, video_title: tag.video_title,
        platform: tag.platform, thumbnail_url: tag.thumbnail_url, tags: [],
      });
    }
    map.get(tag.video_url).tags.push(tag);
  }
  return [...map.values()];
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const method = req.method;

  // CORS preflight
  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  // GET /tags  or  GET /tags?url=...
  if (method === 'GET' && url.pathname === '/tags') {
    const filterUrl = url.searchParams.get('url');
    if (filterUrl) {
      const rows = db.prepare(
        `SELECT * FROM tags WHERE video_url = ? ORDER BY timestamp_seconds ASC`
      ).all(filterUrl);
      return json(res, 200, rows);
    }
    return json(res, 200, groupByVideo(stmts.all.all()));
  }

  // POST /tags
  if (method === 'POST' && url.pathname === '/tags') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const { video_url, video_title, platform, thumbnail_url, timestamp_seconds, note } = JSON.parse(body);
        if (!video_url || timestamp_seconds === undefined) return json(res, 400, { error: 'video_url and timestamp_seconds required' });
        const r = stmts.insert.run(video_url, video_title ?? null, platform ?? null, thumbnail_url ?? null, timestamp_seconds, note ?? null);
        json(res, 201, stmts.one.get(r.lastInsertRowid));
      } catch { json(res, 400, { error: 'Invalid JSON' }); }
    });
    return;
  }

  const tagMatch = url.pathname.match(/^\/tags\/(\d+)$/);

  // PATCH /tags/:id — update note
  if (method === 'PATCH' && tagMatch) {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const { note } = JSON.parse(body);
        db.prepare('UPDATE tags SET note = ? WHERE id = ?').run(note ?? null, tagMatch[1]);
        json(res, 200, stmts.one.get(tagMatch[1]));
      } catch { json(res, 400, { error: 'Invalid JSON' }); }
    });
    return;
  }

  // DELETE /tags/:id
  if (method === 'DELETE' && tagMatch) {
    stmts.del.run(tagMatch[1]);
    return json(res, 200, { ok: true });
  }

  // ── Highlights ──────────────────────────────────────────────────────────────

  function groupByPage(rows) {
    const map = new Map();
    for (const h of rows) {
      if (!map.has(h.page_url)) {
        map.set(h.page_url, { page_url: h.page_url, page_title: h.page_title, highlights: [] });
      }
      map.get(h.page_url).highlights.push(h);
    }
    return [...map.values()];
  }

  // GET /highlights  or  GET /highlights?url=...
  if (method === 'GET' && url.pathname === '/highlights') {
    const filterUrl = url.searchParams.get('url');
    if (filterUrl) {
      const rows = db.prepare(
        `SELECT * FROM highlights WHERE page_url = ? ORDER BY created_at ASC`
      ).all(filterUrl);
      return json(res, 200, rows);
    }
    const rows = db.prepare(`SELECT * FROM highlights ORDER BY created_at DESC`).all();
    return json(res, 200, groupByPage(rows));
  }

  // POST /highlights
  if (method === 'POST' && url.pathname === '/highlights') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const { page_url, page_title, selected_text, context_before, context_after, note } = JSON.parse(body);
        if (!page_url || !selected_text) return json(res, 400, { error: 'page_url and selected_text required' });
        const r = db.prepare(
          `INSERT INTO highlights (page_url,page_title,selected_text,context_before,context_after,note) VALUES (?,?,?,?,?,?)`
        ).run(page_url, page_title ?? null, selected_text, context_before ?? null, context_after ?? null, note ?? null);
        json(res, 201, db.prepare(`SELECT * FROM highlights WHERE id = ?`).get(r.lastInsertRowid));
      } catch { json(res, 400, { error: 'Invalid JSON' }); }
    });
    return;
  }

  const hlMatch = url.pathname.match(/^\/highlights\/(\d+)$/);

  // PATCH /highlights/:id
  if (method === 'PATCH' && hlMatch) {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const { note } = JSON.parse(body);
        db.prepare(`UPDATE highlights SET note = ? WHERE id = ?`).run(note ?? null, hlMatch[1]);
        json(res, 200, db.prepare(`SELECT * FROM highlights WHERE id = ?`).get(hlMatch[1]));
      } catch { json(res, 400, { error: 'Invalid JSON' }); }
    });
    return;
  }

  // DELETE /highlights/:id
  if (method === 'DELETE' && hlMatch) {
    db.prepare(`DELETE FROM highlights WHERE id = ?`).run(hlMatch[1]);
    return json(res, 200, { ok: true });
  }

  // Serve frontend static files
  if (fs.existsSync(FRONTEND)) {
    let filePath = path.join(FRONTEND, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!fs.existsSync(filePath)) filePath = path.join(FRONTEND, 'index.html');
    return serveFile(res, filePath);
  }

  res.writeHead(404); res.end('Not found');
});

server.listen(PORT, () => console.log(`Video Tagger → http://localhost:${PORT}`));
