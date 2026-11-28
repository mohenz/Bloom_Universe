import { randomUUID } from 'node:crypto';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const cookieName = '__Host-bloom_poll_voter';

async function database(path, body, prefer) {
  const base = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error('Missing poll storage configuration');
  const response = await fetch(`${base}/rest/v1/${path}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(prefer && { Prefer: prefer }),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Poll storage HTTP ${response.status}`);
  if (!prefer) return response.json();
}

function voterCookie(request) {
  const token = request.headers.cookie?.match(new RegExp(`(?:^|; *)${cookieName}=([^;]+)`))?.[1];
  return uuid.test(token || '') ? token : null;
}

async function results(id, voter) {
  const [poll] = await database('rpc/shared_poll_results', { poll_key: id, voter_key: voter });
  return poll;
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  const fail = (status, error) => response.status(status).json({ error });
  const notFound = () => fail(404, '투표를 찾을 수 없어요.');
  const { method } = request;
  if (method !== 'GET' && method !== 'POST') {
    response.setHeader('Allow', 'GET, POST');
    return fail(405, '지원하지 않는 요청입니다.');
  }
  if (method === 'POST' && (
    !/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '') ||
    ['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])
  )) return fail(403, '투표 페이지에서 다시 시도해 주세요.');

  const id = new URL(request.url, 'http://localhost').searchParams.get('id');
  if (id !== null && !uuid.test(id)) return notFound();
  const voter = voterCookie(request);
  try {
    if (method === 'GET') {
      if (!id) return notFound();
      const poll = await results(id, voter);
      if (!poll) return notFound();
      if (!voter) response.setHeader('Set-Cookie',
        `${cookieName}=${randomUUID()}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=31536000`);
      return response.status(200).json(poll);
    }
    if (!id) {
      const { title, choices, requiresNickname = false } = request.body || {};
      const label = typeof title === 'string' ? title.trim() : '';
      if (!label || label.length > 100 || typeof requiresNickname !== 'boolean' ||
          !Array.isArray(choices) || choices.length > 10 ||
          choices.some((choice) => typeof choice !== 'string' || choice.trim().length > 60)) {
        return fail(422, '제목과 선택지 길이를 확인해 주세요.');
      }
      const options = choices.map((choice) => choice.trim()).filter(Boolean);
      if (options.length < 2 || new Set(options.map((choice) => choice.toLowerCase())).size !== options.length) {
        return fail(422, '서로 다른 선택지를 2개 이상 입력해 주세요.');
      }
      const pollId = randomUUID();
      await database('shared_polls', {
        id: pollId, title: label, choices: options, requires_nickname: requiresNickname,
      }, 'return=minimal');
      return response.status(201).json({ id: pollId });
    }
    if (!voter) return fail(403, '쿠키를 허용한 뒤 페이지를 새로고침해 주세요.');
    const choice = request.body?.choice;
    const poll = await results(id, voter);
    if (!poll) return notFound();
    const nickname = request.body?.nickname;
    if (poll.requires_nickname &&
        (typeof nickname !== 'string' || !nickname.trim() || nickname.trim().length > 24)) {
      return fail(422, '별명을 1~24자로 입력해 주세요.');
    }
    if (!Number.isInteger(choice) || choice < 0 || choice >= poll.choices.length) {
      return fail(422, '선택지 하나를 골라 주세요.');
    }
    await database('shared_poll_votes?on_conflict=poll_id,voter',
      { poll_id: id, voter, choice }, 'resolution=merge-duplicates,return=minimal');
    return response.status(204).end();
  } catch (error) {
    console.error('Shared poll request failed:', error.message);
    return fail(503, '투표 서비스에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.');
  }
}
