const express = require('express');
const Database = require('better-sqlite3');
const { execFile } = require('child_process');
const path = require('path');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Storage ----------
const db = new Database(path.join(__dirname, 'events.db'));
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    type TEXT NOT NULL,
    url TEXT,
    path TEXT,
    x INTEGER,
    y INTEGER,
    scroll_pct INTEGER,
    target TEXT,
    ts INTEGER NOT NULL,
    vp_w INTEGER,
    received_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_site_ts ON events(site_id, ts);
`);

// add column for older databases
try { db.exec(`ALTER TABLE events ADD COLUMN vp_w INTEGER`); } catch (_) {}

const insertStmt = db.prepare(`
  INSERT INTO events (site_id, session_id, type, url, path, x, y, scroll_pct, target, ts, received_at, vp_w)
  VALUES (@siteId, @sessionId, @type, @url, @path, @x, @y, @scrollPct, @target, @ts, @receivedAt, @vpW)
`);

const insertMany = db.transaction((events) => {
  for (const e of events) insertStmt.run(e);
});

// ---------- Ingestion ----------
app.post('/api/collect', (req, res) => {
  try {
    const { siteId, sessionId, events } = req.body;
    if (!siteId || !sessionId || !Array.isArray(events)) {
      return res.status(400).json({ error: 'siteId, sessionId, and events[] are required' });
    }
    const receivedAt = Date.now();
    const rows = events.map(e => ({
      siteId,
      sessionId,
      type: e.type,
      url: e.url || null,
      path: e.path || null,
      x: e.x ?? null,
      y: e.y ?? null,
      scrollPct: e.scrollPct ?? null,
      target: e.target || null,
      vpW: e.vpW ?? null,
      ts: e.ts || receivedAt,
      receivedAt
    }));
    insertMany(rows);
    res.status(204).end();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'internal error' });
  }
});

// ---------- Stats ----------
app.get('/api/stats', (req, res) => {
  const siteId = req.query.siteId;
  if (!siteId) return res.status(400).json({ error: 'siteId required' });

  const pageviews = db.prepare(
    `SELECT COUNT(*) c FROM events WHERE site_id = ? AND type = 'pageview'`
  ).get(siteId).c;

  const clicks = db.prepare(
    `SELECT COUNT(*) c FROM events WHERE site_id = ? AND type = 'click'`
  ).get(siteId).c;

  const sessions = db.prepare(
    `SELECT COUNT(DISTINCT session_id) c FROM events WHERE site_id = ?`
  ).get(siteId).c;

  const topPages = db.prepare(`
    SELECT path, COUNT(*) views FROM events
    WHERE site_id = ? AND type = 'pageview'
    GROUP BY path ORDER BY views DESC LIMIT 10
  `).all(siteId);

  const avgScroll = db.prepare(`
    SELECT AVG(scroll_pct) a FROM events WHERE site_id = ? AND type = 'scroll'
  `).get(siteId).a;

  const bounceRate = db.prepare(`
    SELECT ROUND(100.0 * SUM(CASE WHEN c = 1 THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) rate
    FROM (SELECT session_id, COUNT(*) c FROM events WHERE site_id = ? GROUP BY session_id)
  `).get(siteId).rate;

  const avgSessionDuration = db.prepare(`
    SELECT ROUND(AVG(dur), 1) avg_dur FROM (
      SELECT (MAX(ts) - MIN(ts)) / 1000.0 dur FROM events
      WHERE site_id = ? GROUP BY session_id
    )
  `).get(siteId).avg_dur;

  const eventsPerSession = db.prepare(`
    SELECT ROUND(1.0 * COUNT(*) / NULLIF(COUNT(DISTINCT session_id), 0), 1) eps FROM events WHERE site_id = ?
  `).get(siteId).eps;

  const activeSessions = db.prepare(`
    SELECT COUNT(DISTINCT session_id) c FROM events
    WHERE site_id = ? AND ts > ?
  `).get(siteId, Date.now() - 300000).c;

  const scrollBuckets = db.prepare(`
    SELECT
      SUM(CASE WHEN ms < 25 THEN 1 ELSE 0 END) low,
      SUM(CASE WHEN ms >= 25 AND ms < 50 THEN 1 ELSE 0 END) mid_low,
      SUM(CASE WHEN ms >= 50 AND ms < 75 THEN 1 ELSE 0 END) mid_high,
      SUM(CASE WHEN ms >= 75 THEN 1 ELSE 0 END) high
    FROM (SELECT MAX(scroll_pct) ms FROM events WHERE site_id = ? AND type = 'scroll' GROUP BY session_id)
  `).get(siteId);

  const clickPoints = db.prepare(`
    SELECT x, y, vp_w, path FROM events
    WHERE site_id = ? AND type = 'click' AND x IS NOT NULL
    ORDER BY ts DESC LIMIT 500
  `).all(siteId);

  const topTargets = db.prepare(`
    SELECT target, COUNT(*) clicks FROM events
    WHERE site_id = ? AND type = 'click' AND target IS NOT NULL
    GROUP BY target ORDER BY clicks DESC LIMIT 10
  `).all(siteId);

  const eventsByHour = db.prepare(`
    SELECT strftime('%Y-%m-%d %H:00', ts / 1000, 'unixepoch') hour, COUNT(*) count
    FROM events WHERE site_id = ? AND ts > ? GROUP BY hour ORDER BY hour
  `).all(siteId, Date.now() - 86400000);

  res.json({
    pageviews,
    clicks,
    sessions,
    avgScrollPct: avgScroll ? Math.round(avgScroll) : 0,
    bounceRate: bounceRate || 0,
    avgSessionDuration: avgSessionDuration || 0,
    eventsPerSession: eventsPerSession || 0,
    activeSessions,
    scrollBuckets: {
      low: scrollBuckets?.low || 0,
      midLow: scrollBuckets?.mid_low || 0,
      midHigh: scrollBuckets?.mid_high || 0,
      high: scrollBuckets?.high || 0
    },
    topPages,
    clickPoints,
    topTargets,
    eventsByHour
  });
});

app.get('/api/analytics/pandas', (req, res) => {
  const siteId = req.query.siteId;
  if (typeof siteId !== 'string' || !siteId) {
    return res.status(400).json({ error: 'siteId required' });
  }

  execFile(
    process.env.PYTHON || 'python',
    [path.join(__dirname, 'analytics.py'), path.join(__dirname, 'events.db'), siteId],
    { timeout: 15000, maxBuffer: 1024 * 1024 },
    (err, stdout, stderr) => {
      if (err) {
        console.error('Pandas analytics failed:', stderr || err);
        return res.status(503).json({ error: 'Pandas analytics unavailable' });
      }

      try {
        res.json(JSON.parse(stdout));
      } catch (parseError) {
        console.error('Invalid pandas analytics output:', parseError);
        res.status(500).json({ error: 'Invalid pandas analytics output' });
      }
    }
  );
});

app.get('/api/events', (req, res) => {
  const siteId = req.query.siteId;
  const limit = Math.min(parseInt(req.query.limit) || 100, 500);
  if (!siteId) return res.status(400).json({ error: 'siteId required' });

  const rows = db.prepare(`
    SELECT type, path, target, x, y, scroll_pct, session_id, ts
    FROM events WHERE site_id = ? ORDER BY ts DESC LIMIT ?
  `).all(siteId, limit);

  res.json(rows);
});

app.get('/api/events/export', (req, res) => {
  const siteId = req.query.siteId;
  if (!siteId) return res.status(400).json({ error: 'siteId required' });

  const rows = db.prepare(`
    SELECT type, path, target, x, y, scroll_pct, session_id, ts, url, vp_w
    FROM events WHERE site_id = ? ORDER BY ts ASC
  `).all(siteId);

  res.json(rows);
});

app.get('/api/events/timeseries', (req, res) => {
  const siteId = req.query.siteId;
  if (!siteId) return res.status(400).json({ error: 'siteId required' });

  const hours = 48;
  const startTs = Date.now() - (hours * 3600000);

  const rows = db.prepare(`
    SELECT strftime('%m/%d %H:00', ts / 1000, 'unixepoch', 'localtime') hour,
           type, COUNT(*) count
    FROM events WHERE site_id = ? AND ts > ?
    GROUP BY hour, type ORDER BY hour
  `).all(siteId, startTs);

  res.json(rows);
});

const PORT = 3210;
app.listen(PORT, () => {
  console.log(`\n  Vortex running: http://localhost:${PORT}`);
  console.log(`  Test site:  http://localhost:${PORT}/test-site.html`);
  console.log(`  Dashboard:  http://localhost:${PORT}/dashboard.html\n`);
});
