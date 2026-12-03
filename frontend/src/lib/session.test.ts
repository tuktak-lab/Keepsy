// 실행: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { configureApi } from './api.ts';
import { isSessionFailed, lockPin, logout, refreshSession } from './session.ts';
let calls: string[];
let responses: (() => Response | Promise<Response>)[];
let navigated: string[];
let shown: string[];

const ok = (body?: unknown) => () => new Response(body === undefined ? '' : JSON.stringify(body), { status: 200 });
const fail = (status: number, code: string) => () => new Response(JSON.stringify({ error: { code, message: code } }), { status });
const session = { shopId: 1, shopName: '모의 뷰티샵', currentStaff: { id: 1, name: '스탭1' }, pinStaff: null, pinExpiresAt: null, features: {} };

beforeEach(() => {
  calls = [];
  responses = [];
  navigated = [];
  shown = [];
  (globalThis as { document?: unknown }).document = { cookie: '' };
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push(`${init.method} ${url}`);
    const next = responses.shift();
    if (!next) throw new TypeError('연결 실패');
    return next();
  }) as typeof fetch;
  configureApi({ navigate: (p) => navigated.push(p), showError: (m) => shown.push(m), promptPin: async () => false });
});

test('세션 읽기가 실패하면 실패 상태가 되고, 다시 읽어 성공하면 풀린다 (#489)', async () => {
  responses = [fail(500, 'internal_error')];
  assert.equal(await refreshSession(), null);
  assert.equal(isSessionFailed(), true);

  responses = []; // 네트워크 오류도 같다
  assert.equal(await refreshSession(), null);
  assert.equal(isSessionFailed(), true);

  responses = [ok(session)];
  assert.deepEqual(await refreshSession(), session);
  assert.equal(isSessionFailed(), false);
});

test('로그아웃이 실패해도 던지지 않고, 응답 전 다시 눌러도 한 번만 보낸다', async () => {
  responses = [fail(500, 'internal_error')];
  await Promise.all([logout(), logout()]);
  assert.deepEqual(calls, ['DELETE /api/session']);
  assert.equal(shown.length, 1);
  assert.deepEqual(navigated, []);

  responses = [ok()];
  await logout();
  assert.deepEqual(navigated, ['/login']);
});

test('잠금이 실패해도 던지지 않고 세션을 다시 읽지 않는다', async () => {
  responses = [fail(500, 'internal_error')];
  await lockPin();
  assert.deepEqual(calls, ['DELETE /api/session/pin']);
});

/** 응답을 직접 풀 때까지 붙잡아 두는 fetch 응답 (느린 네트워크 흉내) */
function delayed(body: unknown) {
  let release!: () => void;
  const arrived = new Promise<void>((resolve) => (release = resolve));
  return { respond: () => arrived.then(ok(body)), release };
}

const owner = { id: 9, name: '원장', owner: true };
const pinned = { ...session, pinStaff: owner, pinExpiresAt: '2999-01-01T00:00:00+09:00' };

test('잠금 전에 출발한 세션 읽기가 늦게 도착해도 잠금 상태를 덮어쓰지 않는다 (#680)', async () => {
  const late = delayed(pinned);
  responses = [late.respond, ok(), ok(session)];
  const before = refreshSession(); // [연장] · 만료 타이머가 보낸 읽기: 잠금 전 상태
  await lockPin(); // DELETE 뒤 새로 읽는다 (진행 중인 읽기를 같이 받지 않음)
  assert.deepEqual(calls, ['GET /api/session', 'DELETE /api/session/pin', 'GET /api/session']);

  late.release();
  // 늦게 온 응답은 버려지고, 지금 값은 잠금 뒤 상태다
  assert.deepEqual(await before, session);
});

test('근무자 전환 뒤 새로 읽기는 전환 전에 출발한 읽기를 같이 받지 않는다 (#680)', async () => {
  const switched = { ...session, currentStaff: { id: 2, name: '스탭2' } };
  const late = delayed(pinned);
  responses = [late.respond, ok(switched)];
  const before = refreshSession();
  assert.deepEqual(await refreshSession({ fresh: true }), switched);
  assert.equal(calls.length, 2);

  late.release();
  assert.deepEqual(await before, switched);
});

test('fresh가 아니면 진행 중인 읽기를 같이 받아 한 번만 보낸다', async () => {
  responses = [ok(session)];
  const [a, b] = await Promise.all([refreshSession(), refreshSession()]);
  assert.deepEqual(a, session);
  assert.deepEqual(b, session);
  assert.deepEqual(calls, ['GET /api/session']);
});

test('로그아웃 전에 출발한 세션 읽기가 늦게 도착해도 세션을 되살리지 않는다 (#680)', async () => {
  const late = delayed(pinned);
  responses = [late.respond, ok()];
  const before = refreshSession();
  await logout();
  assert.deepEqual(navigated, ['/login']);

  late.release();
  assert.equal(await before, null);
});
