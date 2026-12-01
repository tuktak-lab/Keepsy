// PIN 인증 남은 시간 계산 (FR-ACC-08, F82 · #545). 화면 표시와 만료 타이머가 같이 쓴다.

/** setTimeout이 받을 수 있는 최대 대기(약 24.8일). 넘기면 브라우저가 바로 실행해 세션을 계속 다시 읽는다 */
export const MAX_TIMEOUT = 2_147_483_647;

/** 만료 시각까지 기다릴 ms (만료 직후 서버 판단과 맞추려고 0.5초 더). 0 ~ MAX_TIMEOUT */
export function expiryDelay(expiresAt: string, now: number): number {
  const wait = new Date(expiresAt).getTime() - now + 500;
  return Math.min(Math.max(wait, 0), MAX_TIMEOUT);
}

/** 남은 초 (0 이상) */
export function remainingSeconds(expiresAt: string, now: number): number {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
}

/** 남은 초 → `9:05` */
export function formatRemaining(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
