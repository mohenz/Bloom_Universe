const byId = (id) => document.getElementById(id);
const pollId = new URLSearchParams(location.search).get('id');
const endpoint = pollId === null ? '/api/poll' : `/api/poll?id=${encodeURIComponent(pollId)}`;
const errorBox = byId('error');
const create = byId('create');
const vote = byId('vote');
const options = byId('options');
const add = byId('add');

function showError(message = '') {
  errorBox.textContent = message;
  errorBox.hidden = !message;
}

async function request(body) {
  const response = await fetch(endpoint, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (response.status === 204) return;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '잠시 후 다시 시도해 주세요.');
  return data;
}

function refreshOptions() {
  const rows = [...options.children];
  rows.forEach((row, index) => {
    const label = `선택지 ${index + 1}`;
    const input = row.querySelector('input');
    const remove = row.querySelector('button');
    input.placeholder = label;
    input.setAttribute('aria-label', label);
    remove.setAttribute('aria-label', `${label} 삭제`);
    remove.hidden = rows.length <= 2;
  });
  add.disabled = rows.length >= 10;
}

function addOption() {
  const row = byId('option-template').content.firstElementChild.cloneNode(true);
  options.append(row);
  refreshOptions();
  return row.querySelector('input');
}

function bindSubmit(form, submit) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('.primary');
    if (button.disabled) return;
    button.disabled = true;
    showError();
    try {
      await submit(new FormData(form));
    } catch (error) {
      showError(error.message);
    } finally {
      button.disabled = false;
    }
  });
}

function startCreate() {
  for (let index = 0; index < 3; index += 1) addOption();
  create.hidden = false;
  add.addEventListener('click', () => addOption().focus());
  options.addEventListener('click', ({ target }) => {
    const remove = target.closest('.remove');
    if (!remove || options.children.length <= 2) return;
    const row = remove.closest('.option');
    const neighbor = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    refreshOptions();
    neighbor.querySelector('input').focus();
  });
  bindSubmit(create, async (form) => {
    const { id } = await request({
      title: form.get('title'),
      choices: form.getAll('option'),
      requiresNickname: form.has('requiresNickname'),
    });
    location.assign(`?id=${encodeURIComponent(id)}`);
  });
}

async function refreshPoll() {
  const poll = await request();
  byId('nickname-field').hidden = !poll.requires_nickname;
  byId('nickname').required = poll.requires_nickname;
  const counts = poll.counts.map(Number);
  const total = counts.reduce((sum, value) => sum + value, 0);
  byId('heading').textContent = poll.title;
  document.title = `${poll.title} · 한표`;
  byId('summary').textContent = `총 ${total}표${poll.selection === null ? '' : ' · 투표 완료'}`;
  byId('cast').textContent = poll.selection === null ? '투표하기' : '선택 변경';
  byId('choices').replaceChildren(...poll.choices.map((label, index) => {
    const row = byId('choice-template').content.firstElementChild.cloneNode(true);
    const input = row.querySelector('input');
    input.value = index;
    input.checked = poll.selection === index;
    const percent = total ? Math.round(counts[index] * 100 / total) : 0;
    row.querySelector('.label-text').textContent = label;
    row.querySelector('.meter span').style.width = `${percent}%`;
    row.querySelector('.count').textContent = `${counts[index]}표 · ${percent}%`;
    return row;
  }));
}

async function startVote() {
  byId('heading').textContent = '투표 불러오는 중';
  try {
    await refreshPoll();
  } catch (error) {
    byId('heading').textContent = '투표를 열 수 없어요';
    showError(error.message);
    return;
  }
  vote.hidden = false;
  byId('share').hidden = false;
  bindSubmit(vote, async (form) => {
    const choice = form.get('choice');
    if (choice === null) throw new Error('선택지 하나를 골라 주세요.');
    const body = { choice: Number(choice) };
    if (byId('nickname').required) body.nickname = form.get('nickname');
    await request(body);
    byId('nickname').value = '';
    await refreshPoll();
  });
  byId('copy').addEventListener('click', async () => {
    const link = new URL('/poll/index.html', location.origin);
    link.searchParams.set('id', pollId);
    try {
      await navigator.clipboard.writeText(link.href);
      byId('copy-status').textContent = '링크를 복사했어요.';
    } catch {
      window.prompt('투표 링크를 복사해 주세요.', link.href);
    }
  });
}

if (pollId === null) startCreate();
else startVote();
