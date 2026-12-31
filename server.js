const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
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
    role TEXT CHECK(role IN ('student', 'professor', 'admin')) NOT NULL,
    department TEXT NOT NULL,
    authority TEXT DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    category TEXT DEFAULT 'Sports',
    event_date TEXT DEFAULT '',
    venue TEXT DEFAULT '',
    body TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (author_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS subjects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    semester INTEGER CHECK(semester BETWEEN 1 AND 8) NOT NULL,
    branch TEXT NOT NULL DEFAULT 'All Branches',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(name, semester, branch)
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    can_announce INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    used INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS branches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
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
    branch TEXT DEFAULT '',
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
try { db.exec('ALTER TABLE users ADD COLUMN authority TEXT DEFAULT NULL;'); } catch (_) {}
try { db.exec('ALTER TABLE users ADD COLUMN semester INTEGER DEFAULT 1;'); } catch (_) {}
try { db.exec("ALTER TABLE feedback ADD COLUMN branch TEXT DEFAULT '';"); } catch (_) {}

// Backfill any older feedback rows with their submitting student's branch
db.exec(`
  UPDATE feedback
  SET branch = COALESCE((SELECT department FROM users WHERE users.id = feedback.student_id), '')
  WHERE branch IS NULL OR branch = '';
`);

// Upgrade old subjects table to include branch column + UNIQUE(name, semester, branch)
const subjectsTableSqlRow = db
  .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'subjects'")
  .get();
if (subjectsTableSqlRow && !subjectsTableSqlRow.sql.includes('branch')) {
  db.exec('BEGIN;');
  try {
    db.exec(`
      CREATE TABLE subjects_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        semester INTEGER CHECK(semester BETWEEN 1 AND 8) NOT NULL,
        branch TEXT NOT NULL DEFAULT 'All Branches',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(name, semester, branch)
      );
      INSERT INTO subjects_new (id, name, semester, branch, created_at)
      SELECT id, name, semester, 'All Branches', created_at FROM subjects;
      DROP TABLE subjects;
      ALTER TABLE subjects_new RENAME TO subjects;
    `);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

// Upgrade old users CHECK constraint to allow 'admin' role while preserving all data
const usersTableSqlRow = db
  .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
  .get();
if (usersTableSqlRow && !usersTableSqlRow.sql.includes("'admin'")) {
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN;');
  try {
    db.exec(`
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT CHECK(role IN ('student', 'professor', 'admin')) NOT NULL,
        department TEXT NOT NULL,
        authority TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO users_new (id, name, email, password_hash, role, department, authority, created_at)
      SELECT id, name, email, password_hash, role, department, authority, created_at FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
    `);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

// Seed default College Administration account if no admin exists yet
const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
if (!existingAdmin) {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@campus.edu').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@Campus2026';
  const adminHash = bcrypt.hashSync(adminPassword, 10);
  db.prepare(
    'INSERT INTO users (name, email, password_hash, role, department, authority) VALUES (?, ?, ?, ?, ?, ?)'
  ).run('College Administration', adminEmail, adminHash, 'admin', 'Administration', null);
  console.log(`Seeded admin account: ${adminEmail}`);
}

// Seed default positions if none exist yet
const existingPositionsCount = db.prepare('SELECT COUNT(*) AS count FROM positions').get().count;
if (existingPositionsCount === 0) {
  db.prepare('INSERT OR IGNORE INTO positions (name, can_announce) VALUES (?, ?)').run(
    'Sports Coordinator',
    1
  );
  db.prepare('INSERT OR IGNORE INTO positions (name, can_announce) VALUES (?, ?)').run(
    'Cultural Coordinator',
    1
  );
}

// Seed default branches only if none exist yet so registration works immediately
const existingBranchesCount = db.prepare('SELECT COUNT(*) AS count FROM branches').get().count;
if (existingBranchesCount === 0) {
  const insertBranch = db.prepare('INSERT OR IGNORE INTO branches (name) VALUES (?)');
  for (const name of [
    'Computer Science',
    'Electronics & Communication',
    'Electrical Engineering',
    'Mechanical Engineering',
    'Civil Engineering',
  ]) {
    insertBranch.run(name);
  }
}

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

function userCanAnnounce(user) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (!user.authority) return false;
  // Support legacy slug 'sports_coordinator' or any dynamic position with can_announce = 1
  if (user.authority === 'sports_coordinator') return true;
  const pos = db
    .prepare('SELECT can_announce FROM positions WHERE name = ?')
    .get(user.authority);
  return Boolean(pos && pos.can_announce === 1);
}

function canPostAnnouncements(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Please log in first.' });
  }
  const freshUser = db
    .prepare('SELECT id, name, email, role, department, authority, semester FROM users WHERE id = ?')
    .get(req.session.user.id);
  if (!freshUser) {
    return res.status(401).json({ error: 'Please log in first.' });
  }
  req.session.user = freshUser;
  if (userCanAnnounce(freshUser)) {
    return next();
  }
  return res.status(403).json({
    error: 'Only authorized coordinators or College Admin can post announcements.',
  });
}

// --- Auth Routes (Login Only — Accounts Created by Admin) ---
app.post('/api/auth/register', authLimiter, (req, res) => {
  return res.status(403).json({
    error: 'Public registration is disabled. Accounts can only be created by College Administration.',
  });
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
    authority: row.authority || null,
    semester: row.semester || (row.role === 'student' ? 1 : null),
  };
  user.can_announce = userCanAnnounce(user);
  req.session.user = user;
  res.json({ user });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// Notifications disabled/removed for simplicity
function createNotification() {}
function notifyAllStudentsAndProfs() {}

// --- Self-Service Forgot / Reset Password (OTP Code, Safe Dev Preview) ---
app.post('/api/auth/forgot-password', authLimiter, (req, res) => {
  const { email } = req.body;
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  const normalizedEmail = email.trim().toLowerCase();
  const user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(normalizedEmail);

  // Always return a generic message so attackers cannot enumerate registered emails
  const genericMsg =
    'If an account exists for that email, a 6-digit reset code has been generated (valid for 10 minutes).';

  if (user) {
    // Invalidate any older unused codes for this user
    db.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0').run(user.id);

    const otp = String(crypto.randomInt(100000, 999999));
    const codeHash = bcrypt.hashSync(otp, 10);
    const expiresAt = Date.now() + 10 * 60 * 1000;

    db.prepare(
      'INSERT INTO password_resets (user_id, code_hash, expires_at) VALUES (?, ?, ?)'
    ).run(user.id, codeHash, expiresAt);

    if (process.env.NODE_ENV !== 'production') {
      // Safe demo mode: log OTP to server console instead of emailing random addresses
      console.log(`\n[DEV EMAIL PREVIEW] Password reset code for ${user.email}: ${otp} (expires in 10 min)\n`);
    }
  }

  res.json({
    ok: true,
    message:
      process.env.NODE_ENV !== 'production'
        ? `${genericMsg} (Demo mode: check your VS Code server terminal for the code.)`
        : genericMsg,
  });
});

app.post('/api/auth/reset-password', authLimiter, (req, res) => {
  const { email, code, newPassword } = req.body;
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) {
    return res.status(400).json({ error: 'Enter the 6-digit reset code.' });
  }
  if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
    return res.status(400).json({ error: 'New password must be 6–128 characters.' });
  }

  const user = db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get(email.trim().toLowerCase());
  if (!user) {
    return res.status(400).json({ error: 'Invalid or expired reset code.' });
  }

  const resetRow = db
    .prepare(
      'SELECT * FROM password_resets WHERE user_id = ? AND used = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 1'
    )
    .get(user.id, Date.now());

  if (!resetRow || !bcrypt.compareSync(code.trim(), resetRow.code_hash)) {
    return res.status(400).json({ error: 'Invalid or expired reset code.' });
  }

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(resetRow.id);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      bcrypt.hashSync(newPassword, 10),
      user.id
    );
    db.exec('COMMIT');
    res.json({ ok: true, message: 'Password updated! You can now sign in.' });
  } catch {
    db.exec('ROLLBACK');
    res.status(500).json({ error: 'Could not reset password.' });
  }
});

// --- Self Password Change (Students, Professors & Admin) ---
app.patch('/api/profile/password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'Current and new passwords are required.' });
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    return res.status(400).json({ error: 'New password must be 6–128 characters.' });
  }
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.session.user.id);
  if (!row || !bcrypt.compareSync(currentPassword, row.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
    bcrypt.hashSync(newPassword, 10),
    req.session.user.id
  );
  res.json({ ok: true });
});

// --- Positions Routes (Admin creates custom positions assignable to students/professors) ---
app.get('/api/positions', (req, res) => {
  const positions = db
    .prepare('SELECT id, name, can_announce, created_at FROM positions ORDER BY name ASC')
    .all();
  res.json(positions);
});

app.post('/api/admin/positions', requireRole('admin'), (req, res) => {
  const { name, canAnnounce } = req.body;
  if (!isValidText(name, 2, 60)) {
    return res.status(400).json({ error: 'Position name must be 2–60 characters.' });
  }
  try {
    const info = db
      .prepare('INSERT INTO positions (name, can_announce) VALUES (?, ?)')
      .run(name.trim(), canAnnounce ? 1 : 0);
    res.status(201).json({
      id: info.lastInsertRowid,
      name: name.trim(),
      can_announce: canAnnounce ? 1 : 0,
    });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'That position already exists.' });
    }
    res.status(500).json({ error: 'Could not create position.' });
  }
});

app.delete('/api/admin/positions/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const pos = db.prepare('SELECT id, name FROM positions WHERE id = ?').get(id);
  if (!pos) return res.status(404).json({ error: 'Position not found.' });
  db.prepare('UPDATE users SET authority = NULL WHERE authority = ?').run(pos.name);
  db.prepare('DELETE FROM positions WHERE id = ?').run(id);
  res.json({ ok: true });
});

// --- Admin Create Student Account ---
app.post('/api/admin/students', requireRole('admin'), (req, res) => {
  const { name, email, password, department, semester } = req.body;
  if (!isValidText(name, 2, 80) || !isValidText(department, 2, 80)) {
    return res.status(400).json({ error: 'Name and branch must be 2–80 characters.' });
  }
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim()) || email.trim().length > 120) {
    return res.status(400).json({ error: 'Please provide a valid login email.' });
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    return res.status(400).json({ error: 'Password must be 6–128 characters.' });
  }
  const sem = Number(semester);
  if (!Number.isInteger(sem) || sem < 1 || sem > 8) {
    return res.status(400).json({ error: 'Semester must be 1–8.' });
  }
  const branchRow = db.prepare('SELECT name FROM branches WHERE name = ?').get(department.trim());
  if (!branchRow) {
    return res.status(400).json({ error: 'Please select a valid branch.' });
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  const info = db
    .prepare(
      'INSERT INTO users (name, email, password_hash, role, department, semester) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(name.trim(), normalizedEmail, bcrypt.hashSync(password, 10), 'student', branchRow.name, sem);
  res.status(201).json({ id: info.lastInsertRowid });
});

app.get('/api/auth/me', (req, res) => {
  if (!req.session.user) {
    return res.json({ user: null });
  }
  // Always refresh role, authority & semester from DB
  const fresh = db
    .prepare('SELECT id, name, email, role, department, authority, semester FROM users WHERE id = ?')
    .get(req.session.user.id);
  req.session.user = fresh
    ? { ...fresh, can_announce: userCanAnnounce(fresh) }
    : null;
  res.json({ user: req.session.user });
});

// --- Branches / Departments Routes (Admin managed) ---
app.get('/api/branches', (req, res) => {
  const branches = db
    .prepare('SELECT id, name, created_at FROM branches ORDER BY name ASC')
    .all();
  res.json(branches);
});

app.post('/api/admin/branches', requireRole('admin'), (req, res) => {
  const { name } = req.body;
  if (!isValidText(name, 2, 80)) {
    return res.status(400).json({ error: 'Branch name must be 2–80 characters.' });
  }
  try {
    const info = db.prepare('INSERT INTO branches (name) VALUES (?)').run(name.trim());
    res.status(201).json({ id: info.lastInsertRowid, name: name.trim() });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'That branch already exists.' });
    }
    res.status(500).json({ error: 'Could not add branch.' });
  }
});

app.delete('/api/admin/branches/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM branches WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Branch not found.' });
  }
  db.prepare('DELETE FROM branches WHERE id = ?').run(id);
  res.json({ ok: true });
});

// --- Subjects Routes (Admin manages branch + semester-wise subjects) ---
app.get('/api/subjects', (req, res) => {
  const subjects = db
    .prepare(
      'SELECT id, name, semester, branch, created_at FROM subjects ORDER BY branch ASC, semester ASC, name ASC'
    )
    .all();
  res.json(subjects);
});

app.post('/api/admin/subjects', requireRole('admin'), (req, res) => {
  const { name, semester, branch } = req.body;
  const sem = Number(semester);
  const cleanBranch = isValidText(branch, 2, 80) ? branch.trim() : 'All Branches';
  if (!isValidText(name, 2, 80)) {
    return res.status(400).json({ error: 'Subject name must be 2–80 characters.' });
  }
  if (!Number.isInteger(sem) || sem < 1 || sem > 8) {
    return res.status(400).json({ error: 'Semester must be between 1 and 8.' });
  }
  if (cleanBranch !== 'All Branches') {
    const branchRow = db.prepare('SELECT id FROM branches WHERE name = ?').get(cleanBranch);
    if (!branchRow) {
      return res.status(400).json({ error: 'Please select a valid branch.' });
    }
  }
  try {
    const info = db
      .prepare('INSERT INTO subjects (name, semester, branch) VALUES (?, ?, ?)')
      .run(name.trim(), sem, cleanBranch);
    res.status(201).json({
      id: info.lastInsertRowid,
      name: name.trim(),
      semester: sem,
      branch: cleanBranch,
    });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({
        error: 'That subject already exists for this branch and semester.',
      });
    }
    res.status(500).json({ error: 'Could not add subject.' });
  }
});

app.delete('/api/admin/subjects/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM subjects WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Subject not found.' });
  }
  db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
  res.json({ ok: true });
});

// --- Student Self Semester Update (Disabled — Admin Only) ---
app.patch('/api/profile/semester', requireRole('student'), (req, res) => {
  return res.status(403).json({
    error: 'Only College Administration can update your semester.',
  });
});

// --- Announcements Routes ---
app.get('/api/announcements', (req, res) => {
  const user = req.session.user || null;
  const rows = db
    .prepare(`
      SELECT a.id, a.author_id, a.title, a.category, a.event_date, a.venue, a.body, a.created_at,
             u.name AS author_name, u.role AS author_role, u.authority AS author_authority
      FROM announcements a
      JOIN users u ON a.author_id = u.id
      ORDER BY a.created_at DESC
    `)
    .all();

  const result = rows.map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    event_date: r.event_date,
    venue: r.venue,
    body: r.body,
    created_at: r.created_at,
    author_name: r.author_name,
    author_role: r.author_role,
    author_authority: r.author_authority,
    can_delete: Boolean(user && (user.role === 'admin' || user.id === r.author_id)),
  }));

  res.json(result);
});

app.post('/api/announcements', canPostAnnouncements, (req, res) => {
  const { title, category, eventDate, venue, body } = req.body;
  if (!isValidText(title, 3, 140) || !isValidText(body, 5, 3000)) {
    return res.status(400).json({
      error: 'Title (3–140 chars) and details (5–3000 chars) are required.',
    });
  }
  const cleanCategory = isValidText(category, 2, 40) ? category.trim() : 'Sports';
  const cleanDate = typeof eventDate === 'string' ? eventDate.trim().slice(0, 60) : '';
  const cleanVenue = typeof venue === 'string' ? venue.trim().slice(0, 120) : '';

  const info = db
    .prepare(
      'INSERT INTO announcements (author_id, title, category, event_date, venue, body) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(req.session.user.id, title.trim(), cleanCategory, cleanDate, cleanVenue, body.trim());

  const metaParts = [cleanCategory, cleanDate, cleanVenue].filter(Boolean).join(' · ');
  notifyAllStudentsAndProfs(
    req.session.user.id,
    `New Announcement: ${title.trim()}`,
    metaParts || 'Check the Announcements tab for details.'
  );

  res.status(201).json({ id: info.lastInsertRowid });
});

app.delete('/api/announcements/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT id, author_id FROM announcements WHERE id = ?').get(id);
  if (!row) {
    return res.status(404).json({ error: 'Announcement not found.' });
  }
  if (req.session.user.role !== 'admin' && req.session.user.id !== row.author_id) {
    return res.status(403).json({ error: 'Only the author or admin can delete this announcement.' });
  }
  db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
  res.json({ ok: true });
});

// --- Admin Authority Management Routes ---
app.get('/api/admin/students', requireRole('admin'), (req, res) => {
  // Keep a stable order so student rows never jump when authority is toggled
  const students = db
    .prepare(`
      SELECT id, name, email, department, semester, authority, created_at
      FROM users
      WHERE role = 'student'
      ORDER BY id ASC
    `)
    .all();
  res.json(students);
});

app.patch('/api/admin/students/:id', requireRole('admin'), (req, res) => {
  const studentId = Number(req.params.id);
  const { name, email, department, semester, authority } = req.body;

  const target = db
    .prepare("SELECT * FROM users WHERE id = ? AND role = 'student'")
    .get(studentId);
  if (!target) {
    return res.status(404).json({ error: 'Student account not found.' });
  }
  if (!isValidText(name, 2, 80) || !isValidText(department, 2, 80)) {
    return res.status(400).json({ error: 'Name and branch must be 2–80 characters.' });
  }
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim()) || email.trim().length > 120) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }
  const sem = Number(semester);
  if (!Number.isInteger(sem) || sem < 1 || sem > 8) {
    return res.status(400).json({ error: 'Semester must be between 1 and 8.' });
  }
  const branchRow = db.prepare('SELECT name FROM branches WHERE name = ?').get(department.trim());
  if (!branchRow) {
    return res.status(400).json({ error: 'Please select a valid branch.' });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const conflict = db
    .prepare('SELECT id FROM users WHERE email = ? AND id != ?')
    .get(normalizedEmail, studentId);
  if (conflict) {
    return res.status(409).json({ error: 'Another account already uses this email.' });
  }

  const parsedPos = resolvePositionValue(authority);
  if (!parsedPos.valid) {
    return res.status(400).json({ error: 'Invalid position selected.' });
  }
  const nextAuthority = parsedPos.value;

  // Privacy: admin cannot change a student's password (users reset via 6-digit email OTP)
  db.prepare(
    'UPDATE users SET name = ?, email = ?, department = ?, semester = ?, authority = ? WHERE id = ?'
  ).run(name.trim(), normalizedEmail, branchRow.name, sem, nextAuthority, studentId);

  if (target.authority !== nextAuthority) {
    if (nextAuthority) {
      createNotification(
        studentId,
        `Position Assigned: ${nextAuthority}`,
        `College Administration assigned you the position of ${nextAuthority}.`
      );
    } else if (target.authority) {
      createNotification(
        studentId,
        'Position Removed',
        `Your ${target.authority} position was removed by College Administration.`
      );
    }
  }

  res.json({ ok: true });
});

app.delete('/api/admin/students/:id', requireRole('admin'), (req, res) => {
  const studentId = Number(req.params.id);
  const target = db
    .prepare("SELECT id, role FROM users WHERE id = ? AND role = 'student'")
    .get(studentId);
  if (!target) {
    return res.status(404).json({ error: 'Student account not found.' });
  }

  // Atomically clean up all dependent rows so graduated students can always be deleted cleanly
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM answer_votes WHERE user_id = ?').run(studentId);
    db.prepare('DELETE FROM votes WHERE voter_id = ?').run(studentId);
    db.prepare('DELETE FROM feedback WHERE student_id = ?').run(studentId);
    db.prepare('DELETE FROM announcements WHERE author_id = ?').run(studentId);
    db.prepare('DELETE FROM doubt_answers WHERE author_id = ?').run(studentId);
    db.prepare('DELETE FROM doubts WHERE author_id = ?').run(studentId);
    db.prepare('DELETE FROM notifications WHERE user_id = ?').run(studentId);
    db.prepare('DELETE FROM users WHERE id = ?').run(studentId);
    db.exec('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: 'Could not delete student account.' });
  }
});

// --- Admin Professor Account Management ---
app.get('/api/admin/professors', requireRole('admin'), (req, res) => {
  const professors = db
    .prepare(`
      SELECT id, name, email, department, authority, created_at
      FROM users
      WHERE role = 'professor'
      ORDER BY id ASC
    `)
    .all();
  res.json(professors);
});

app.post('/api/admin/professors', requireRole('admin'), (req, res) => {
  const { name, email, password, department } = req.body;
  if (!isValidText(name, 2, 80) || !isValidText(department, 2, 80)) {
    return res.status(400).json({ error: 'Name and branch must be 2–80 characters.' });
  }
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim()) || email.trim().length > 120) {
    return res.status(400).json({ error: 'Please provide a valid login email.' });
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
  }

  const branchRow = db
    .prepare('SELECT name FROM branches WHERE name = ?')
    .get(department.trim());
  if (!branchRow) {
    return res.status(400).json({ error: 'Please select a valid branch from the dropdown.' });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare(
      'INSERT INTO users (name, email, password_hash, role, department, semester) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(name.trim(), normalizedEmail, passwordHash, 'professor', branchRow.name, null);

  res.status(201).json({
    id: info.lastInsertRowid,
    name: name.trim(),
    email: normalizedEmail,
    department: branchRow.name,
  });
});

// Privacy: admin cannot reset professor passwords; professors use self-service Forgot Password OTP.
app.delete('/api/admin/professors/:id', requireRole('admin'), (req, res) => {
  const profId = Number(req.params.id);
  const target = db
    .prepare('SELECT id, role FROM users WHERE id = ?')
    .get(profId);
  if (!target || target.role !== 'professor') {
    return res.status(404).json({ error: 'Professor account not found.' });
  }
  try {
    db.prepare('DELETE FROM users WHERE id = ?').run(profId);
    res.json({ ok: true });
  } catch (err) {
    res.status(409).json({
      error: 'This professor has existing polls, doubts, or replies and cannot be deleted. You can reset their password instead.',
    });
  }
});

function resolvePositionValue(rawAuthority) {
  if (!rawAuthority || rawAuthority === 'none') return { valid: true, value: null };
  const name = String(rawAuthority).trim();
  const pos = db.prepare('SELECT name FROM positions WHERE name = ?').get(name);
  if (!pos) return { valid: false, value: null };
  return { valid: true, value: pos.name };
}

app.patch('/api/admin/students/:id/authority', requireRole('admin'), (req, res) => {
  const targetId = Number(req.params.id);
  const target = db
    .prepare("SELECT id, name, email, role, authority FROM users WHERE id = ? AND role IN ('student', 'professor')")
    .get(targetId);

  if (!target) {
    return res.status(404).json({ error: 'Student or professor account not found.' });
  }

  const parsed = resolvePositionValue(req.body.authority);
  if (!parsed.valid) {
    return res.status(400).json({ error: 'Invalid position. Create the position first.' });
  }

  const nextAuthority = parsed.value;
  db.prepare('UPDATE users SET authority = ? WHERE id = ?').run(nextAuthority, targetId);

  if (target.authority !== nextAuthority) {
    if (nextAuthority) {
      createNotification(
        targetId,
        `Position Assigned: ${nextAuthority}`,
        `College Administration assigned you the position of ${nextAuthority}.`
      );
    } else if (target.authority) {
      createNotification(
        targetId,
        'Position Removed',
        `Your ${target.authority} position was removed by College Administration.`
      );
    }
  }

  res.json({ ok: true, id: targetId, authority: nextAuthority });
});

app.post('/api/admin/assign-by-email', requireRole('admin'), (req, res) => {
  const { email, authority } = req.body;
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
    return res.status(400).json({ error: 'Please enter a valid email.' });
  }
  const target = db
    .prepare("SELECT id, name, email, role, authority FROM users WHERE email = ? AND role IN ('student', 'professor')")
    .get(email.trim().toLowerCase());

  if (!target) {
    return res.status(404).json({
      error: 'No student or professor account found with that email.',
    });
  }

  const parsed = resolvePositionValue(authority);
  if (!parsed.valid) {
    return res.status(400).json({ error: 'Invalid position. Create the position first.' });
  }

  const nextAuthority = parsed.value;
  db.prepare('UPDATE users SET authority = ? WHERE id = ?').run(nextAuthority, target.id);

  if (target.authority !== nextAuthority) {
    if (nextAuthority) {
      createNotification(
        target.id,
        `Position Assigned: ${nextAuthority}`,
        `College Administration assigned you the position of ${nextAuthority}.`
      );
    } else if (target.authority) {
      createNotification(
        target.id,
        'Position Removed',
        `Your ${target.authority} position was removed by College Administration.`
      );
    }
  }

  res.json({ ok: true, user: { ...target, authority: nextAuthority } });
});

// --- Overview Route ---
app.get('/api/overview', (req, res) => {
  cleanupExpiredDoubts();
  const solvedDoubts = db.prepare('SELECT COUNT(*) AS count FROM doubts WHERE resolved = 1').get().count;
  const openDoubts = db.prepare('SELECT COUNT(*) AS count FROM doubts WHERE resolved = 0').get().count;
  const elections = db.prepare('SELECT COUNT(*) AS count FROM election_positions').get().count;
  const feedbackCount = db.prepare('SELECT COUNT(*) AS count FROM feedback').get().count;
  const announcementsCount = db.prepare('SELECT COUNT(*) AS count FROM announcements').get().count;

  res.json({ solvedDoubts, openDoubts, elections, feedbackCount, announcementsCount });
});

// --- Private Profile Route (Strictly Self-Only via Session) ---
app.get('/api/profile/me', requireAuth, (req, res) => {
  cleanupExpiredDoubts();
  const userId = req.session.user.id;

  const user = db
    .prepare('SELECT id, name, email, role, department, authority, semester, created_at FROM users WHERE id = ?')
    .get(userId);

  if (user && user.role === 'admin') {
    const studentsCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'student'").get().count;
    const professorsCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'professor'").get().count;
    const coordinatorsCount = db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'student' AND authority IS NOT NULL")
      .get().count;
    const subjectsCount = db.prepare('SELECT COUNT(*) AS count FROM subjects').get().count;
    const announcementsCount = db.prepare('SELECT COUNT(*) AS count FROM announcements').get().count;

    const myAnnouncements = db
      .prepare(`
        SELECT id, title, category, event_date, venue, body, created_at
        FROM announcements
        WHERE author_id = ?
        ORDER BY created_at DESC
      `)
      .all(userId);

    const subjectsBySemester = db
      .prepare(`
        SELECT semester, COUNT(*) AS count
        FROM subjects
        GROUP BY semester
        ORDER BY semester ASC
      `)
      .all();

    return res.json({
      user,
      isAdmin: true,
      adminStats: {
        studentsCount,
        professorsCount,
        coordinatorsCount,
        subjectsCount,
        announcementsCount,
      },
      myAnnouncements,
      subjectsBySemester,
    });
  }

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

const MAX_DOUBTS_PER_USER = 25;

app.post('/api/doubts', requireAuth, (req, res) => {
  cleanupExpiredDoubts();
  const existingCount = db
    .prepare('SELECT COUNT(*) AS count FROM doubts WHERE author_id = ?')
    .get(req.session.user.id).count;
  if (existingCount >= MAX_DOUBTS_PER_USER) {
    return res.status(400).json({
      error: `You have reached the maximum limit of ${MAX_DOUBTS_PER_USER} saved doubts. Delete older doubts from My Profile to post a new one.`,
    });
  }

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

  notifyAllStudentsAndProfs(
    req.session.user.id,
    `New Doubt: ${subject.trim()}`,
    title.trim()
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

app.delete('/api/doubts/:id', requireAuth, (req, res) => {
  const doubtId = Number(req.params.id);
  const doubt = db.prepare('SELECT id, author_id FROM doubts WHERE id = ?').get(doubtId);
  if (!doubt) {
    return res.status(404).json({ error: 'Doubt not found.' });
  }
  if (req.session.user.id !== doubt.author_id) {
    return res.status(403).json({ error: 'Only the person who asked this doubt can delete it.' });
  }
  // Permanently delete doubt (answers & votes cascade automatically)
  db.prepare('DELETE FROM doubts WHERE id = ?').run(doubtId);
  res.json({ ok: true, deleted: true });
});

// --- Senate Elections Routes (Login required to view status) ---
app.get('/api/elections', (req, res) => {
  if (!req.session.user) {
    return res.json({ locked: true, elections: [] });
  }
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

  const userId = req.session.user.id;
  const userVoteStmt = db.prepare(
    'SELECT candidate_id FROM votes WHERE position_id = ? AND voter_id = ?'
  );

  const result = positions.map((p) => {
    const candidates = candidateStmt.all(p.id);
    const totalVotes = candidates.reduce((sum, c) => sum + c.votes, 0);
    const myVote = userVoteStmt.get(p.id, userId);
    return {
      ...p,
      candidates,
      totalVotes,
      userVotedCandidateId: myVote ? myVote.candidate_id : null,
    };
  });

  res.json({ locked: false, elections: result });
});

app.post('/api/elections', requireRole('admin'), (req, res) => {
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

// --- Subject Feedback Routes (Branch-scoped visibility) ---
app.get('/api/feedback', (req, res) => {
  const user = req.session.user || null;
  if (!user) {
    return res.json({ summary: [], entries: [], locked: true });
  }

  let summary;
  let entries;
  if (user.role === 'admin') {
    summary = db
      .prepare(`
        SELECT subject, branch, ROUND(AVG(rating), 2) AS avg_rating, COUNT(*) AS total
        FROM feedback
        GROUP BY subject, branch
        ORDER BY branch ASC, subject ASC
      `)
      .all();

    entries = db
      .prepare(`
        SELECT f.id, f.subject, f.branch, f.rating, f.comment, f.is_anonymous, f.created_at,
               CASE WHEN f.is_anonymous = 1 THEN 'Anonymous Student' ELSE u.name END AS student_name
        FROM feedback f
        JOIN users u ON f.student_id = u.id
        ORDER BY f.created_at DESC
      `)
      .all();
  } else {
    // Students and professors only see feedback for their own branch
    const userBranch = user.department || '';
    summary = db
      .prepare(`
        SELECT subject, branch, ROUND(AVG(rating), 2) AS avg_rating, COUNT(*) AS total
        FROM feedback
        WHERE branch = ?
        GROUP BY subject
        ORDER BY subject ASC
      `)
      .all(userBranch);

    entries = db
      .prepare(`
        SELECT f.id, f.subject, f.branch, f.rating, f.comment, f.is_anonymous, f.created_at,
               CASE WHEN f.is_anonymous = 1 THEN 'Anonymous Student' ELSE u.name END AS student_name
        FROM feedback f
        JOIN users u ON f.student_id = u.id
        WHERE f.branch = ?
        ORDER BY f.created_at DESC
      `)
      .all(userBranch);
  }

  res.json({ summary, entries, locked: false, branch: user.role === 'admin' ? 'All Branches' : user.department });
});

// --- Admin Moderation Routes (View & delete any obscene doubts or reviews) ---
app.get('/api/admin/moderation', requireRole('admin'), (req, res) => {
  cleanupExpiredDoubts();
  const doubts = db
    .prepare(`
      SELECT d.id, d.subject, d.title, d.body, d.image_data, d.is_anonymous, d.resolved, d.created_at,
             u.name AS author_name, u.email AS author_email, u.department AS author_branch
      FROM doubts d
      JOIN users u ON d.author_id = u.id
      ORDER BY d.created_at DESC
    `)
    .all();

  const feedback = db
    .prepare(`
      SELECT f.id, f.subject, f.rating, f.comment, f.is_anonymous, f.created_at,
             u.name AS student_name, u.email AS student_email, u.department AS student_branch
      FROM feedback f
      JOIN users u ON f.student_id = u.id
      ORDER BY f.created_at DESC
    `)
    .all();

  res.json({ doubts, feedback });
});

app.delete('/api/admin/doubts/:id', requireRole('admin'), (req, res) => {
  const info = db.prepare('DELETE FROM doubts WHERE id = ?').run(Number(req.params.id));
  if (!info.changes) {
    return res.status(404).json({ error: 'Doubt not found.' });
  }
  res.json({ ok: true });
});

app.delete('/api/admin/feedback/:id', requireRole('admin'), (req, res) => {
  const info = db.prepare('DELETE FROM feedback WHERE id = ?').run(Number(req.params.id));
  if (!info.changes) {
    return res.status(404).json({ error: 'Review not found.' });
  }
  res.json({ ok: true });
});

app.post('/api/feedback', requireRole('student'), (req, res) => {
  const { subjectId, rating, comment, isAnonymous } = req.body;
  const numRating = Number(rating);
  const subId = Number(subjectId);

  if (!Number.isInteger(subId) || !isValidText(comment, 2, 2000) || !(numRating >= 1 && numRating <= 5)) {
    return res.status(400).json({ error: 'Select a valid subject, rating (1–5), and comment.' });
  }

  const subjectRow = db
    .prepare('SELECT id, name, semester, branch FROM subjects WHERE id = ?')
    .get(subId);
  if (!subjectRow) {
    return res.status(404).json({ error: 'Selected subject does not exist.' });
  }

  const studentRow = db
    .prepare('SELECT semester, department FROM users WHERE id = ?')
    .get(req.session.user.id);
  const currentSem = studentRow && studentRow.semester ? Number(studentRow.semester) : 1;
  const studentBranch = studentRow ? studentRow.department : '';

  if (subjectRow.branch !== 'All Branches' && subjectRow.branch !== studentBranch) {
    return res.status(403).json({
      error: `This subject belongs to ${subjectRow.branch}, not your branch (${studentBranch}).`,
    });
  }
  if (subjectRow.semester > currentSem) {
    return res.status(403).json({
      error: `You are in Semester ${currentSem}. You can only review subjects up to Semester ${currentSem}.`,
    });
  }

  db.prepare(
    'INSERT INTO feedback (student_id, subject, branch, rating, comment, is_anonymous) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    req.session.user.id,
    subjectRow.name,
    studentBranch,
    numRating,
    comment.trim(),
    isAnonymous ? 1 : 0
  );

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
