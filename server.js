const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const app = express();
app.disable('x-powered-by');
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}
const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'campus.db');

// --- Database Setup ---
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT CHECK(role IN ('student', 'professor')) NOT NULL,
    department TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS doubts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER NOT NULL,
    subject TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    image_data TEXT,
    is_anonymous INTEGER DEFAULT 0,
    expires_at INTEGER,
    resolved INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (author_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS doubt_answers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doubt_id INTEGER NOT NULL,
    author_id INTEGER NOT NULL,
    body TEXT NOT NULL,
    is_anonymous INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (doubt_id) REFERENCES doubts(id) ON DELETE CASCADE,
    FOREIGN KEY (author_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS answer_votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    answer_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    value INTEGER CHECK(value IN (-1, 1)) NOT NULL,
    UNIQUE(answer_id, user_id),
    FOREIGN KEY (answer_id) REFERENCES doubt_answers(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS election_positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS candidates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    position_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    FOREIGN KEY (position_id) REFERENCES election_positions(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    position_id INTEGER NOT NULL,
    candidate_id INTEGER NOT NULL,
    voter_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(position_id, voter_id),
    FOREIGN KEY (position_id) REFERENCES election_positions(id) ON DELETE CASCADE,
    FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
    FOREIGN KEY (voter_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    subject TEXT NOT NULL,
    rating INTEGER CHECK(rating BETWEEN 1 AND 5) NOT NULL,
    comment TEXT NOT NULL,
    is_anonymous INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (student_id) REFERENCES users(id)
  );
`);

// --- Safe Migrations for Existing campus.db ---
try { db.exec('ALTER TABLE doubts ADD COLUMN image_data TEXT;'); } catch (_) {}
try { db.exec('ALTER TABLE doubts ADD COLUMN is_anonymous INTEGER DEFAULT 0;'); } catch (_) {}
try { db.exec('ALTER TABLE doubts ADD COLUMN expires_at INTEGER;'); } catch (_) {}
try { db.exec('ALTER TABLE doubt_answers ADD COLUMN is_anonymous INTEGER DEFAULT 0;'); } catch (_) {}

// Backfill any older doubts missing expires_at with 2 days from now
db.prepare('UPDATE doubts SET expires_at = ? WHERE expires_at IS NULL').run(
  Date.now() + 2 * 24 * 60 * 60 * 1000
);

function cleanupExpiredDoubts() {
  // Only auto-delete UNRESOLVED expired doubts; keep answered/archived doubts in the asker's private profile
  db.prepare(
    'DELETE FROM doubts WHERE resolved = 0 AND expires_at IS NOT NULL AND expires_at <= ?'
  ).run(Date.now());
}

// Periodically clear expired doubts every 30 seconds
setInterval(cleanupExpiredDoubts, 30_000);

// --- Security Headers (No External Dependencies) ---
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; base-uri 'self'; frame-ancestors 'none';"
  );
  next();
});

// --- Lightweight In-Memory Rate Limiter ---
function createRateLimiter({ windowMs, max, message }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of hits.entries()) {
      if (now - entry.start > windowMs) hits.delete(ip);
    }
  }, windowMs).unref?.();

  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const entry = hits.get(ip);
    if (!entry || now - entry.start > windowMs) {
      hits.set(ip, { count: 1, start: now });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({ error: message });
    }
    next();
  };
}

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Too many login/register attempts. Please try again in 15 minutes.',
});

const apiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Too many requests. Please slow down.',
});

// --- Middleware ---
app.use(express.json({ limit: '5mb' }));
app.use('/api', apiLimiter);
if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  console.warn('WARNING: SESSION_SECRET is not set! Set it in your host environment variables.');
}
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'dev-change-this-secret-in-production',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
    },
  })
);
app.use(express.static(path.join(__dirname, 'public')));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidText(val, min = 1, max = 2000) {
  return typeof val === 'string' && val.trim().length >= min && val.trim().length <= max;
}

function requireAuth(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Please log in first.' });
  }
  next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.session.user) {
      return res.status(401).json({ error: 'Please log in first.' });
    }
    if (req.session.user.role !== role) {
      return res.status(403).json({ error: `Only ${role}s can perform this action.` });
    }
    next();
  };
}

// --- Auth Routes ---
app.post('/api/auth/register', authLimiter, (req, res) => {
  const { name, email, password, role, department } = req.body;
  if (!isValidText(name, 2, 80) || !isValidText(department, 2, 80)) {
    return res.status(400).json({ error: 'Name and department must be 2–80 characters.' });
  }
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim()) || email.trim().length > 120) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }
  if (!['student', 'professor'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role.' });
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const result = db
    .prepare(
      'INSERT INTO users (name, email, password_hash, role, department) VALUES (?, ?, ?, ?, ?)'
    )
    .run(name.trim(), normalizedEmail, passwordHash, role, department.trim());

  const user = {
    id: result.lastInsertRowid,
    name: name.trim(),
    email: normalizedEmail,
    role,
    department: department.trim(),
  };
  req.session.user = user;
  res.status(201).json({ user });
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const { email, password } = req.body;
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password || password.length > 128) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.trim().toLowerCase());

  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const user = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    department: row.department,
  };
  req.session.user = user;
  res.json({ user });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.session.user || null });
});

// --- Overview Route ---
app.get('/api/overview', (req, res) => {
  cleanupExpiredDoubts();
  const members = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  const openDoubts = db.prepare('SELECT COUNT(*) AS count FROM doubts WHERE resolved = 0').get().count;
  const elections = db.prepare('SELECT COUNT(*) AS count FROM election_positions').get().count;
  const feedbackCount = db.prepare('SELECT COUNT(*) AS count FROM feedback').get().count;

  res.json({ members, openDoubts, elections, feedbackCount });
});

// --- Private Profile Route (Strictly Self-Only via Session) ---
app.get('/api/profile/me', requireAuth, (req, res) => {
  cleanupExpiredDoubts();
  const userId = req.session.user.id;

  const user = db
    .prepare('SELECT id, name, email, role, department, created_at FROM users WHERE id = ?')
    .get(userId);

  const rawDoubts = db
    .prepare(`
      SELECT id, subject, title, body, image_data, is_anonymous, resolved, expires_at, created_at
      FROM doubts
      WHERE author_id = ?
      ORDER BY resolved ASC, created_at DESC
    `)
    .all(userId);

  const doubtAnswersStmt = db.prepare(`
    SELECT a.id, a.doubt_id, a.body, a.is_anonymous, a.created_at,
           CASE WHEN a.is_anonymous = 1 THEN 'Anonymous User' ELSE u.name END AS author_name,
           CASE WHEN a.is_anonymous = 1 THEN 'anonymous' ELSE u.role END AS author_role,
           COALESCE(SUM(CASE WHEN v.value = 1 THEN 1 ELSE 0 END), 0) AS upvotes,
           COALESCE(SUM(CASE WHEN v.value = -1 THEN 1 ELSE 0 END), 0) AS downvotes,
           COALESCE(MAX(CASE WHEN v.user_id = ? THEN v.value ELSE 0 END), 0) AS my_vote
    FROM doubt_answers a
    JOIN users u ON a.author_id = u.id
    LEFT JOIN answer_votes v ON v.answer_id = a.id
    WHERE a.doubt_id = ?
    GROUP BY a.id
    ORDER BY (upvotes - downvotes) DESC, a.created_at ASC
  `);

  const myDoubts = rawDoubts.map((d) => ({
    ...d,
    answers: doubtAnswersStmt.all(userId, d.id),
  }));

  const myAnswers = db
    .prepare(`
      SELECT a.id, a.body, a.is_anonymous, a.created_at,
             d.title AS doubt_title, d.subject AS doubt_subject, d.resolved AS doubt_resolved,
             COALESCE(SUM(CASE WHEN v.value = 1 THEN 1 ELSE 0 END), 0) AS upvotes,
             COALESCE(SUM(CASE WHEN v.value = -1 THEN 1 ELSE 0 END), 0) AS downvotes
      FROM doubt_answers a
      JOIN doubts d ON a.doubt_id = d.id
      LEFT JOIN answer_votes v ON v.answer_id = a.id
      WHERE a.author_id = ?
      GROUP BY a.id
      ORDER BY a.created_at DESC
    `)
    .all(userId);

  res.json({ user, doubts: myDoubts, answers: myAnswers });
});

// --- Doubts Routes ---
app.get('/api/doubts', (req, res) => {
  cleanupExpiredDoubts();
  const user = req.session.user || null;
  const userId = user ? user.id : -1;
  const doubts = db
    .prepare(`
      SELECT d.id, d.author_id, d.subject, d.title, d.body, d.image_data, d.is_anonymous, d.expires_at, d.created_at,
             CASE WHEN d.is_anonymous = 1 THEN 'Anonymous User' ELSE u.name END AS author_name,
             CASE WHEN d.is_anonymous = 1 THEN 'anonymous' ELSE u.role END AS author_role
      FROM doubts d
      JOIN users u ON d.author_id = u.id
      WHERE d.resolved = 0
      ORDER BY d.created_at DESC
    `)
    .all();

  const answerStmt = db.prepare(`
    SELECT a.id, a.doubt_id, a.body, a.is_anonymous, a.created_at,
           CASE WHEN a.is_anonymous = 1 THEN 'Anonymous User' ELSE u.name END AS author_name,
           CASE WHEN a.is_anonymous = 1 THEN 'anonymous' ELSE u.role END AS author_role,
           COALESCE(SUM(CASE WHEN v.value = 1 THEN 1 ELSE 0 END), 0) AS upvotes,
           COALESCE(SUM(CASE WHEN v.value = -1 THEN 1 ELSE 0 END), 0) AS downvotes,
           COALESCE(MAX(CASE WHEN v.user_id = ? THEN v.value ELSE 0 END), 0) AS my_vote
    FROM doubt_answers a
    JOIN users u ON a.author_id = u.id
    LEFT JOIN answer_votes v ON v.answer_id = a.id
    WHERE a.doubt_id = ?
    GROUP BY a.id
    ORDER BY (upvotes - downvotes) DESC, a.created_at ASC
  `);

  const result = doubts.map((d) => {
    const isAuthor = Boolean(user && user.id === d.author_id);
    return {
      id: d.id,
      subject: d.subject,
      title: d.title,
      body: d.body,
      image_data: d.image_data,
      is_anonymous: d.is_anonymous,
      expires_at: d.expires_at,
      created_at: d.created_at,
      author_name: d.author_name,
      author_role: d.author_role,
      is_author: isAuthor,
      // ONLY the asker of the doubt can mark it answered & remove it
      can_resolve: isAuthor,
      answers: answerStmt.all(userId, d.id),
    };
  });

  res.json(result);
});

app.post('/api/doubts', requireAuth, (req, res) => {
  const { subject, title, body, imageData, isAnonymous, durationMinutes } = req.body;
  if (!isValidText(subject, 2, 80) || !isValidText(title, 3, 140) || !isValidText(body, 5, 3000)) {
    return res.status(400).json({
      error: 'Subject (2–80 chars), title (3–140 chars), and details (5–3000 chars) are required.',
    });
  }

  const parsedMinutes = durationMinutes !== undefined ? Number(durationMinutes) : 2880;
  if (!Number.isFinite(parsedMinutes) || parsedMinutes < 30 || parsedMinutes > 2880) {
    return res.status(400).json({ error: 'Timer must be between 30 minutes and 2 days (48 hours).' });
  }
  const expiresAt = Date.now() + Math.round(parsedMinutes) * 60 * 1000;

  let cleanImage = null;
  if (imageData) {
    const validPrefix = /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(imageData);
    if (!validPrefix) {
      return res.status(400).json({ error: 'Only PNG, JPG, GIF, or WebP images are allowed.' });
    }
    if (imageData.length > 4_000_000) {
      return res.status(400).json({ error: 'Image is too large (max ~3 MB).' });
    }
    cleanImage = imageData;
  }

  const info = db
    .prepare(
      'INSERT INTO doubts (author_id, subject, title, body, image_data, is_anonymous, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      req.session.user.id,
      subject.trim(),
      title.trim(),
      body.trim(),
      cleanImage,
      isAnonymous ? 1 : 0,
      expiresAt
    );

  res.status(201).json({ id: info.lastInsertRowid, expires_at: expiresAt });
});

app.post('/api/doubts/:id/answers', requireAuth, (req, res) => {
  const { body, isAnonymous } = req.body;
  const doubtId = Number(req.params.id);
  if (!isValidText(body, 1, 2000)) {
    return res.status(400).json({ error: 'Answer must be between 1 and 2000 characters.' });
  }

  const doubt = db.prepare('SELECT id, author_id, is_anonymous FROM doubts WHERE id = ?').get(doubtId);
  if (!doubt) {
    return res.status(404).json({ error: 'Doubt not found.' });
  }

  // If the doubt author replies to their own non-anonymous doubt, keep it non-anonymous
  const allowAnon = !(req.session.user.id === doubt.author_id && !doubt.is_anonymous);
  const finalAnon = allowAnon && isAnonymous ? 1 : 0;

  db.prepare(
    'INSERT INTO doubt_answers (doubt_id, author_id, body, is_anonymous) VALUES (?, ?, ?, ?)'
  ).run(doubtId, req.session.user.id, body.trim(), finalAnon);
  res.status(201).json({ ok: true });
});

app.post('/api/answers/:id/vote', requireAuth, (req, res) => {
  const answerId = Number(req.params.id);
  const value = Number(req.body.value);
  if (value !== 1 && value !== -1) {
    return res.status(400).json({ error: 'Vote must be 1 (upvote) or -1 (downvote).' });
  }

  const answer = db.prepare('SELECT id FROM doubt_answers WHERE id = ?').get(answerId);
  if (!answer) {
    return res.status(404).json({ error: 'Answer not found.' });
  }

  const userId = req.session.user.id;
  const existing = db
    .prepare('SELECT value FROM answer_votes WHERE answer_id = ? AND user_id = ?')
    .get(answerId, userId);

  if (existing && existing.value === value) {
    // Clicking the same button again toggles the vote off
    db.prepare('DELETE FROM answer_votes WHERE answer_id = ? AND user_id = ?').run(
      answerId,
      userId
    );
  } else {
    db.prepare(`
      INSERT INTO answer_votes (answer_id, user_id, value)
      VALUES (?, ?, ?)
      ON CONFLICT(answer_id, user_id) DO UPDATE SET value = excluded.value
    `).run(answerId, userId, value);
  }

  const counts = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN value = 1 THEN 1 ELSE 0 END), 0) AS upvotes,
        COALESCE(SUM(CASE WHEN value = -1 THEN 1 ELSE 0 END), 0) AS downvotes,
        COALESCE(MAX(CASE WHEN user_id = ? THEN value ELSE 0 END), 0) AS my_vote
      FROM answer_votes
      WHERE answer_id = ?
    `)
    .get(userId, answerId);

  res.json(counts);
});

app.patch('/api/doubts/:id/resolve', requireAuth, (req, res) => {
  const doubtId = Number(req.params.id);
  const doubt = db.prepare('SELECT * FROM doubts WHERE id = ?').get(doubtId);
  if (!doubt) {
    return res.status(404).json({ error: 'Doubt not found.' });
  }
  if (req.session.user.id !== doubt.author_id) {
    return res.status(403).json({ error: 'Only the person who asked this doubt can remove it.' });
  }
  // Remove from public Doubts feed immediately, while keeping it archived in the asker's private profile
  db.prepare('UPDATE doubts SET resolved = 1 WHERE id = ?').run(doubtId);
  res.json({ ok: true, archived: true });
});

// --- Senate Elections Routes ---
app.get('/api/elections', (req, res) => {
  const positions = db
    .prepare(`
      SELECT p.*, u.name AS creator_name
      FROM election_positions p
      JOIN users u ON p.created_by = u.id
      ORDER BY p.created_at DESC
    `)
    .all();

  const candidateStmt = db.prepare(`
    SELECT c.id, c.name, COUNT(v.id) AS votes
    FROM candidates c
    LEFT JOIN votes v ON v.candidate_id = c.id
    WHERE c.position_id = ?
    GROUP BY c.id
    ORDER BY votes DESC, c.name ASC
  `);

  const userId = req.session.user ? req.session.user.id : null;
  const userVoteStmt = db.prepare(
    'SELECT candidate_id FROM votes WHERE position_id = ? AND voter_id = ?'
  );

  const result = positions.map((p) => {
    const candidates = candidateStmt.all(p.id);
    const totalVotes = candidates.reduce((sum, c) => sum + c.votes, 0);
    const myVote = userId ? userVoteStmt.get(p.id, userId) : null;
    return {
      ...p,
      candidates,
      totalVotes,
      userVotedCandidateId: myVote ? myVote.candidate_id : null,
    };
  });

  res.json(result);
});

app.post('/api/elections', requireRole('professor'), (req, res) => {
  const { title, description, candidates } = req.body;
  const cleanCandidates = Array.isArray(candidates)
    ? candidates.map((c) => c.trim()).filter(Boolean)
    : [];

  if (!title || cleanCandidates.length < 2) {
    return res.status(400).json({ error: 'Provide a title and at least 2 candidates.' });
  }

  db.exec('BEGIN');
  let id;
  try {
    const pos = db
      .prepare('INSERT INTO election_positions (title, description, created_by) VALUES (?, ?, ?)')
      .run(title.trim(), (description || '').trim(), req.session.user.id);

    const insertCand = db.prepare('INSERT INTO candidates (position_id, name) VALUES (?, ?)');
    for (const name of cleanCandidates) {
      insertCand.run(pos.lastInsertRowid, name);
    }
    id = pos.lastInsertRowid;
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: 'Could not create election.' });
  }
  res.status(201).json({ id });
});

app.post('/api/elections/:positionId/vote', requireRole('student'), (req, res) => {
  const positionId = Number(req.params.positionId);
  const candidateId = Number(req.body.candidateId);

  const candidate = db
    .prepare('SELECT id FROM candidates WHERE id = ? AND position_id = ?')
    .get(candidateId, positionId);
  if (!candidate) {
    return res.status(400).json({ error: 'Invalid candidate for this position.' });
  }

  try {
    db.prepare('INSERT INTO votes (position_id, candidate_id, voter_id) VALUES (?, ?, ?)').run(
      positionId,
      candidateId,
      req.session.user.id
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'You have already voted for this position.' });
    }
    res.status(500).json({ error: 'Could not record vote.' });
  }
});

// --- Subject Feedback Routes ---
app.get('/api/feedback', (req, res) => {
  const summary = db
    .prepare(`
      SELECT subject, ROUND(AVG(rating), 2) AS avg_rating, COUNT(*) AS total
      FROM feedback
      GROUP BY subject
      ORDER BY subject ASC
    `)
    .all();

  const entries = db
    .prepare(`
      SELECT f.id, f.subject, f.rating, f.comment, f.is_anonymous, f.created_at,
             CASE WHEN f.is_anonymous = 1 THEN 'Anonymous Student' ELSE u.name END AS student_name
      FROM feedback f
      JOIN users u ON f.student_id = u.id
      ORDER BY f.created_at DESC
    `)
    .all();

  res.json({ summary, entries });
});

app.post('/api/feedback', requireRole('student'), (req, res) => {
  const { subject, rating, comment, isAnonymous } = req.body;
  const numRating = Number(rating);

  if (!subject || !comment || !(numRating >= 1 && numRating <= 5)) {
    return res.status(400).json({ error: 'Provide a subject, rating (1–5), and comment.' });
  }

  db.prepare(
    'INSERT INTO feedback (student_id, subject, rating, comment, is_anonymous) VALUES (?, ?, ?, ?, ?)'
  ).run(req.session.user.id, subject.trim(), numRating, comment.trim(), isAnonymous ? 1 : 0);

  res.status(201).json({ ok: true });
});

// --- Global Error Handler (Prevents Stack Trace Leaks) ---
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large (max 5 MB).' });
  }
  console.error('Unhandled server error:', err.message);
  res.status(500).json({ error: 'Internal server error.' });
});

// --- Start Server ---
app.listen(PORT, () => {
  console.log(`Open Campus running at http://localhost:${PORT}`);
});
