// 생년월일 `YYYYMMDD` 8자리 (선택 입력). 계약: docs CONTRACTS 「고객 (CUS)」 `birthDate` (F91, Keepsy #636).
// 규칙: 실제 있는 날짜, 1900-01-01 ~ 오늘. 빈 값은 없음. 서버가 다시 검사한다 (NFR-08).

export type Today = { year: number; month: number; day: number };

export const todayParts = (now: Date = new Date()): Today => ({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });

/** 입력칸에 넣을 글자: 숫자만 8자리까지 (하이픈 · 점 등은 빼고 저장 · 전송은 이 값) */
export const digits8 = (text: string): string => text.replace(/\D/g, '').slice(0, 8);

/**
 * 입력칸에 보이는 값: 숫자 사이에 하이픈을 자동으로 넣는다 (`1995` → `1995-1` → `1995-11-11`).
 * 하이픈은 다음 숫자를 칠 때 붙여서, 지울 때 하이픈에서 멈추지 않는다
 */
export function birthInputText(digits: string): string {
  const d = digits8(digits);
  if (d.length <= 4) return d;
  if (d.length <= 6) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
}

/** 그 8자리가 실제 있는 날짜이고 1900-01-01 ~ 오늘인가 (빈 값은 호출하는 쪽에서 먼저 거른다) */
export function isValidBirthDate(text: string, today: Today): boolean {
  if (!/^\d{8}$/.test(text)) return false;
  const y = Number(text.slice(0, 4));
  const m = Number(text.slice(4, 6));
  const d = Number(text.slice(6, 8));
  const real = new Date(Date.UTC(y, m - 1, d));
  if (real.getUTCFullYear() !== y || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) return false; // 20050230 같은 없는 날짜
  if (y < 1900) return false;
  return y * 10000 + m * 100 + d <= today.year * 10000 + today.month * 100 + today.day;
}

/** 상세에서 보일 글자. 생년월일이 있으면 `1995.11.11`, 연도만 있는 기존 고객은 `1995`, 둘 다 없으면 null */
export function birthText(birthDate: string | null | undefined, birthYear: number | null | undefined): string | null {
  if (birthDate && /^\d{8}$/.test(birthDate)) return `${birthDate.slice(0, 4)}.${birthDate.slice(4, 6)}.${birthDate.slice(6, 8)}`;
  return birthYear ? String(birthYear) : null;
}
