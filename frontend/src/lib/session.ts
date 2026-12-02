// 매장 세션 상태 (GET /api/session, docs CONTRACTS 6장 ACC). 상단 근무자 · PIN 인증 표시와 PinGate가 같은 값을 본다.
// 근무자 · PIN 인증을 바꾸는 화면(예: /shift)은 성공한 뒤 refreshSession()을 불러 상단 표시를 맞춘다.
import { useEffect, useSyncExternalStore } from 'react';
import { api, navigate } from './api.ts';
import { expiryDelay } from './pinTimer.ts';

export type StaffRef = { id: number; name: string };
/** PIN 인증 스탭. owner면 원장 PIN 잠금 영역도 연다 (Keepsy #572) */
export type PinStaffRef = StaffRef & { owner: boolean };
/** 기능 키별 설정 (CONTRACTS 3장 「기능 키」) */
export type Access = 'PUBLIC' | 'PIN' | 'OWNER_PIN';

export type Session = {
  shopId: number;
  shopName: string;
  currentStaff: StaffRef | null;
  pinStaff: PinStaffRef | null;
  pinExpiresAt: string | null;
  features: Record<string, Access>;
};

/** 화면에서 그 기능을 열지 (표시용, 권한 검사는 API가 한다 NFR-04). 원장 PIN은 PIN 인증 스탭이 원장일 때만 */
export function canOpen(s: Session | null, feature: string): boolean {
  if (!s) return false;
  const access = s.features[feature];
  if (access === 'PUBLIC') return true;
  if (access === 'OWNER_PIN') return s.pinStaff?.owner === true;
  return s.pinStaff !== null;
}

let current: Session | null = null;
let loading: Promise<Session | null> | null = null;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
/** 마지막 세션 읽기가 실패했는지 (500 · 네트워크 등, #489). 다시 읽어 성공하거나 로그아웃하면 false */
let failed = false;
let loggingOut = false;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((l) => l());
}

function set(next: Session | null): void {
  current = next;
  failed = false;
  scheduleExpiryCheck(next);
  notify();
}

// PIN 인증은 인증 · 연장한 때부터 10분 뒤 풀리고, 잠긴 기능을 써도 늘어나지 않는다. 늘리려면 extendPin() (FR-ACC-08, F82).
// 만료 시각이 되면 다시 읽어서, 그 사이 (다른 탭에서) 연장됐으면 표시를 유지하고 아니면 내린다. 조회는 만료를 연장하지 않는다.
function scheduleExpiryCheck(s: Session | null): void {
  clearTimeout(expiryTimer);
  if (!s?.pinExpiresAt) return;
  expiryTimer = setTimeout(() => void refreshSession(), expiryDelay(s.pinExpiresAt, Date.now()));
}

/** 서버에서 세션을 다시 읽는다. 로그인이 안 됐으면 api.ts 규칙대로 /login으로 가고 null */
export function refreshSession(): Promise<Session | null> {
  loading ??= api<Session>('/api/session')
    .then((s) => {
      set(s);
      return s;
    })
    .catch(() => {
      // 지금 값은 그대로 두고 실패만 알린다. 화면은 useSessionFailed()로 「다시 시도」를 보여 준다
      failed = true;
      notify();
      return null;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** 잠긴 기능 PIN 인증 (POST /api/session/pin). 실패하면 ApiError를 던진다 (pin_invalid · pin_locked · invalid) */
export async function authenticatePin(pin: string): Promise<void> {
  await api('/api/session/pin', { method: 'POST', body: { pin }, silent: true });
  await refreshSession();
}

/** [연장]: PIN 재입력 없이 지금부터 10분으로 (PUT /api/session/pin, F82).
 *  이미 만료됐으면 서버가 pin_required로 거절하고, api.ts가 PIN 입력 창을 띄워 다시 인증하면 연장을 다시 보낸다 */
export async function extendPin(): Promise<void> {
  try {
    await api('/api/session/pin', { method: 'PUT' });
  } catch {
    // 오류 안내 · PIN 입력 창은 api.ts가 했다. 취소했으면 만료된 표시를 내리려고 아래에서 다시 읽는다
  }
  await refreshSession();
}

/** [잠금]: PIN 인증만 해제하고 현재 근무자는 그대로 둔다 */
export async function lockPin(): Promise<void> {
  try {
    await api('/api/session/pin', { method: 'DELETE' });
  } catch {
    return; // 오류 안내는 api.ts가 했다
  }
  await refreshSession();
}

/** 로그아웃: 근무자 · PIN 인증도 함께 해제된다 (FR-ACC-02 · 10). 실패해도 던지지 않는다 (오류 안내는 api.ts) */
export async function logout(): Promise<void> {
  if (loggingOut) return; // 여러 번 눌러도 한 번만 보낸다
  loggingOut = true;
  try {
    await api('/api/session', { method: 'DELETE' });
    set(null);
    navigate('/login');
  } catch {
    // 오류 안내 · 로그인 화면 이동(unauthorized)은 api.ts가 했다
  } finally {
    loggingOut = false;
  }
}

/** 마지막 세션 읽기가 실패했으면 true */
export function isSessionFailed(): boolean {
  return failed;
}

/** isSessionFailed()를 구독한다. 세션이 없을 때 「다시 시도」(refreshSession)를 보여 주는 데 쓴다 */
export function useSessionFailed(): boolean {
  return useSyncExternalStore(subscribe, isSessionFailed, () => false);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 현재 세션. 처음 읽는 중이거나 정적 빌드(서버)에서는 null */
export function useSession(): Session | null {
  const session = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
  useEffect(() => {
    if (!current) void refreshSession();
  }, []);
  return session;
}

/** 공통 레이아웃용: 세션을 읽었는데 현재 근무자가 없으면 근무자 PIN 화면으로 보낸다 (FR-ACC-10) */
export function useWorkerRequired(session: Session | null): void {
  useEffect(() => {
    if (session && !session.currentStaff) navigate('/shift');
  }, [session]);
}
