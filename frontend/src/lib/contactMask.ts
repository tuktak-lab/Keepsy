// 고객 상세의 전체 연락처를 화면에 둘 수 있는 동안인지 (#638, NFR-04: 마스킹의 기준은 서버, 화면은 열린 원문을 오래 들고 있지 않는다)
// 열쇠(key): 전체 번호를 볼 수 있으면 「누가 인증했는지」, 못 보면 null. 잠그거나 만료되거나 인증 스탭이 바뀌면 열쇠가 달라진다.

import type { Session } from './session.ts';

type KeySession = Pick<Session, 'features' | 'pinStaff'>;

/** 전체 번호를 열 수 있는 상태면 그 상태를 나타내는 문자열, 아니면 null (공용 기능이면 'public') */
export function contactKey(s: KeySession | null): string | null {
  if (!s) return null;
  const access = s.features['CONTACT_FULL'];
  if (access === 'PUBLIC') return 'public';
  if (access === 'OWNER_PIN') return s.pinStaff?.owner === true ? `pin:${s.pinStaff.id}` : null;
  return s.pinStaff ? `pin:${s.pinStaff.id}` : null;
}

/**
 * 요청을 보낸 뒤 도착한 번호를 화면에 둬도 되는지.
 * 지금 열 수 없으면(잠금 · 만료) 버린다. 요청을 보낼 때 이미 인증돼 있었다면 그 인증이 그대로여야 한다
 * (요청 때 인증 전이었다면 PIN 창에서 인증한 뒤 도착한 것이라 지금 열 수 있으면 받는다)
 */
export function keepArrivedPhone(startKey: string | null, nowKey: string | null): boolean {
  if (nowKey === null) return false;
  return startKey === null || startKey === nowKey;
}
