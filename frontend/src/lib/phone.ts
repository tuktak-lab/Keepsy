// 전화번호 입력칸의 하이픈 자동 입력. 숫자만 남겨 자리 수에 맞게 `-`를 넣는다 (입력 중인 앞부분도 같은 규칙).
// 서버는 하이픈이 있어도 없어도 받으므로(고객 `010-?\d{4}-?\d{4}`, 매장 번호 SHOP_NUMBER) 화면에서 보기 좋게만 맞춘다.

/** 국번 뒤를 가운데 · 끝 4자리로 나눈다. 가운데는 끝 4자리를 뺀 나머지 (3자리 또는 4자리) */
function splitRest(head: string, rest: string, midMax: number): string {
  if (!rest) return head;
  if (rest.length <= midMax) return `${head}-${rest}`;
  const mid = rest.length - 4 > midMax ? midMax : Math.max(rest.length - 4, 3);
  return `${head}-${rest.slice(0, mid)}-${rest.slice(mid)}`;
}

/**
 * 입력값을 전화번호 모양으로 바꾼다.
 * - 휴대폰 `01x`: 010-0000-0000 (입력 중에도 가운데 4자리)
 * - 서울 `02`: 02-000-0000 · 02-0000-0000
 * - 대표번호 `15xx · 16xx · 18xx`: 1588-0000
 * - 그 밖의 지역 · 080 등 `0xx`: 031-000-0000 · 031-0000-0000
 */
export function formatPhone(input: string): string {
  const d = input.replace(/\D/g, '');
  if (d.startsWith('01')) {
    const x = d.slice(0, 11);
    if (x.length <= 3) return x;
    if (x.length <= 7) return `${x.slice(0, 3)}-${x.slice(3)}`;
    return `${x.slice(0, 3)}-${x.slice(3, 7)}-${x.slice(7)}`;
  }
  if (d.startsWith('02')) {
    const x = d.slice(0, 10);
    return x.length <= 2 ? x : splitRest('02', x.slice(2), 4);
  }
  if (/^1[568]/.test(d)) {
    const x = d.slice(0, 8);
    return x.length <= 4 ? x : `${x.slice(0, 4)}-${x.slice(4)}`;
  }
  const x = d.slice(0, 11);
  return x.length <= 3 ? x : splitRest(x.slice(0, 3), x.slice(3), 4);
}
