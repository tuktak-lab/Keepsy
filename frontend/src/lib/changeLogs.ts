// 변경 이력 화면 계산 (순수 함수). API는 GET /api/change-logs (Keepsy #577, 원장 PIN 전용, 최신순 페이지).
// 계약 문서 반영은 #571에서 구현 뒤에 한다. 서버가 조건을 다시 검사한다 (NFR-08).
import { t } from './i18n.ts';
import type { MessageKey } from './messages/ko.ts';

export type ChangeLogItem = {
  id: number;
  changedAt: string;
  staffId: number | null;
  staffName: string | null;
  actorType: 'STAFF' | 'SYSTEM';
  access: 'PUBLIC' | 'PIN' | 'OWNER_PIN' | null;
  targetType: string;
  targetId: number | null;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

export type ChangeLogPage = { items: ChangeLogItem[]; page: number; size: number; totalElements: number };

export type ChangeLogFilter = { from: string; to: string; staffId: string; targetType: string; action: string };

export const EMPTY_FILTER: ChangeLogFilter = { from: '', to: '', staffId: '', targetType: '', action: '' };

export const PAGE_SIZE = 20;

/** 서버의 대상 유형 (common/audit/ChangeLogger) */
export const TARGET_TYPES = [
  'CUSTOMER',
  'RESERVATION',
  'VISIT',
  'PAYMENT',
  'STAFF',
  'SHOP_SETTINGS',
  'SHOP',
  'FEATURE_LOCK',
  'DAY_OFF',
  'SERVICE_CATEGORY',
  'SERVICE_MENU',
  'CATEGORY_CYCLE',
] as const;

export const ACTIONS = ['CREATE', 'UPDATE', 'DELETE', 'CANCEL', 'NO_SHOW', 'COMPLETE', 'IMPORT'] as const;

/** 자유 텍스트 · PIN처럼 값을 남기지 않은 필드 (서버 ChangeLogger.CHANGED) */
export const CHANGED = '__CHANGED__';

const TARGET_LABEL: Record<(typeof TARGET_TYPES)[number], MessageKey> = {
  CUSTOMER: 'changeLog.target.CUSTOMER',
  RESERVATION: 'changeLog.target.RESERVATION',
  VISIT: 'changeLog.target.VISIT',
  PAYMENT: 'changeLog.target.PAYMENT',
  STAFF: 'changeLog.target.STAFF',
  SHOP_SETTINGS: 'changeLog.target.SHOP_SETTINGS',
  SHOP: 'changeLog.target.SHOP',
  FEATURE_LOCK: 'changeLog.target.FEATURE_LOCK',
  DAY_OFF: 'changeLog.target.DAY_OFF',
  SERVICE_CATEGORY: 'changeLog.target.SERVICE_CATEGORY',
  SERVICE_MENU: 'changeLog.target.SERVICE_MENU',
  CATEGORY_CYCLE: 'changeLog.target.CATEGORY_CYCLE',
};

const ACTION_LABEL: Record<(typeof ACTIONS)[number], MessageKey> = {
  CREATE: 'changeLog.action.CREATE',
  UPDATE: 'changeLog.action.UPDATE',
  DELETE: 'changeLog.action.DELETE',
  CANCEL: 'changeLog.action.CANCEL',
  NO_SHOW: 'changeLog.action.NO_SHOW',
  COMPLETE: 'changeLog.action.COMPLETE',
  IMPORT: 'changeLog.action.IMPORT',
};

/** 모르는 값(서버가 나중에 더한 유형)은 그대로 보여 준다 */
export const targetLabel = (type: string): string =>
  type in TARGET_LABEL ? t(TARGET_LABEL[type as keyof typeof TARGET_LABEL]) : type;

export const actionLabel = (action: string): string =>
  action in ACTION_LABEL ? t(ACTION_LABEL[action as keyof typeof ACTION_LABEL]) : action;

/** 기간이 거꾸로면 메시지, 맞으면 null */
export function validateFilter(f: ChangeLogFilter): string | null {
  return f.from && f.to && f.from > f.to ? t('changeLog.err.range') : null;
}

/** 빈 조건은 보내지 않는다 */
export function changeLogPath(f: ChangeLogFilter, page: number, size = PAGE_SIZE): string {
  const q = new URLSearchParams();
  if (f.from) q.set('from', f.from);
  if (f.to) q.set('to', f.to);
  if (f.staffId) q.set('staffId', f.staffId);
  if (f.targetType) q.set('targetType', f.targetType);
  if (f.action) q.set('action', f.action);
  q.set('page', String(page));
  q.set('size', String(size));
  return `/api/change-logs?${q.toString()}`;
}

/** 필드 값 한 칸 표시 */
export function formatValue(v: unknown): string {
  if (v === undefined || v === null || v === '') return '-';
  if (v === CHANGED) return t('changeLog.changed');
  if (typeof v === 'boolean') return v ? t('changeLog.yes') : t('changeLog.no');
  if (Array.isArray(v)) return v.length ? v.map(formatValue).join(', ') : '-';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** 변경 전후 비교 줄: 두 쪽 필드를 합친 순서대로 (변경 전 필드 먼저) */
export function diffRows(item: Pick<ChangeLogItem, 'before' | 'after'>): { field: string; before: string; after: string }[] {
  const before = item.before ?? {};
  const after = item.after ?? {};
  const fields = [...Object.keys(before), ...Object.keys(after).filter((k) => !(k in before))];
  return fields.map((field) => ({
    field,
    before: item.before ? formatValue(before[field]) : '-',
    after: item.after ? formatValue(after[field]) : '-',
  }));
}

/** 페이지 수 (0건이어도 1쪽) */
export const pageCount = (total: number, size = PAGE_SIZE): number => Math.max(1, Math.ceil(total / size));
