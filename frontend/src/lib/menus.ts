// 시술 메뉴 · 카테고리 기본 주기 계산 (FR-SET-02, 순수 함수). 요청 규칙은 docs CONTRACTS 6장 「매장 설정 (SET)」
// POST · PATCH /api/service-menus, GET · PUT /api/category-cycles. 서버가 다시 검사한다 (NFR-08).

import { t } from './i18n.ts';
import type { MessageKey } from './messages/ko.ts';

/** 기본 카테고리 5개 (CONTRACTS 3장, 매장 업종 F72). 매장이 더한 카테고리는 `C{n}` 코드다 (F84, #536) */
export const CATEGORIES = ['NAIL', 'LASH', 'WAXING', 'SEMI_PERMANENT', 'ETC'] as const;
/** 카테고리 코드: 기본 5개 또는 매장이 더한 `C{n}` */
export type Category = string;

const DEFAULT_LABEL: Record<string, MessageKey> = {
  NAIL: 'category.nail',
  LASH: 'category.lash',
  WAXING: 'category.waxing',
  SEMI_PERMANENT: 'category.semi',
  ETC: 'category.etc',
};

/** 서버가 준 카테고리 이름 (매장이 더한 카테고리 · 이름을 바꾼 기본 카테고리). 기본 이름이면 서버는 name을 비워 준다 */
const names = new Map<string, string>();

/** GET /api/service-categories 결과로 이름표를 채운다 (lib/categories가 부른다) */
export function setCategoryNames(items: readonly { code: string; name: string | null }[]): void {
  names.clear();
  for (const c of items) if (c.name) names.set(c.code, c.name);
}

/**
 * 카테고리 표시 이름: 서버 이름 → 기본 5개의 화면 언어 문구 → 코드 그대로.
 * 기존 화면이 `CATEGORY_LABEL[code]`로 읽으므로 객체 모양을 유지한다 (문구는 읽을 때 정한다)
 */
export const CATEGORY_LABEL: Record<string, string> = new Proxy({} as Record<string, string>, {
  get: (_, code) => (typeof code !== 'string' ? undefined : (names.get(code) ?? (DEFAULT_LABEL[code] ? t(DEFAULT_LABEL[code]) : code))),
});

// ── 켜 둔 매장 업종 (CONTRACTS 3절 「매장 업종」) ──
// `industries`: GET /api/shop의 켜 둔 업종 = 사용 중인 카테고리 코드(매장이 더한 것 포함, 서버 순서).
// undefined는 아직 모름(불러오는 중), null은 불러오지 못해 모름.

/** 선택지에 보일 카테고리. 모르면(null) 기본 5개, 불러오는 중(undefined)에는 아직 아무것도 보이지 않는다 */
export function enabledCategories(industries: readonly string[] | null | undefined): Category[] {
  if (industries === undefined) return [];
  return industries === null ? [...CATEGORIES] : [...industries];
}

/**
 * 새로 고를 수 있는 메뉴: 켜 둔 업종의 메뉴, 그리고 이미 골라 둔 메뉴(`keepIds`).
 * 끈 업종의 메뉴가 이미 예약 · 마감에 들어 있으면 그 선택은 끊기지 않게 계속 보인다.
 */
export function pickableMenus<T extends { id: number; category: string }>(menus: T[], industries: readonly string[] | null | undefined, keepIds: readonly number[] = []): T[] {
  if (industries === undefined) return [];
  return menus.filter((m) => industries === null || industries.includes(m.category) || keepIds.includes(m.id));
}

/** 메뉴 예측 속성 (E5). 한글 설명은 명세서 FR-SET-02 */
export type PredictionAttribute = 'NORMAL' | 'EXCLUDE' | 'END_SIGNAL';
export const ATTRIBUTES: [PredictionAttribute, MessageKey][] = [
  ['NORMAL', 'settings.attr.normal'],
  ['EXCLUDE', 'settings.attr.exclude'],
  ['END_SIGNAL', 'settings.attr.endSignal'],
];
export const ATTRIBUTE_LABEL: Record<PredictionAttribute, string> = {
  get NORMAL() {
    return t('settings.attr.normal');
  },
  get EXCLUDE() {
    return t('settings.attr.exclude');
  },
  get END_SIGNAL() {
    return t('settings.attr.endSignal');
  },
};

export type Menu = {
  id: number;
  category: Category;
  name: string;
  price: number;
  durationMinutes: number;
  cycleMinDays: number;
  cycleMaxDays: number;
  predictionAttribute: PredictionAttribute;
};

/** 소요 시간 고르기: 30분 단위, 30분 ~ 8시간 */
export const DURATION_STEPS = Array.from({ length: 16 }, (_, i) => (i + 1) * 30);

/** `90 → "1시간 30분"`, `120 → "2시간"`, `30 → "30분"` */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return t('common.minutes', { n: m });
  return m === 0 ? t('reservation.form.hours', { h }) : t('settings.menu.hm', { h, m });
}

/** 화면의 입력값. 숫자 칸은 입력 중 값을 허용하려고 문자열 */
export type MenuValues = {
  name: string;
  price: string;
  durationMinutes: number;
  cycleMinDays: string;
  cycleMaxDays: string;
  predictionAttribute: PredictionAttribute;
};

export const toMenuValues = (m: Menu): MenuValues => ({
  name: m.name,
  price: String(m.price),
  durationMinutes: m.durationMinutes,
  cycleMinDays: String(m.cycleMinDays),
  cycleMaxDays: String(m.cycleMaxDays),
  predictionAttribute: m.predictionAttribute,
});

/** 새 메뉴의 기본값: 카테고리 기본 주기에서 시작한다 (FR-SET-02) */
export const emptyMenuValues = (cycle: { minDays: number; maxDays: number } | undefined): MenuValues => ({
  name: '',
  price: '0',
  durationMinutes: 60,
  cycleMinDays: String(cycle?.minDays ?? 28),
  cycleMaxDays: String(cycle?.maxDays ?? 42),
  predictionAttribute: 'NORMAL',
});

const intOrNull = (s: string): number | null => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);

/** 첫 번째 입력 오류 사유. 없으면 null */
export function validateMenu(v: MenuValues): string | null {
  const name = v.name.trim();
  if (!name) return t('settings.menu.vName');
  if (name.length > 100) return t('settings.menu.vNameMax');
  if (intOrNull(v.price) === null) return t('settings.menu.vPrice');
  if (v.durationMinutes < 30 || v.durationMinutes % 30 !== 0) return t('settings.menu.vDuration');
  const min = intOrNull(v.cycleMinDays);
  const max = intOrNull(v.cycleMaxDays);
  if (min === null || max === null) return t('settings.menu.vCycleNumber');
  if (min < 1 || max < 1) return t('settings.menu.vCycleMin1');
  if (min > max) return t('settings.menu.vCycleOrder');
  return null;
}

/** 추가 요청 본문. 카테고리는 여기서만 보낸다 (수정에서는 바꿀 수 없음, F31) */
export function toCreateRequest(category: Category, v: MenuValues) {
  return {
    category,
    name: v.name.trim(),
    price: intOrNull(v.price),
    durationMinutes: v.durationMinutes,
    cycleMinDays: intOrNull(v.cycleMinDays),
    cycleMaxDays: intOrNull(v.cycleMaxDays),
    predictionAttribute: v.predictionAttribute,
  };
}

/** 수정 요청 본문: 실제로 바뀐 칸만 보낸다 (F31). 바뀐 것이 없으면 빈 객체 */
export function toPatchRequest(original: Menu, v: MenuValues): Record<string, string | number> {
  const body: Record<string, string | number> = {};
  if (v.name.trim() !== original.name) body.name = v.name.trim();
  const price = intOrNull(v.price);
  if (price !== null && price !== original.price) body.price = price;
  if (v.durationMinutes !== original.durationMinutes) body.durationMinutes = v.durationMinutes;
  const min = intOrNull(v.cycleMinDays);
  const max = intOrNull(v.cycleMaxDays);
  if (min !== null && min !== original.cycleMinDays) body.cycleMinDays = min;
  if (max !== null && max !== original.cycleMaxDays) body.cycleMaxDays = max;
  if (v.predictionAttribute !== original.predictionAttribute) body.predictionAttribute = v.predictionAttribute;
  return body;
}

/** 기본 주기나 예측 속성이 바뀌면 그 메뉴를 받은 고객 전체의 예측을 다시 계산한다 (FR-SET-02, FR-PRD-01). 이름 · 가격 · 소요 시간만이면 아님 */
export const changesPrediction = (patch: Record<string, unknown>): boolean => 'cycleMinDays' in patch || 'cycleMaxDays' in patch || 'predictionAttribute' in patch;

// ── 카테고리 기본 주기 ──
export type CategoryCycle = { category: Category; minDays: number; maxDays: number };

/** 입력 칸 (문자열) */
export type CycleValues = Record<Category, { minDays: string; maxDays: string }>;

/** 사용 중인 카테고리의 기본 주기 (서버 순서 그대로) */
export const toCycleValues = (cycles: CategoryCycle[]): CycleValues =>
  Object.fromEntries(cycles.map((c) => [c.category, { minDays: String(c.minDays), maxDays: String(c.maxDays) }]));

export function validateCycles(v: CycleValues): string | null {
  for (const c of Object.keys(v)) {
    const min = intOrNull(v[c].minDays);
    const max = intOrNull(v[c].maxDays);
    if (min === null || max === null) return t('settings.menu.vCatNumber', { category: CATEGORY_LABEL[c] });
    if (min < 1) return t('settings.menu.vCatMin1', { category: CATEGORY_LABEL[c] });
    if (min > max) return t('settings.menu.vCatOrder', { category: CATEGORY_LABEL[c] });
  }
  return null;
}

/** 화면에 있는 카테고리를 모두 보낸다 (서버는 보낸 카테고리만 바꾼다) */
export const toCyclesRequest = (v: CycleValues): CategoryCycle[] =>
  Object.entries(v).map(([c, x]) => ({ category: c, minDays: intOrNull(x.minDays) as number, maxDays: intOrNull(x.maxDays) as number }));

// ── 매장이 정하는 카테고리 (F84, #536) ──
export type NewCategoryValues = { name: string; minDays: string; maxDays: string };

/** 카테고리 더하기 · 이름 바꾸기 입력 검사 (서버와 같은 규칙: 이름 1~30자, 기본 주기 1일 이상 · 최소 ≤ 최대). 이름만 바꿀 때는 주기를 보지 않는다 */
export function validateNewCategory(v: NewCategoryValues, nameOnly = false): string | null {
  const name = v.name.trim();
  if (!name) return t('settings.cat.vName');
  if (name.length > 30) return t('settings.cat.vNameMax');
  if (nameOnly) return null;
  const min = intOrNull(v.minDays);
  const max = intOrNull(v.maxDays);
  const category = name;
  if (min === null || max === null) return t('settings.menu.vCatNumber', { category });
  if (min < 1) return t('settings.menu.vCatMin1', { category });
  if (min > max) return t('settings.menu.vCatOrder', { category });
  return null;
}

export const toCategoryRequest = (v: NewCategoryValues) => ({ name: v.name.trim(), cycleMinDays: intOrNull(v.minDays) as number, cycleMaxDays: intOrNull(v.maxDays) as number });
