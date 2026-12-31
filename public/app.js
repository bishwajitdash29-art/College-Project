let currentUser = null;
let authMode = 'login';
let cachedStudents = [];
let cachedProfessors = [];
let cachedPositions = [];
let cachedSubjects = [];
let cachedBranches = [];
let studentFilterMode = 'all';

const formatAuthority = (authority) => {
  if (!authority) return '';
  if (authority === 'sports_coordinator') return 'Sports Coordinator';
  return authority;
};

const escapeHtml = (str = '') =>
  String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

function showToast(message, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.classList.remove('hidden');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

const MAX_DOUBTS_PER_USER = 25;

const TAB_LABELS = {
  home: 'Home',
  announcements: 'Announcements',
  doubts: 'Doubts',
  elections: 'Senate Elections',
  feedback: 'Subject Feedback',
  profile: 'My Profile',
  admin: 'Admin Panel',
};

function setMenuOpen(isOpen) {
  const drawer = document.getElementById('appMenuDrawer');
  const backdrop = document.getElementById('appMenuBackdrop');
  const btn = document.getElementById('menuToggleBtn');
  drawer.classList.toggle('hidden', !isOpen);
  backdrop.classList.toggle('hidden', !isOpen);
  btn.setAttribute('aria-expanded', String(isOpen));
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });
  const labelEl = document.getElementById('currentTabLabel');
  if (labelEl) labelEl.textContent = TAB_LABELS[tabName] || 'Menu';
  setMenuOpen(false);
  refreshAll();
}

// --- Expandable App Menu Listeners ---
document.getElementById('menuToggleBtn').addEventListener('click', () => {
  const isHidden = document.getElementById('appMenuDrawer').classList.contains('hidden');
  setMenuOpen(isHidden);
});
document.getElementById('menuCloseBtn').addEventListener('click', () => setMenuOpen(false));
document.getElementById('appMenuBackdrop').addEventListener('click', () => setMenuOpen(false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') setMenuOpen(false);
});

// --- Tabs ---
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// --- Auth UI (Login Only — Accounts Created by Admin) ---
let forgotEmailCache = '';

function showLoginView() {
  document.getElementById('authModalTitle').textContent = 'Sign In';
  document.getElementById('authForm').classList.remove('hidden');
  document.getElementById('forgotForm').classList.add('hidden');
  document.getElementById('resetForm').classList.add('hidden');
}

function showForgotPasswordView() {
  document.getElementById('authModalTitle').textContent = 'Reset Password';
  document.getElementById('authForm').classList.add('hidden');
  document.getElementById('forgotForm').classList.remove('hidden');
  document.getElementById('resetForm').classList.add('hidden');
}

function openAuthModal(mode = 'login', notice = '') {
  authMode = 'login';
  document.getElementById('authModal').classList.remove('hidden');
  showLoginView();
  document.getElementById('authSubmitBtn').textContent = 'Sign In';
  const noticeEl = document.getElementById('authModalNotice');
  if (noticeEl) {
    noticeEl.textContent = notice;
    noticeEl.classList.toggle('hidden', !notice);
  }
}

document.getElementById('forgotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    forgotEmailCache = document.getElementById('forgotEmail').value.trim();
    const res = await api('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: forgotEmailCache }),
    });
    document.getElementById('resetNotice').textContent = res.message;
    document.getElementById('forgotForm').classList.add('hidden');
    document.getElementById('resetForm').classList.remove('hidden');
    showToast('Reset code generated!');
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('resetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await api('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        email: forgotEmailCache,
        code: document.getElementById('resetCode').value.trim(),
        newPassword: document.getElementById('resetNewPassword').value,
      }),
    });
    e.target.reset();
    showLoginView();
    showToast(res.message);
  } catch (err) {
    showToast(err.message, true);
  }
});

function closeAuthModal() {
  document.getElementById('authModal').classList.add('hidden');
  document.getElementById('authForm').reset();
  const pwInput = document.getElementById('authPassword');
  const pwBtn = document.getElementById('togglePasswordBtn');
  if (pwInput) pwInput.type = 'password';
  if (pwBtn) {
    pwBtn.textContent = '👁';
    pwBtn.setAttribute('aria-label', 'Show password');
    pwBtn.setAttribute('title', 'Show password');
  }
  const noticeEl = document.getElementById('authModalNotice');
  if (noticeEl) {
    noticeEl.textContent = '';
    noticeEl.classList.add('hidden');
  }
}

document.getElementById('togglePasswordBtn').addEventListener('click', () => {
  const pwInput = document.getElementById('authPassword');
  const pwBtn = document.getElementById('togglePasswordBtn');
  const show = pwInput.type === 'password';
  pwInput.type = show ? 'text' : 'password';
  pwBtn.textContent = show ? '🙈' : '👁';
  pwBtn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  pwBtn.setAttribute('title', show ? 'Hide password' : 'Show password');
});

document.getElementById('authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const email = document.getElementById('authEmail').value;
    const password = document.getElementById('authPassword').value;
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    showToast('Welcome back!');
    currentUser = data.user;
    closeAuthModal();
    renderAuthState();
    switchTab('profile');
  } catch (err) {
    showToast(err.message, true);
  }
});

async function logout() {
  await api('/api/auth/logout', { method: 'POST' });
  currentUser = null;
  renderAuthState();
  refreshAll();
  showToast('Logged out.');
}

function renderAuthState() {
  const area = document.getElementById('authArea');
  const heroActions = document.getElementById('heroActions');

  if (currentUser) {
    area.innerHTML = `
      <button class="profile-chip" onclick="switchTab('profile')" title="Open My Profile">
        ${escapeHtml(currentUser.name)}
      </button>
      <button class="btn btn-secondary btn-sm" onclick="logout()">Logout</button>
    `;
    heroActions.classList.add('hidden');
  } else {
    area.innerHTML = `
      <button class="btn btn-primary btn-sm" onclick="openAuthModal('login')">Sign In</button>
    `;
    heroActions.classList.remove('hidden');
    if (
      document.getElementById('tab-profile').classList.contains('active') ||
      document.getElementById('tab-admin').classList.contains('active')
    ) {
      switchTab('home');
    }
  }

  const isAdmin = Boolean(currentUser && currentUser.role === 'admin');
  const canAnnounce = Boolean(
    currentUser && (currentUser.role === 'admin' || currentUser.can_announce || currentUser.authority === 'sports_coordinator')
  );

  document.getElementById('profileNavBtn').classList.toggle('hidden', !currentUser);
  document.getElementById('adminNavBtn').classList.toggle('hidden', !isAdmin);
  document.getElementById('announcementForm').classList.toggle('hidden', !canAnnounce);
  document.getElementById('doubtGuestPrompt').classList.toggle('hidden', Boolean(currentUser));
  document.getElementById('doubtForm').classList.toggle('hidden', !currentUser);
  document
    .getElementById('electionForm')
    .classList.toggle('hidden', !currentUser || currentUser.role !== 'admin');
  document
    .getElementById('feedbackForm')
    .classList.toggle('hidden', !currentUser || currentUser.role !== 'student');
}

// --- Overview ---
async function loadOverview() {
  const data = await api('/api/overview');
  document.getElementById('statAnnouncements').textContent = data.announcementsCount || 0;
  document.getElementById('statDoubts').textContent = data.openDoubts;
  document.getElementById('statElections').textContent = data.elections;
  document.getElementById('statFeedback').textContent = data.feedbackCount;
}

// --- Announcements ---
async function loadAnnouncements() {
  const list = await api('/api/announcements');
  const container = document.getElementById('announcementsList');

  if (!list.length) {
    container.innerHTML =
      '<div class="card"><p class="meta">Nothing posted yet.</p></div>';
    return;
  }

  container.innerHTML = list
    .map((a) => {
      const posterBadge =
        a.author_role === 'admin'
          ? '<span class="badge badge-admin">Admin</span>'
          : '<span class="badge badge-sports">Sports Coordinator</span>';

      return `
        <article class="card">
          <div class="card-badges">
            <span class="badge badge-announce">${escapeHtml(a.category)}</span>
            ${posterBadge}
            ${a.event_date ? `<span class="badge badge-timer">${escapeHtml(a.event_date)}</span>` : ''}
            ${a.venue ? `<span class="badge">${escapeHtml(a.venue)}</span>` : ''}
          </div>
          <h3>${escapeHtml(a.title)}</h3>
          <p class="meta">By ${escapeHtml(a.author_name)}</p>
          <p>${escapeHtml(a.body)}</p>
          ${
            a.can_delete
              ? `<button class="btn btn-secondary btn-sm" style="margin-top:0.75rem" onclick="deleteAnnouncement(${a.id})">Delete</button>`
              : ''
          }
        </article>`;
    })
    .join('');
}

document.getElementById('announcementForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/announcements', {
      method: 'POST',
      body: JSON.stringify({
        title: document.getElementById('annTitle').value,
        category: document.getElementById('annCategory').value,
        eventDate: document.getElementById('annDate').value,
        venue: document.getElementById('annVenue').value,
        body: document.getElementById('annBody').value,
      }),
    });
    e.target.reset();
    showToast('Announcement published!');
    loadAnnouncements();
    loadOverview();
  } catch (err) {
    showToast(err.message, true);
  }
});

async function deleteAnnouncement(id) {
  try {
    await api(`/api/announcements/${id}`, { method: 'DELETE' });
    showToast('Announcement removed.');
    loadAnnouncements();
    loadOverview();
  } catch (err) {
    showToast(err.message, true);
  }
}

// --- Admin Sub-tabs & Student Filter ---
document.querySelectorAll('.subtab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.adminTab;
    document.querySelectorAll('.subtab-btn').forEach((b) =>
      b.classList.toggle('active', b === btn)
    );
    document.querySelectorAll('.admin-subpanel').forEach((p) =>
      p.classList.toggle('active', p.id === `admin-sub-${target}`)
    );
  });
});

document.querySelectorAll('.filter-pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    studentFilterMode = pill.dataset.studentFilter;
    document.querySelectorAll('.filter-pill').forEach((p) =>
      p.classList.toggle('active', p === pill)
    );
    renderAdminStudents(document.getElementById('studentSearch').value || '');
  });
});

// --- Positions (Admin-created roles assignable to students & professors) ---
async function loadPositions() {
  cachedPositions = await api('/api/positions');
  const assignSelect = document.getElementById('assignRole');
  if (assignSelect) {
    assignSelect.innerHTML =
      cachedPositions
        .map((p) => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)}</option>`)
        .join('') + '<option value="none">Remove position</option>';
  }
  const container = document.getElementById('adminPositionsList');
  if (container) {
    container.innerHTML = cachedPositions.length
      ? cachedPositions
          .map(
            (p) => `
          <div class="summary-pill subject-pill">
            <div>
              <strong>${escapeHtml(p.name)}</strong>
              ${p.can_announce ? '<span class="badge badge-sports" style="margin-left:0.35rem">Can Announce</span>' : ''}
            </div>
            <button type="button" class="btn btn-danger btn-sm" onclick="deletePosition(${p.id})">Delete</button>
          </div>`
          )
          .join('')
      : '<p class="meta">No positions created yet.</p>';
  }
}

document.getElementById('createPositionForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/admin/positions', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('newPositionName').value,
        canAnnounce: document.getElementById('newPositionCanAnnounce').checked,
      }),
    });
    e.target.reset();
    showToast('Position created!');
    await Promise.all([loadPositions(), loadAdminStudents(), loadAdminProfessors()]);
  } catch (err) {
    showToast(err.message, true);
  }
});

async function deletePosition(id) {
  if (!confirm('Delete this position? Users holding it will have it removed.')) return;
  try {
    await api(`/api/admin/positions/${id}`, { method: 'DELETE' });
    showToast('Position deleted.');
    await Promise.all([loadPositions(), loadAdminStudents(), loadAdminProfessors()]);
  } catch (err) {
    showToast(err.message, true);
  }
}

document.getElementById('createStudentForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/admin/students', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('stuNewName').value,
        department: document.getElementById('stuNewDept').value,
        semester: Number(document.getElementById('stuNewSem').value),
        email: document.getElementById('stuNewEmail').value,
        password: document.getElementById('stuNewPassword').value,
      }),
    });
    e.target.reset();
    showToast('Student account created!');
    await Promise.all([loadAdminStudents(), loadOverview()]);
  } catch (err) {
    showToast(err.message, true);
  }
});

function buildPositionOptions(selectedValue) {
  return (
    '<option value="none">No position</option>' +
    cachedPositions
      .map(
        (p) =>
          `<option value="${escapeHtml(p.name)}" ${selectedValue === p.name ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
      )
      .join('')
  );
}

// --- Admin Authority Management (Dropdown selector: slab shown only when selected) ---
function renderAdminStudents(filterText = '') {
  const container = document.getElementById('adminStudentsList');
  const dropdown = document.getElementById('studentSelectDropdown');
  const q = filterText.trim().toLowerCase();
  const semFilter = document.getElementById('studentSemFilter')?.value || 'all';

  const filtered = cachedStudents.filter((s) => {
    if (studentFilterMode === 'assigned' && !s.authority) return false;
    if (semFilter !== 'all' && String(s.semester || 1) !== semFilter) return false;
    return (
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.email.toLowerCase().includes(q) ||
      s.department.toLowerCase().includes(q)
    );
  });

  if (dropdown) {
    const prevVal = dropdown.value;
    dropdown.innerHTML =
      `<option value="">Select a student (${filtered.length} found)...</option>` +
      filtered
        .map(
          (s) =>
            `<option value="${s.id}">${escapeHtml(s.name)} — Sem ${s.semester || 1} (${escapeHtml(s.department)})</option>`
        )
        .join('');
    if (filtered.some((s) => String(s.id) === prevVal)) {
      dropdown.value = prevVal;
    } else {
      dropdown.value = '';
    }
    renderSelectedStudentSlab(dropdown.value);
  } else {
    container.innerHTML = '';
  }
}

function renderSelectedStudentSlab(selectedId) {
  const container = document.getElementById('adminStudentsList');
  if (!container) return;
  if (!selectedId) {
    container.innerHTML = '';
    return;
  }
  const s = cachedStudents.find((x) => String(x.id) === String(selectedId));
  if (!s) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = `
    <article class="card student-row">
      <div>
        <div class="card-badges">
          <span class="badge">${escapeHtml(s.department)}</span>
          <span class="badge badge-timer">Sem ${s.semester || 1}</span>
          ${s.authority ? `<span class="badge badge-sports">${escapeHtml(formatAuthority(s.authority))}</span>` : ''}
        </div>
        <h4>${escapeHtml(s.name)}</h4>
        <p class="meta">${escapeHtml(s.email)}</p>
      </div>
      <div class="student-actions" style="display:flex; gap:0.45rem; flex-wrap:wrap; align-items:center;">
        <button type="button" class="btn btn-secondary btn-sm" onclick="openEditStudentModal(${s.id})">Edit</button>
        <button type="button" class="btn btn-danger btn-sm" onclick="deleteStudentAccount(${s.id}, '${escapeHtml(s.name)}')">Delete</button>
      </div>
    </article>`;
}

document.getElementById('studentSelectDropdown').addEventListener('change', (e) => {
  renderSelectedStudentSlab(e.target.value);
});

document.getElementById('studentSemFilter').addEventListener('change', () => {
  renderAdminStudents(document.getElementById('studentSearch').value || '');
});

function openEditStudentModal(studentId) {
  const s = cachedStudents.find((x) => x.id === studentId);
  if (!s) return;
  document.getElementById('editStuId').value = s.id;
  document.getElementById('editStuName').value = s.name;
  document.getElementById('editStuEmail').value = s.email;
  document.getElementById('editStuDept').value = s.department;
  document.getElementById('editStuSem').value = String(s.semester || 1);
  document.getElementById('editStuPosition').innerHTML = buildPositionOptions(s.authority);
  document.getElementById('editStudentModal').classList.remove('hidden');
}

function closeEditStudentModal() {
  document.getElementById('editStudentModal').classList.add('hidden');
  document.getElementById('editStudentForm').reset();
}

document.getElementById('editStudentForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = Number(document.getElementById('editStuId').value);
  try {
    await api(`/api/admin/students/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: document.getElementById('editStuName').value,
        email: document.getElementById('editStuEmail').value,
        department: document.getElementById('editStuDept').value,
        semester: Number(document.getElementById('editStuSem').value),
        authority: document.getElementById('editStuPosition').value,
      }),
    });
    closeEditStudentModal();
    showToast('Student updated!');
    await Promise.all([loadAdminStudents(), loadModeration()]);
  } catch (err) {
    showToast(err.message, true);
  }
});

async function deleteStudentAccount(studentId, studentName) {
  if (!confirm(`Permanently delete ${studentName}'s account and all their activity? This cannot be undone.`)) {
    return;
  }
  try {
    await api(`/api/admin/students/${studentId}`, { method: 'DELETE' });
    showToast(`${studentName}'s account deleted.`);
    await Promise.all([loadAdminStudents(), loadOverview(), loadDoubts(), loadModeration()]);
  } catch (err) {
    showToast(err.message, true);
  }
}

let selectedElectionCandidates = [];

function renderElectionCandidatePicker() {
  const picker = document.getElementById('electionCandidatePicker');
  if (!picker) return;
  picker.innerHTML =
    '<option value="">Select a student...</option>' +
    cachedStudents
      .map(
        (s) =>
          `<option value="${s.id}">${escapeHtml(s.name)} — Sem ${s.semester || 1} (${escapeHtml(s.department)})</option>`
      )
      .join('');
}

function renderSelectedCandidates() {
  const container = document.getElementById('selectedCandidatesList');
  if (!container) return;
  if (!selectedElectionCandidates.length) {
    container.innerHTML = '<p class="meta" style="margin:0">No candidates selected yet.</p>';
    return;
  }
  container.innerHTML = selectedElectionCandidates
    .map(
      (c) => `
      <span class="cand-chip">
        ${escapeHtml(c.name)}
        <button type="button" onclick="removeCandidateChip(${c.id})" aria-label="Remove ${escapeHtml(c.name)}">×</button>
      </span>`
    )
    .join('');
}

function addCandidateFromDropdown() {
  const picker = document.getElementById('electionCandidatePicker');
  const studentId = Number(picker.value);
  if (!studentId) {
    showToast('Select a student first.', true);
    return;
  }
  if (selectedElectionCandidates.some((c) => c.id === studentId)) {
    showToast('Student is already added.', true);
    return;
  }
  const s = cachedStudents.find((x) => x.id === studentId);
  if (!s) return;
  selectedElectionCandidates.push({ id: s.id, name: s.name });
  picker.value = '';
  renderSelectedCandidates();
}

function removeCandidateChip(studentId) {
  selectedElectionCandidates = selectedElectionCandidates.filter((c) => c.id !== studentId);
  renderSelectedCandidates();
}

async function loadAdminStudents() {
  if (!currentUser || currentUser.role !== 'admin') return;
  cachedStudents = await api('/api/admin/students');
  const q = document.getElementById('studentSearch').value || '';
  renderAdminStudents(q);
  renderElectionCandidatePicker();
  renderSelectedCandidates();
}

async function setStudentAuthority(userId, authority) {
  try {
    await api(`/api/admin/students/${userId}/authority`, {
      method: 'PATCH',
      body: JSON.stringify({ authority }),
    });
    showToast(authority === 'none' ? 'Position removed.' : `Assigned: ${authority}`);
    await Promise.all([loadAdminStudents(), loadAdminProfessors()]);
  } catch (err) {
    showToast(err.message, true);
  }
}

document.getElementById('studentSearch').addEventListener('input', (e) => {
  renderAdminStudents(e.target.value);
});

document.getElementById('assignAuthorityForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const email = document.getElementById('assignEmail').value;
    const authority = document.getElementById('assignRole').value;
    await api('/api/admin/assign-by-email', {
      method: 'POST',
      body: JSON.stringify({ email, authority }),
    });
    e.target.reset();
    showToast('Student authority updated!');
    loadAdminStudents();
  } catch (err) {
    showToast(err.message, true);
  }
});

// --- Doubts ---
function readImageAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    if (file.size > 3 * 1024 * 1024) {
      return reject(new Error('Image must be 3 MB or smaller.'));
    }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function formatRemaining(ms) {
  if (ms <= 0) return 'Expired';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${mins}m ${secs}s left`;
}

function updateCountdowns() {
  const now = Date.now();
  let removedAny = false;
  document.querySelectorAll('.doubt-timer[data-expires-at]').forEach((el) => {
    const expiresAt = Number(el.dataset.expiresAt);
    const remaining = expiresAt - now;
    if (remaining <= 0) {
      const card = el.closest('article.card');
      if (card) card.remove();
      removedAny = true;
    } else {
      el.textContent = `⏱ ${formatRemaining(remaining)}`;
      el.classList.toggle('timer-urgent', remaining < 30 * 60 * 1000);
    }
  });
  if (removedAny) {
    const container = document.getElementById('doubtsList');
    if (container && !container.children.length) {
      container.innerHTML = '<div class="card"><p>No open doubts right now.</p></div>';
    }
    loadOverview();
  }
}

setInterval(updateCountdowns, 1000);

async function loadDoubts() {
  const doubts = await api('/api/doubts');
  const container = document.getElementById('doubtsList');

  if (!doubts.length) {
    container.innerHTML = '<div class="card"><p>No open doubts right now.</p></div>';
    return;
  }

  container.innerHTML = doubts
    .map((d) => {
      const roleLabel = d.is_anonymous ? 'Anonymous' : d.author_role;
      const imageHtml = d.image_data
        ? `<img class="doubt-img" src="${escapeHtml(d.image_data)}" alt="Question attachment" />`
        : '';
      const remaining = d.expires_at ? d.expires_at - Date.now() : null;
      const timerHtml =
        remaining !== null
          ? `<span class="badge badge-timer doubt-timer ${remaining < 30 * 60 * 1000 ? 'timer-urgent' : ''}" data-expires-at="${d.expires_at}">⏱ ${formatRemaining(remaining)}</span>`
          : '';

      return `
        <article class="card" id="doubt-card-${d.id}">
          <div class="card-badges">
            <span class="badge">${escapeHtml(d.subject)}</span>
            ${d.is_anonymous ? '<span class="badge badge-anon">Anonymous</span>' : ''}
            ${timerHtml}
          </div>
          <h3>${escapeHtml(d.title)}</h3>
          <p class="meta">Asked by ${escapeHtml(d.author_name)} (${escapeHtml(roleLabel)})</p>
          <p>${escapeHtml(d.body)}</p>
          ${imageHtml}
          ${
            d.can_resolve
              ? `<button class="btn btn-secondary btn-sm" style="margin-top:0.65rem" onclick="resolveDoubt(${d.id})">Mark Answered & Remove</button>`
              : ''
          }
          <div class="answers">
            ${
              d.answers.length
                ? d.answers
                    .map((a) => {
                      const badgeCls =
                        a.author_role === 'professor'
                          ? 'badge badge-prof'
                          : a.author_role === 'anonymous'
                          ? 'badge badge-anon'
                          : 'badge';
                      return `
                <div class="answer-item">
                  <div class="answer-head">
                    <div>
                      <strong>${escapeHtml(a.author_name)}</strong>
                      <span class="${badgeCls}">${escapeHtml(a.author_role)}</span>
                    </div>
                    <div class="vote-group">
                      <button
                        type="button"
                        class="vote-btn vote-up ${a.my_vote === 1 ? 'active' : ''}"
                        onclick="voteAnswer(${a.id}, 1)"
                        title="Upvote answer"
                      >▲ <span>${a.upvotes}</span></button>
                      <button
                        type="button"
                        class="vote-btn vote-down ${a.my_vote === -1 ? 'active' : ''}"
                        onclick="voteAnswer(${a.id}, -1)"
                        title="Downvote answer"
                      >▼ <span>${a.downvotes}</span></button>
                    </div>
                  </div>
                  <p>${escapeHtml(a.body)}</p>
                </div>`;
                    })
                    .join('')
                : '<p class="meta">No replies yet.</p>'
            }
          </div>
          ${
            currentUser
              ? `
            <form class="inline-reply" onsubmit="replyDoubt(event, ${d.id})">
              <input type="text" class="reply-text" placeholder="Write a reply..." required />
              <div class="reply-actions">
                ${
                  d.is_author && !d.is_anonymous
                    ? '<span></span>'
                    : `<label class="checkbox-label reply-anon">
                        <input type="checkbox" class="reply-anon-check" />
                        Answer anonymously
                      </label>`
                }
                <button class="btn btn-primary btn-sm" type="submit">Reply</button>
              </div>
            </form>`
              : `
            <div class="guest-reply-bar">
              <span class="meta" style="margin:0">Want to help solve this doubt?</span>
              <button
                type="button"
                class="btn btn-primary btn-sm"
                onclick="openAuthModal('login', 'Sign in to answer this doubt.')"
              >Sign in to Answer</button>
            </div>`
          }
        </article>`;
    })
    .join('');
}

document.getElementById('doubtForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const fileInput = document.getElementById('doubtImage');
    const imageData = await readImageAsDataUrl(fileInput.files[0]);

    await api('/api/doubts', {
      method: 'POST',
      body: JSON.stringify({
        subject: document.getElementById('doubtSubject').value,
        title: document.getElementById('doubtTitle').value,
        body: document.getElementById('doubtBody').value,
        imageData,
        durationMinutes: Number(document.getElementById('doubtDuration').value),
        isAnonymous: document.getElementById('doubtAnon').checked,
      }),
    });
    e.target.reset();
    showToast('Doubt posted!');
    loadDoubts();
    loadOverview();
  } catch (err) {
    showToast(err.message, true);
  }
});

async function replyDoubt(e, doubtId) {
  e.preventDefault();
  const input = e.target.querySelector('.reply-text');
  const anonCheck = e.target.querySelector('.reply-anon-check');
  try {
    await api(`/api/doubts/${doubtId}/answers`, {
      method: 'POST',
      body: JSON.stringify({
        body: input.value,
        isAnonymous: anonCheck ? anonCheck.checked : false,
      }),
    });
    showToast('Reply added!');
    await Promise.all([loadDoubts(), loadProfile()]);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function voteAnswer(answerId, value) {
  if (!currentUser) {
    openAuthModal('login', 'Sign in to upvote or downvote answers.');
    return;
  }
  try {
    await api(`/api/answers/${answerId}/vote`, {
      method: 'POST',
      body: JSON.stringify({ value }),
    });
    await Promise.all([loadDoubts(), loadProfile()]);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function resolveDoubt(doubtId) {
  try {
    await api(`/api/doubts/${doubtId}/resolve`, { method: 'PATCH' });
    // Instantly remove from the public Doubts feed; stays saved in the asker's My Profile archive
    const card = document.getElementById(`doubt-card-${doubtId}`);
    if (card) card.remove();
    const container = document.getElementById('doubtsList');
    if (container && !container.children.length) {
      container.innerHTML = '<div class="card"><p>No open doubts right now.</p></div>';
    }
    showToast('Marked as answered & moved to your private profile!');
    await Promise.all([loadOverview(), loadProfile()]);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function deleteDoubtPermanently(doubtId) {
  if (!confirm('Permanently delete this doubt? This frees up one slot in your 25-doubt limit and cannot be undone.')) {
    return;
  }
  try {
    await api(`/api/doubts/${doubtId}`, { method: 'DELETE' });
    showToast('Doubt permanently deleted.');
    await Promise.all([loadOverview(), loadDoubts(), loadProfile()]);
  } catch (err) {
    showToast(err.message, true);
  }
}

// --- Elections ---
async function loadElections() {
  const data = await api('/api/elections');
  const container = document.getElementById('electionsList');

  if (data && data.locked) {
    container.innerHTML =
      '<div class="card"><p class="meta" style="margin-bottom:0.65rem">Sign in to view election status, live vote counts, and cast your vote.</p><button type="button" class="btn btn-primary btn-sm" onclick="openAuthModal(\'login\', \'Sign in to view senate election status.\')">Sign In</button></div>';
    return;
  }

  const elections = Array.isArray(data) ? data : (data.elections || []);

  if (!elections.length) {
    container.innerHTML =
      '<div class="card"><p>No senate elections yet. College Admin can launch one here.</p></div>';
    return;
  }

  container.innerHTML = elections
    .map((p) => {
      const canVote = currentUser && currentUser.role === 'student' && !p.userVotedCandidateId;
      return `
        <article class="card">
          <h3>${escapeHtml(p.title)}</h3>
          <p class="meta">Created by Prof. ${escapeHtml(p.creator_name)} • ${p.totalVotes} total votes</p>
          ${p.description ? `<p style="margin-bottom:0.6rem">${escapeHtml(p.description)}</p>` : ''}
          ${p.candidates
            .map((c) => {
              const pct = p.totalVotes ? Math.round((c.votes / p.totalVotes) * 100) : 0;
              const isMine = p.userVotedCandidateId === c.id;
              return `
                <div class="candidate-row">
                  <div class="candidate-head">
                    <span><strong>${escapeHtml(c.name)}</strong> ${isMine ? '<span class="badge badge-success">Your Vote</span>' : ''}</span>
                    <span>
                      ${c.votes} (${pct}%)
                      ${
                        canVote
                          ? `<button class="btn btn-primary btn-sm" style="margin-left:0.5rem" onclick="castVote(${p.id}, ${c.id})">Vote</button>`
                          : ''
                      }
                    </span>
                  </div>
                  <div class="bar-bg"><div class="bar-fill" style="width:${pct}%"></div></div>
                </div>`;
            })
            .join('')}
          ${
            !currentUser
              ? '<p class="meta">Sign in as a student to cast your vote.</p>'
              : ''
          }
        </article>`;
    })
    .join('');
}

document.getElementById('electionForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (selectedElectionCandidates.length < 2) {
    showToast('Please add at least 2 student candidates.', true);
    return;
  }
  try {
    await api('/api/elections', {
      method: 'POST',
      body: JSON.stringify({
        title: document.getElementById('electionTitle').value,
        description: document.getElementById('electionDesc').value,
        candidates: selectedElectionCandidates.map((c) => c.name),
      }),
    });
    e.target.reset();
    selectedElectionCandidates = [];
    renderSelectedCandidates();
    showToast('Election launched!');
    loadElections();
    loadOverview();
  } catch (err) {
    showToast(err.message, true);
  }
});

async function castVote(positionId, candidateId) {
  try {
    await api(`/api/elections/${positionId}/vote`, {
      method: 'POST',
      body: JSON.stringify({ candidateId }),
    });
    showToast('Vote recorded!');
    loadElections();
  } catch (err) {
    showToast(err.message, true);
  }
}

// --- Admin Professor Account Management (Dropdown selector: slab shown only when selected) ---
function renderAdminProfessors(filterText = '') {
  const dropdown = document.getElementById('profSelectDropdown');
  const q = filterText.trim().toLowerCase();
  const filtered = cachedProfessors.filter(
    (p) =>
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.email.toLowerCase().includes(q) ||
      p.department.toLowerCase().includes(q)
  );

  if (dropdown) {
    const prevVal = dropdown.value;
    dropdown.innerHTML =
      `<option value="">Select a professor (${filtered.length} found)...</option>` +
      filtered
        .map(
          (p) =>
            `<option value="${p.id}">${escapeHtml(p.name)} (${escapeHtml(p.department)})</option>`
        )
        .join('');
    if (filtered.some((p) => String(p.id) === prevVal)) {
      dropdown.value = prevVal;
    } else {
      dropdown.value = '';
    }
    renderSelectedProfessorSlab(dropdown.value);
  }
}

function renderSelectedProfessorSlab(selectedId) {
  const container = document.getElementById('adminProfessorsList');
  if (!container) return;
  if (!selectedId) {
    container.innerHTML = '';
    return;
  }
  const p = cachedProfessors.find((x) => String(x.id) === String(selectedId));
  if (!p) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = `
    <article class="card student-row">
      <div>
        <div class="card-badges">
          <span class="badge badge-prof">Professor</span>
          <span class="badge">${escapeHtml(p.department)}</span>
          ${p.authority ? `<span class="badge badge-sports">${escapeHtml(formatAuthority(p.authority))}</span>` : ''}
        </div>
        <h4>${escapeHtml(p.name)}</h4>
        <p class="meta">${escapeHtml(p.email)}</p>
      </div>
      <div class="student-actions" style="display:flex; gap:0.45rem; flex-wrap:wrap; align-items:center;">
        <select style="width:auto; min-width:155px;" onchange="setStudentAuthority(${p.id}, this.value)">
          ${buildPositionOptions(p.authority)}
        </select>
        <button type="button" class="btn btn-danger btn-sm" onclick="deleteProfessor(${p.id})">Delete</button>
      </div>
    </article>`;
}

document.getElementById('profSelectDropdown').addEventListener('change', (e) => {
  renderSelectedProfessorSlab(e.target.value);
});

async function loadAdminProfessors() {
  if (!currentUser || currentUser.role !== 'admin') return;
  cachedProfessors = await api('/api/admin/professors');
  const q = document.getElementById('profSearch')?.value || '';
  renderAdminProfessors(q);
}

document.getElementById('toggleProfPasswordBtn').addEventListener('click', () => {
  const pwInput = document.getElementById('profPassword');
  const pwBtn = document.getElementById('toggleProfPasswordBtn');
  const show = pwInput.type === 'password';
  pwInput.type = show ? 'text' : 'password';
  pwBtn.textContent = show ? '🙈' : '👁';
  pwBtn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  pwBtn.setAttribute('title', show ? 'Hide password' : 'Show password');
});

document.getElementById('createProfessorForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/admin/professors', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('profName').value,
        department: document.getElementById('profDept').value,
        email: document.getElementById('profEmail').value,
        password: document.getElementById('profPassword').value,
      }),
    });
    e.target.reset();
    showToast('Professor account created!');
    await Promise.all([loadAdminProfessors(), loadOverview()]);
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('profSearch').addEventListener('input', (e) => {
  renderAdminProfessors(e.target.value);
});

async function resetProfessorPassword(profId, profName) {
  const newPassword = prompt(`Enter a new password for ${profName} (min 6 characters):`);
  if (newPassword === null) return;
  if (newPassword.length < 6) {
    showToast('Password must be at least 6 characters.', true);
    return;
  }
  try {
    await api(`/api/admin/professors/${profId}/password`, {
      method: 'PATCH',
      body: JSON.stringify({ password: newPassword }),
    });
    showToast(`Password updated for ${profName}.`);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function deleteProfessor(profId) {
  if (!confirm('Delete this professor account?')) return;
  try {
    await api(`/api/admin/professors/${profId}`, { method: 'DELETE' });
    showToast('Professor account deleted.');
    await Promise.all([loadAdminProfessors(), loadOverview()]);
  } catch (err) {
    showToast(err.message, true);
  }
}

// --- Branches (Admin-managed registration dropdown) ---
async function loadBranches() {
  cachedBranches = await api('/api/branches');
  renderBranchDropdown();
  renderAdminBranches();
}

function renderBranchDropdown() {
  const optionsHtml = !cachedBranches.length
    ? '<option value="">No branches added yet</option>'
    : '<option value="">Select branch / department...</option>' +
      cachedBranches
        .map((b) => `<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)}</option>`)
        .join('');

  for (const id of ['stuNewDept', 'profDept', 'editStuDept']) {
    const select = document.getElementById(id);
    if (!select) continue;
    const currentVal = select.value;
    select.innerHTML = optionsHtml;
    if (currentVal) select.value = currentVal;
  }

  const subBranch = document.getElementById('newSubjectBranch');
  if (subBranch) {
    const currentVal = subBranch.value || 'All Branches';
    subBranch.innerHTML =
      '<option value="All Branches">All Branches (Common)</option>' +
      cachedBranches
        .map((b) => `<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)}</option>`)
        .join('');
    subBranch.value = currentVal;
  }

  const subBranchFilter = document.getElementById('adminSubBranchFilter');
  if (subBranchFilter) {
    const currentVal = subBranchFilter.value || 'all';
    subBranchFilter.innerHTML =
      '<option value="all">All Branches</option>' +
      '<option value="All Branches">All Branches (Common)</option>' +
      cachedBranches
        .map((b) => `<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)}</option>`)
        .join('');
    subBranchFilter.value = currentVal;
  }
}

function renderAdminBranches() {
  const container = document.getElementById('adminBranchesList');
  if (!container) return;
  if (!cachedBranches.length) {
    container.innerHTML = '<p class="meta">No branches added yet.</p>';
    return;
  }
  container.innerHTML = cachedBranches
    .map(
      (b) => `
      <div class="summary-pill subject-pill">
        <strong>${escapeHtml(b.name)}</strong>
        <button type="button" class="btn btn-danger btn-sm" onclick="deleteBranch(${b.id})">Delete</button>
      </div>`
    )
    .join('');
}

document.getElementById('addBranchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/admin/branches', {
      method: 'POST',
      body: JSON.stringify({ name: document.getElementById('newBranchName').value }),
    });
    e.target.reset();
    showToast('Branch added!');
    loadBranches();
  } catch (err) {
    showToast(err.message, true);
  }
});

async function deleteBranch(id) {
  try {
    await api(`/api/admin/branches/${id}`, { method: 'DELETE' });
    showToast('Branch removed.');
    loadBranches();
  } catch (err) {
    showToast(err.message, true);
  }
}

// --- Subjects (Admin + Student Feedback Filter) ---
async function loadSubjects() {
  cachedSubjects = await api('/api/subjects');
  renderFeedbackSubjectDropdown();
  renderAdminSubjects();
}

function renderFeedbackSubjectDropdown() {
  const select = document.getElementById('fbSubject');
  const note = document.getElementById('fbSemesterNote');
  const submitBtn = document.querySelector('#feedbackForm button[type="submit"]');
  if (!select) return;

  if (!currentUser || currentUser.role !== 'student') {
    select.innerHTML = '<option value="">Students only</option>';
    return;
  }

  const currentSem = Number(currentUser.semester) || 1;
  const studentBranch = currentUser.department || '';
  if (note) {
    note.textContent = `${studentBranch} · Subjects up to Semester ${currentSem}`;
  }

  const allowed = cachedSubjects.filter(
    (s) =>
      s.semester <= currentSem &&
      (s.branch === 'All Branches' || s.branch === studentBranch)
  );
  if (!allowed.length) {
    select.innerHTML = `<option value="">No subjects for ${escapeHtml(studentBranch)} (Sem 1–${currentSem}) yet</option>`;
    select.disabled = true;
    if (submitBtn) submitBtn.disabled = true;
    return;
  }

  select.disabled = false;
  if (submitBtn) submitBtn.disabled = false;
  select.innerHTML =
    '<option value="">Select a subject...</option>' +
    allowed
      .map(
        (s) =>
          `<option value="${s.id}">${escapeHtml(s.name)} (Sem ${s.semester} · ${escapeHtml(s.branch)})</option>`
      )
      .join('');
}

function renderAdminSubjects() {
  const dropdown = document.getElementById('adminSubjectSelect');
  const container = document.getElementById('adminSubjectsList');
  if (!dropdown || !container) return;

  const branchFilter = document.getElementById('adminSubBranchFilter')?.value || 'all';
  const semFilter = document.getElementById('adminSubSemFilter')?.value || 'all';

  const filtered = cachedSubjects.filter((s) => {
    if (branchFilter !== 'all' && (s.branch || 'All Branches') !== branchFilter) return false;
    if (semFilter !== 'all' && String(s.semester) !== semFilter) return false;
    return true;
  });

  const prevVal = dropdown.value;
  dropdown.innerHTML =
    `<option value="">Select a subject (${filtered.length} found)...</option>` +
    filtered
      .map(
        (s) =>
          `<option value="${s.id}">${escapeHtml(s.name)} — Sem ${s.semester} (${escapeHtml(s.branch || 'All Branches')})</option>`
      )
      .join('');
  if (filtered.some((s) => String(s.id) === prevVal)) {
    dropdown.value = prevVal;
  } else {
    dropdown.value = '';
  }
  renderSelectedSubjectSlab(dropdown.value);
}

function renderSelectedSubjectSlab(selectedId) {
  const container = document.getElementById('adminSubjectsList');
  if (!container) return;
  if (!selectedId) {
    container.innerHTML = '';
    return;
  }
  const s = cachedSubjects.find((x) => String(x.id) === String(selectedId));
  if (!s) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = `
    <article class="card student-row">
      <div>
        <div class="card-badges">
          <span class="badge">${escapeHtml(s.branch || 'All Branches')}</span>
          <span class="badge badge-timer">Sem ${s.semester}</span>
        </div>
        <h4>${escapeHtml(s.name)}</h4>
      </div>
      <button type="button" class="btn btn-danger btn-sm" onclick="deleteSubject(${s.id})">Delete</button>
    </article>`;
}

document.getElementById('adminSubBranchFilter').addEventListener('change', renderAdminSubjects);
document.getElementById('adminSubSemFilter').addEventListener('change', renderAdminSubjects);
document.getElementById('adminSubjectSelect').addEventListener('change', (e) => {
  renderSelectedSubjectSlab(e.target.value);
});

document.getElementById('addSubjectForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/admin/subjects', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('newSubjectName').value,
        branch: document.getElementById('newSubjectBranch').value,
        semester: Number(document.getElementById('newSubjectSem').value),
      }),
    });
    e.target.reset();
    showToast('Subject added!');
    loadSubjects();
  } catch (err) {
    showToast(err.message, true);
  }
});

async function deleteSubject(id) {
  try {
    await api(`/api/admin/subjects/${id}`, { method: 'DELETE' });
    showToast('Subject removed.');
    loadSubjects();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function updateMySemester(sem) {
  try {
    await api('/api/profile/semester', {
      method: 'PATCH',
      body: JSON.stringify({ semester: Number(sem) }),
    });
    currentUser.semester = Number(sem);
    showToast(`Semester updated to Semester ${sem}!`);
    renderFeedbackSubjectDropdown();
    loadProfile();
  } catch (err) {
    showToast(err.message, true);
  }
}

// --- Admin Moderation (View & delete any obscene doubts/reviews) ---
async function loadModeration() {
  if (!currentUser || currentUser.role !== 'admin') return;
  const { doubts, feedback } = await api('/api/admin/moderation');

  const dEl = document.getElementById('moderationDoubtsList');
  dEl.innerHTML = doubts.length
    ? doubts
        .map(
          (d) => `
        <article class="card">
          <div class="card-badges">
            <span class="badge">${escapeHtml(d.subject)}</span>
            ${d.resolved ? '<span class="badge badge-success">Archived</span>' : '<span class="badge badge-timer">Open</span>'}
            ${d.is_anonymous ? '<span class="badge badge-anon">Posted Anonymously</span>' : ''}
          </div>
          <h4>${escapeHtml(d.title)}</h4>
          <p class="meta">Author: ${escapeHtml(d.author_name)} (${escapeHtml(d.author_email)}) · ${escapeHtml(d.author_branch)}</p>
          <p>${escapeHtml(d.body)}</p>
          ${d.image_data ? `<img class="doubt-img" src="${escapeHtml(d.image_data)}" alt="Doubt attachment" />` : ''}
          <button type="button" class="btn btn-danger btn-sm" style="margin-top:0.65rem" onclick="adminDeleteDoubt(${d.id})">Delete Doubt</button>
        </article>`
        )
        .join('')
    : '<div class="card"><p class="meta">No doubts posted yet.</p></div>';

  const fEl = document.getElementById('moderationFeedbackList');
  fEl.innerHTML = feedback.length
    ? feedback
        .map(
          (f) => `
        <article class="card">
          <div class="card-badges">
            <span class="badge">${escapeHtml(f.subject)}</span>
            <span class="stars">${'★'.repeat(f.rating)}${'☆'.repeat(5 - f.rating)}</span>
            ${f.is_anonymous ? '<span class="badge badge-anon">Posted Anonymously</span>' : ''}
          </div>
          <p class="meta">Author: ${escapeHtml(f.student_name)} (${escapeHtml(f.student_email)}) · ${escapeHtml(f.student_branch)}</p>
          <p>${escapeHtml(f.comment)}</p>
          <button type="button" class="btn btn-danger btn-sm" style="margin-top:0.65rem" onclick="adminDeleteFeedback(${f.id})">Delete Review</button>
        </article>`
        )
        .join('')
    : '<div class="card"><p class="meta">No reviews submitted yet.</p></div>';
}

async function adminDeleteDoubt(id) {
  if (!confirm('Permanently delete this doubt as Admin?')) return;
  try {
    await api(`/api/admin/doubts/${id}`, { method: 'DELETE' });
    showToast('Doubt deleted by Admin.');
    await Promise.all([loadModeration(), loadDoubts(), loadOverview()]);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function adminDeleteFeedback(id) {
  if (!confirm('Permanently delete this review as Admin?')) return;
  try {
    await api(`/api/admin/feedback/${id}`, { method: 'DELETE' });
    showToast('Review deleted by Admin.');
    await Promise.all([loadModeration(), loadFeedback(), loadOverview()]);
  } catch (err) {
    showToast(err.message, true);
  }
}

// --- Feedback ---
async function loadFeedback() {
  const { summary, entries, locked, branch } = await api('/api/feedback');
  const sumEl = document.getElementById('feedbackSummary');
  const listEl = document.getElementById('feedbackList');

  if (locked) {
    sumEl.innerHTML = '<p class="meta">Sign in to view ratings for your branch.</p>';
    listEl.innerHTML =
      '<div class="card"><p class="meta" style="margin-bottom:0.65rem">Feedback is private to each branch’s students and professors.</p><button type="button" class="btn btn-primary btn-sm" onclick="openAuthModal(\'login\', \'Sign in to view feedback for your branch.\')">Sign In</button></div>';
    return;
  }

  sumEl.innerHTML = summary.length
    ? summary
        .map(
          (s) => `
        <div class="summary-pill">
          <strong>${escapeHtml(s.subject)}</strong>
          ${s.branch && branch === 'All Branches' ? `<div class="meta" style="margin:0.15rem 0">${escapeHtml(s.branch)}</div>` : ''}
          <div class="stars">★ ${s.avg_rating} / 5</div>
          <div class="meta">${s.total} review(s)</div>
        </div>`
        )
        .join('')
    : `<p class="meta">No ratings for ${escapeHtml(branch || 'your branch')} yet.</p>`;

  listEl.innerHTML = entries.length
    ? entries
        .map(
          (f) => `
        <article class="card">
          <div class="card-badges">
            <span class="badge">${escapeHtml(f.subject)}</span>
            ${f.branch ? `<span class="badge badge-timer">${escapeHtml(f.branch)}</span>` : ''}
            <span class="stars">${'★'.repeat(f.rating)}${'☆'.repeat(5 - f.rating)}</span>
          </div>
          <p class="meta">By ${escapeHtml(f.student_name)}</p>
          <p>${escapeHtml(f.comment)}</p>
        </article>`
        )
        .join('')
    : `<div class="card"><p>No feedback submitted for ${escapeHtml(branch || 'your branch')} yet.</p></div>`;
}

document.getElementById('feedbackForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/feedback', {
      method: 'POST',
      body: JSON.stringify({
        subjectId: Number(document.getElementById('fbSubject').value),
        rating: document.getElementById('fbRating').value,
        comment: document.getElementById('fbComment').value,
        isAnonymous: document.getElementById('fbAnon').checked,
      }),
    });
    e.target.reset();
    showToast('Feedback submitted!');
    loadFeedback();
    loadOverview();
  } catch (err) {
    showToast(err.message, true);
  }
});

async function changeMyPassword(e) {
  e.preventDefault();
  const currentPassword = document.getElementById('cpCurrent').value;
  const newPassword = document.getElementById('cpNew').value;
  try {
    await api('/api/profile/password', {
      method: 'PATCH',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    e.target.reset();
    showToast('Password changed successfully!');
  } catch (err) {
    showToast(err.message, true);
  }
}

// --- Private Profile ---
async function loadProfile() {
  const container = document.getElementById('profileContent');
  if (!currentUser) {
    container.innerHTML = '<div class="card"><p>Sign in to view your private profile.</p></div>';
    return;
  }

  try {
    const data = await api('/api/profile/me');
    const { user } = data;
    const roleClass =
      user.role === 'admin'
        ? 'badge badge-admin'
        : user.role === 'professor'
        ? 'badge badge-prof'
        : 'badge';

    // Dedicated Administration Profile (no doubt storage/doubts asked clutter)
    if (data.isAdmin) {
      const { adminStats, myAnnouncements, subjectsBySemester } = data;
      container.innerHTML = `
        <div class="card profile-hero">
          <div style="flex:1; min-width:220px;">
            <div class="card-badges">
              <span class="${roleClass}">admin</span>
              <span class="badge badge-anon">Private</span>
            </div>
            <h3>${escapeHtml(user.name)}</h3>
            <p class="meta">${escapeHtml(user.email)} • ${escapeHtml(user.department)}</p>
            <div class="card-actions-row">
              <button class="btn btn-primary btn-sm" onclick="switchTab('admin')">Manage Authorities &amp; Subjects</button>
              <button class="btn btn-secondary btn-sm" onclick="switchTab('announcements')">Post Announcement</button>
              <button class="btn btn-secondary btn-sm" onclick="switchTab('feedback')">View Feedback</button>
            </div>
          </div>
          <div class="profile-counts">
            <div class="mini-stat"><strong>${adminStats.studentsCount}</strong><span>Students</span></div>
            <div class="mini-stat"><strong>${adminStats.coordinatorsCount}</strong><span>Coordinators</span></div>
            <div class="mini-stat"><strong>${adminStats.subjectsCount}</strong><span>Subjects</span></div>
            <div class="mini-stat"><strong>${adminStats.announcementsCount}</strong><span>Announcements</span></div>
          </div>
        </div>

        <form class="card form-card" onsubmit="changeMyPassword(event)">
          <h3>Change Password</h3>
          <div class="form-row">
            <input type="password" id="cpCurrent" placeholder="Current password" required />
            <input type="password" id="cpNew" placeholder="New password (min 6 chars)" required />
          </div>
          <button type="submit" class="btn btn-primary btn-sm">Update Password</button>
        </form>

        <div class="profile-grid">
          <div class="stack">
            <h3>Announcements Posted by Admin</h3>
            ${
              myAnnouncements.length
                ? myAnnouncements
                    .map(
                      (a) => `
                <article class="card">
                  <div class="card-badges">
                    <span class="badge badge-announce">${escapeHtml(a.category)}</span>
                    ${a.event_date ? `<span class="badge badge-timer">${escapeHtml(a.event_date)}</span>` : ''}
                    ${a.venue ? `<span class="badge">${escapeHtml(a.venue)}</span>` : ''}
                  </div>
                  <h4>${escapeHtml(a.title)}</h4>
                  <p style="margin-top:0.35rem">${escapeHtml(a.body)}</p>
                  <button class="btn btn-danger btn-sm" style="margin-top:0.65rem" onclick="deleteAnnouncement(${a.id}); loadProfile();">Delete</button>
                </article>`
                    )
                    .join('')
                : '<div class="card"><p class="meta">No admin announcements posted yet.</p></div>'
            }
          </div>

          <div class="stack">
            <h3>Subjects Added by Semester</h3>
            <div class="card">
              ${
                subjectsBySemester.length
                  ? `<div class="summary-grid">${subjectsBySemester
                      .map(
                        (s) => `
                    <div class="summary-pill">
                      <strong>Semester ${s.semester}</strong>
                      <p class="meta" style="margin:0.2rem 0 0">${s.count} subject(s)</p>
                    </div>`
                      )
                      .join('')}</div>`
                  : '<p class="meta">No subjects added yet. Go to Admin Panel to add subjects by semester.</p>'
              }
            </div>
          </div>
        </div>
      `;
      return;
    }

    const { doubts, answers } = data;
    const authorityBadge = user.authority
      ? `<span class="badge badge-sports">${formatAuthority(user.authority)}</span>`
      : '';

    const usedPct = Math.min(100, Math.round((doubts.length / MAX_DOUBTS_PER_USER) * 100));
    const quotaClass =
      doubts.length >= MAX_DOUBTS_PER_USER
        ? 'quota-fill quota-full'
        : doubts.length >= 20
        ? 'quota-fill quota-warn'
        : 'quota-fill';

    container.innerHTML = `
      <div class="card profile-hero">
        <div style="flex:1; min-width:220px;">
          <div class="card-badges">
            <span class="${roleClass}">${escapeHtml(user.role)}</span>
            ${authorityBadge}
            ${user.role === 'student' ? `<span class="badge badge-timer">Semester ${user.semester || 1}</span>` : ''}
            <span class="badge badge-anon">Private</span>
          </div>
          <h3>${escapeHtml(user.name)}</h3>
          <p class="meta">${escapeHtml(user.email)} • ${escapeHtml(user.department)}</p>
          <div class="quota-wrap">
            <div class="quota-head">
              <span>Saved doubts storage</span>
              <strong>${doubts.length} / ${MAX_DOUBTS_PER_USER}</strong>
            </div>
            <div class="bar-bg"><div class="${quotaClass}" style="width:${usedPct}%"></div></div>
          </div>
        </div>
        <div class="profile-counts">
          <div class="mini-stat"><strong>${doubts.length} / ${MAX_DOUBTS_PER_USER}</strong><span>Doubts Saved</span></div>
          <div class="mini-stat"><strong>${answers.length}</strong><span>Answers Given</span></div>
        </div>
      </div>

      <form class="card form-card" onsubmit="changeMyPassword(event)">
        <h3>Change Password</h3>
        <div class="form-row">
          <input type="password" id="cpCurrent" placeholder="Current password" required />
          <input type="password" id="cpNew" placeholder="New password (min 6 chars)" required />
        </div>
        <button type="submit" class="btn btn-primary btn-sm">Update Password</button>
      </form>

      <div class="profile-grid">
        <div class="stack">
          <h3>Doubts I Asked</h3>
          ${
            doubts.length
              ? doubts
                  .map((d) => {
                    const isResolved = Boolean(d.resolved);
                    const remaining = !isResolved && d.expires_at ? d.expires_at - Date.now() : null;
                    const timerHtml = isResolved
                      ? '<span class="badge badge-success">✓ Answered & Saved in Profile</span>'
                      : remaining !== null
                      ? `<span class="badge badge-timer doubt-timer ${remaining < 30 * 60 * 1000 ? 'timer-urgent' : ''}" data-expires-at="${d.expires_at}">⏱ ${formatRemaining(remaining)}</span>`
                      : '';
                    const imageHtml = d.image_data
                      ? `<img class="doubt-img" src="${escapeHtml(d.image_data)}" alt="Question attachment" />`
                      : '';
                    const answersHtml = d.answers && d.answers.length
                      ? d.answers
                          .map((a) => {
                            const badgeCls =
                              a.author_role === 'professor'
                                ? 'badge badge-prof'
                                : a.author_role === 'anonymous'
                                ? 'badge badge-anon'
                                : 'badge';
                            return `
                              <div class="answer-item">
                                <div class="answer-head">
                                  <div>
                                    <strong>${escapeHtml(a.author_name)}</strong>
                                    <span class="${badgeCls}">${escapeHtml(a.author_role)}</span>
                                  </div>
                                  <div class="vote-group">
                                    <button
                                      type="button"
                                      class="vote-btn vote-up ${a.my_vote === 1 ? 'active' : ''}"
                                      onclick="voteAnswer(${a.id}, 1)"
                                      title="Upvote answer"
                                    >▲ <span>${a.upvotes}</span></button>
                                    <button
                                      type="button"
                                      class="vote-btn vote-down ${a.my_vote === -1 ? 'active' : ''}"
                                      onclick="voteAnswer(${a.id}, -1)"
                                      title="Downvote answer"
                                    >▼ <span>${a.downvotes}</span></button>
                                  </div>
                                </div>
                                <p>${escapeHtml(a.body)}</p>
                              </div>`;
                          })
                          .join('')
                      : '<p class="meta">No replies from others yet.</p>';

                    return `
              <article class="card" id="profile-doubt-card-${d.id}">
                <div class="card-badges">
                  <span class="badge">${escapeHtml(d.subject)}</span>
                  ${d.is_anonymous ? '<span class="badge badge-anon">Posted Anonymously</span>' : ''}
                  ${timerHtml}
                </div>
                <h4>${escapeHtml(d.title)}</h4>
                <p style="margin-top:0.35rem">${escapeHtml(d.body)}</p>
                ${imageHtml}
                <div class="card-actions-row">
                  ${
                    !isResolved
                      ? `<button class="btn btn-secondary btn-sm" onclick="resolveDoubt(${d.id})">Mark Answered & Remove</button>`
                      : ''
                  }
                  <button class="btn btn-danger btn-sm" onclick="deleteDoubtPermanently(${d.id})">Delete Permanently</button>
                </div>
                <div class="answers">
                  <p class="answers-label">Answers (${d.answers ? d.answers.length : 0})</p>
                  ${answersHtml}
                </div>
                ${
                  !isResolved
                    ? `
                <form class="inline-reply" onsubmit="replyDoubt(event, ${d.id})">
                  <input type="text" class="reply-text" placeholder="Add a follow-up reply..." required />
                  <div class="reply-actions">
                    ${
                      d.is_anonymous
                        ? `<label class="checkbox-label reply-anon">
                            <input type="checkbox" class="reply-anon-check" checked />
                            Reply anonymously
                          </label>`
                        : '<span></span>'
                    }
                    <button class="btn btn-primary btn-sm" type="submit">Reply</button>
                  </div>
                </form>`
                    : ''
                }
              </article>`;
                  })
                  .join('')
              : '<div class="card"><p class="meta">You have no doubts yet.</p></div>'
          }
        </div>

        <div class="stack">
          <h3>Answers I Gave</h3>
          ${
            answers.length
              ? answers
                  .map(
                    (a) => `
              <article class="card">
                <div class="card-badges">
                  <span class="badge">${escapeHtml(a.doubt_subject)}</span>
                  ${a.is_anonymous ? '<span class="badge badge-anon">Answered Anonymously</span>' : ''}
                  ${a.doubt_resolved ? '<span class="badge badge-success">✓ Doubt Answered</span>' : ''}
                  <span class="badge badge-success">▲ ${a.upvotes}  ▼ ${a.downvotes}</span>
                </div>
                <p class="meta">On: ${escapeHtml(a.doubt_title)}</p>
                <p>${escapeHtml(a.body)}</p>
                ${
                  !a.doubt_resolved
                    ? `<button class="btn btn-secondary btn-sm" style="margin-top:0.6rem" onclick="switchTab('doubts')">View in Doubts</button>`
                    : ''
                }
              </article>`
                  )
                  .join('')
              : '<div class="card"><p class="meta">You have not given any answers yet.</p></div>'
          }
        </div>
      </div>
    `;
  } catch (err) {
    container.innerHTML = `<div class="card"><p>${escapeHtml(err.message)}</p></div>`;
  }
}

// --- Universal Show/Hide Password Toggle for ALL password fields ---
function enhancePasswordInputs(root = document) {
  root.querySelectorAll('input[type="password"]').forEach((input) => {
    if (input.dataset.pwEnhanced === '1') return;
    // Skip inputs that already live inside a .password-wrap
    if (input.closest('.password-wrap')) {
      input.dataset.pwEnhanced = '1';
      return;
    }
    input.dataset.pwEnhanced = '1';
    const wrap = document.createElement('div');
    wrap.className = 'password-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-toggle';
    btn.textContent = '👁';
    btn.setAttribute('aria-label', 'Show password');
    btn.setAttribute('title', 'Show password');
    btn.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? '🙈' : '👁';
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      btn.setAttribute('title', show ? 'Hide password' : 'Show password');
    });
    wrap.appendChild(btn);
  });
}

// Automatically enhance both existing and dynamically rendered password inputs
enhancePasswordInputs(document);
const pwObserver = new MutationObserver(() => enhancePasswordInputs(document));
pwObserver.observe(document.body, { childList: true, subtree: true });

// --- Init ---
async function refreshAll() {
  const tasks = [
    loadOverview(),
    loadBranches(),
    loadPositions(),
    loadSubjects(),
    loadAnnouncements(),
    loadDoubts(),
    loadElections(),
    loadFeedback(),
  ];
  if (currentUser) {
    tasks.push(loadProfile());
  }
  if (currentUser && currentUser.role === 'admin') {
    tasks.push(loadAdminStudents());
    tasks.push(loadAdminProfessors());
    tasks.push(loadModeration());
  }
  await Promise.all(tasks);
}

(async function init() {
  const { user } = await api('/api/auth/me');
  currentUser = user;
  renderAuthState();
  await refreshAll();
})();
