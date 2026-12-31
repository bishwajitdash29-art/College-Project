let currentUser = null;
let authMode = 'login';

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

function switchTab(tabName) {
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });
  refreshAll();
}

// --- Tabs ---
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// --- Auth UI ---
function openAuthModal(mode = 'login') {
  authMode = mode;
  document.getElementById('authModal').classList.remove('hidden');
  const isReg = mode === 'register';
  document.getElementById('authModalTitle').textContent = isReg ? 'Create Account' : 'Sign In';
  document.getElementById('authSubmitBtn').textContent = isReg ? 'Register' : 'Sign In';
  document.getElementById('registerFields').classList.toggle('hidden', !isReg);
  document.getElementById('authSwitchText').textContent = isReg
    ? 'Already have an account?'
    : 'New here?';
  document.getElementById('authSwitchBtn').textContent = isReg ? 'Sign in' : 'Create an account';
}

function closeAuthModal() {
  document.getElementById('authModal').classList.add('hidden');
  document.getElementById('authForm').reset();
}

document.getElementById('authSwitchBtn').addEventListener('click', () => {
  openAuthModal(authMode === 'login' ? 'register' : 'login');
});

document.getElementById('authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const email = document.getElementById('authEmail').value;
    const password = document.getElementById('authPassword').value;

    let data;
    if (authMode === 'register') {
      data = await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('authName').value,
          department: document.getElementById('authDept').value,
          role: document.getElementById('authRole').value,
          email,
          password,
        }),
      });
      showToast('Account created!');
    } else {
      data = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      showToast('Welcome back!');
    }

    currentUser = data.user;
    closeAuthModal();
    renderAuthState();
    refreshAll();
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
    const roleClass = currentUser.role === 'professor' ? 'badge badge-prof' : 'badge';
    area.innerHTML = `
      <span class="${roleClass}">${escapeHtml(currentUser.role)}</span>
      <button class="profile-chip" onclick="switchTab('profile')" title="View My Private Profile">
        👤 ${escapeHtml(currentUser.name)}
      </button>
      <button class="btn btn-secondary btn-sm" onclick="logout()">Logout</button>
    `;
    heroActions.classList.add('hidden');
  } else {
    area.innerHTML = `
      <button class="btn btn-secondary btn-sm" onclick="openAuthModal('login')">Sign In</button>
      <button class="btn btn-primary btn-sm" onclick="openAuthModal('register')">Register</button>
    `;
    heroActions.classList.remove('hidden');
    if (document.getElementById('tab-profile').classList.contains('active')) {
      switchTab('home');
    }
  }

  document.getElementById('doubtForm').classList.toggle('hidden', !currentUser);
  document
    .getElementById('electionForm')
    .classList.toggle('hidden', !currentUser || currentUser.role !== 'professor');
  document
    .getElementById('feedbackForm')
    .classList.toggle('hidden', !currentUser || currentUser.role !== 'student');
}

// --- Overview ---
async function loadOverview() {
  const data = await api('/api/overview');
  document.getElementById('statMembers').textContent = data.members;
  document.getElementById('statDoubts').textContent = data.openDoubts;
  document.getElementById('statElections').textContent = data.elections;
  document.getElementById('statFeedback').textContent = data.feedbackCount;
}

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
              : ''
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
    showToast('Please sign in to vote on answers.', true);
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

// --- Elections ---
async function loadElections() {
  const elections = await api('/api/elections');
  const container = document.getElementById('electionsList');

  if (!elections.length) {
    container.innerHTML =
      '<div class="card"><p>No senate elections yet. Professors can launch one above.</p></div>';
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
  try {
    await api('/api/elections', {
      method: 'POST',
      body: JSON.stringify({
        title: document.getElementById('electionTitle').value,
        description: document.getElementById('electionDesc').value,
        candidates: document.getElementById('electionCandidates').value.split(','),
      }),
    });
    e.target.reset();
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

// --- Feedback ---
async function loadFeedback() {
  const { summary, entries } = await api('/api/feedback');
  const sumEl = document.getElementById('feedbackSummary');
  const listEl = document.getElementById('feedbackList');

  sumEl.innerHTML = summary.length
    ? summary
        .map(
          (s) => `
        <div class="summary-pill">
          <strong>${escapeHtml(s.subject)}</strong>
          <div class="stars">★ ${s.avg_rating} / 5</div>
          <div class="meta">${s.total} review(s)</div>
        </div>`
        )
        .join('')
    : '<p class="meta">No subject ratings yet.</p>';

  listEl.innerHTML = entries.length
    ? entries
        .map(
          (f) => `
        <article class="card">
          <span class="badge">${escapeHtml(f.subject)}</span>
          <span class="stars">${'★'.repeat(f.rating)}${'☆'.repeat(5 - f.rating)}</span>
          <p class="meta">By ${escapeHtml(f.student_name)}</p>
          <p>${escapeHtml(f.comment)}</p>
        </article>`
        )
        .join('')
    : '<div class="card"><p>No feedback submitted yet.</p></div>';
}

document.getElementById('feedbackForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/feedback', {
      method: 'POST',
      body: JSON.stringify({
        subject: document.getElementById('fbSubject').value,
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

// --- Private Profile ---
async function loadProfile() {
  const container = document.getElementById('profileContent');
  if (!currentUser) {
    container.innerHTML = '<div class="card"><p>Sign in to view your private profile.</p></div>';
    return;
  }

  try {
    const { user, doubts, answers } = await api('/api/profile/me');
    const roleClass = user.role === 'professor' ? 'badge badge-prof' : 'badge';

    container.innerHTML = `
      <div class="card profile-hero">
        <div>
          <div class="card-badges">
            <span class="${roleClass}">${escapeHtml(user.role)}</span>
            <span class="badge badge-anon">🔒 Only visible to you</span>
          </div>
          <h3>${escapeHtml(user.name)}</h3>
          <p class="meta">${escapeHtml(user.email)} • ${escapeHtml(user.department)}</p>
        </div>
        <div class="profile-counts">
          <div class="mini-stat"><strong>${doubts.length}</strong><span>Doubts Asked</span></div>
          <div class="mini-stat"><strong>${answers.length}</strong><span>Answers Given</span></div>
        </div>
      </div>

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
                ${
                  !isResolved
                    ? `<button class="btn btn-secondary btn-sm" style="margin-top:0.65rem" onclick="resolveDoubt(${d.id})">Mark Answered & Remove</button>`
                    : ''
                }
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

// --- Init ---
async function refreshAll() {
  const tasks = [loadOverview(), loadDoubts(), loadElections(), loadFeedback()];
  if (currentUser) tasks.push(loadProfile());
  await Promise.all(tasks);
}

(async function init() {
  const { user } = await api('/api/auth/me');
  currentUser = user;
  renderAuthState();
  await refreshAll();
})();
