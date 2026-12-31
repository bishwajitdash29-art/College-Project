# Open Campus

A full-stack college portal built with **HTML, CSS, JavaScript, Node.js, Express, and SQLite (`node:sqlite`)**.  
Supports **Admin**, **Professor**, and **Student** workflows—including academic doubts, student senate elections, club announcements, semester-gated subject feedback, custom positions, and content moderation.

---

## Features

### College Administration (`Admin Panel`)
- **Admin-provisioned accounts:** Public signup is disabled; only the admin can create student and professor login accounts.
- **Student Directory (`Students & Roles`):** Compact searchable table with **semester filter (1–8)**, **All / Assigned** filter, full **Edit** modal (name, email, branch, semester, position, password reset), and atomic **Delete** for graduated students.
- **Faculty Management (`Professors`):** Create professor accounts, assign positions, reset passwords, or delete accounts.
- **Custom Positions (`Positions`):** Create custom positions (e.g., *Sports Coordinator*, *Cultural Coordinator*, *Hostel Warden*) with optional announcement permissions and assign them to any student or professor.
- **Branch & Subject Management (`Branches` / `Subjects`):** Define college branches and map subjects by **branch + semester (1–8)**.
- **Moderation (`Moderation`):** Review and permanently delete inappropriate doubts or subject reviews (admin sees real authors even for anonymous posts).
- **Dedicated Admin Profile:** Overview stats, admin-posted announcements, subject counts by semester, and password change.

### Doubts Forum
- Ask doubts with optional **image attachments** (PNG, JPG, GIF, or WebP up to 3 MB).
- Choose to **ask or answer anonymously** (backend hides name & role; non-anonymous authors don't see anonymous reply on their own doubt).
- **Auto-expire timer** chosen by the asker (**30 mins – 2 days**) with live countdown badges and automatic server cleanup.
- **Mark Answered & Archive:** Only the asker can mark a doubt answered—it leaves the public feed immediately and stays archived in their private profile.
- **25-doubt storage quota** per user with a progress bar and permanent delete option.
- **Answer Upvote / Downvote** with toggle support, sorted by highest score first.
- Guests can browse doubts and are prompted to sign in when attempting to ask, reply, or vote.

### Announcements
- Club/position coordinators with announcement permission and College Admin can publish upcoming events (category, date/time, venue, details) and delete posts.

### Student Senate Elections
- Professors launch election polls with candidates.
- Students vote **once per position**, enforced at the database level (`UNIQUE(position_id, voter_id)`), with live percentage progress bars.

### Subject Feedback
- Students rate subjects (1–5 stars) with optional anonymity.
- **Branch & semester gating:** Students can only review subjects belonging to their **branch** (or `All Branches`) up to their **current semester**—enforced on both frontend and backend.
- Aggregated average ratings shown per subject.

### Private Profile & Notifications
- Self-only `/api/profile/me` dashboard (never accepts a user ID from the URL).
- Persistent **authority notifications** saved in SQLite with an unread count badge in the navbar, plus self-service **Change Password**.

---

## Tech Stack
- **Frontend:** Vanilla HTML5, CSS3, JavaScript (`Plus Jakarta Sans` + `Inter` fonts)
- **Backend:** Node.js 24, Express 4, `express-session`, `bcryptjs`
- **Database:** Built-in SQLite via `node:sqlite` (zero native C++ build tools required)

---

## Security Highlights
- Password hashing with `bcryptjs` (cost 10)
- HTTP-only, `SameSite=Lax` session cookies (`secure` automatically enabled in `production`)
- **100% parameterized SQL queries** (`?` placeholders) — no SQL injection
- Output escaping (`escapeHtml`) across rendered user content — XSS protection
- Security HTTP headers (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`)
- In-memory sliding-window rate limiting on auth & API routes
- Strict server-side role, ownership, branch, and semester checks
- Database-level `CHECK`, `UNIQUE`, and foreign key constraints + transactions

---

## Project Structure

```text
open-campus/
├── package.json
├── server.js          # Express server, SQLite schema, migrations, API routes
├── .gitignore         # Ignores node_modules/, campus.db, and .env
└── public/
    ├── index.html     # App shell, expandable menu drawer, tabs & modals
    ├── styles.css     # Multi-color responsive theme & compact data tables
    └── app.js         # Client state, API calls, rendering & live timers
```

---

## Run Locally

**Requirements:** Node.js **24+** (uses built-in `node:sqlite`)

```powershell
npm install
npm start
```

Open `http://localhost:3000`.

### Default Local Admin Account
Seeded automatically when `campus.db` is created:
- **Email:** `admin@campus.edu`
- **Password:** `Admin@Campus2026`

To reset all test/demo data back to a clean state (keeping only the default admin and starter branches):
```powershell
Stop-Process -Name node -Force -ErrorAction SilentlyContinue
Remove-Item "campus.db" -Force
npm start
```

---

## Environment Variables (Production / Render)

| Variable | Purpose |
| :--- | :--- |
| `NODE_VERSION` | Set to `24` on Render for `node:sqlite` |
| `NODE_ENV` | Set to `production` (enables secure HTTPS cookies) |
| `SESSION_SECRET` | Strong random string to sign session cookies |
| `ADMIN_EMAIL` | Overrides default seeded admin email |
| `ADMIN_PASSWORD` | Overrides default seeded admin password |
| `PORT` | Assigned automatically by host (defaults to `3000`) |

### Deploy on Render
1. Push this repository to GitHub.
2. On [render.com](https://render.com), create a **New Web Service** connected to the repo.
3. **Build Command:** `npm install`
4. **Start Command:** `npm start`
5. Add the environment variables above and deploy.

> **Note:** Render's free tier uses an ephemeral filesystem, so local SQLite data resets on restart/redeploy—ideal for demos and portfolios. For permanent multi-user production hosting, migrate the DB layer to managed PostgreSQL (e.g., Neon or Supabase).
