// 고객 기본 정보 수정 (명세서 2장 「고객 기본 정보 수정」, 결정 F78). PATCH /api/customers/{id}는 칸을 통째로 받되,
// 번호는 비워 두면 서버가 지금 번호를 그대로 둔다. 화면은 전체 번호를 조회하지 않는다 (CONTACT_FULL을 따로 요구하지 않게).
import type { AcquisitionChannel, Gender } from '../features/customer/types';
import { isValidBirthDate, todayParts, type Today } from './birthDate.ts';
import { t } from './i18n.ts';
import { PHONE_FORMAT } from './newCustomer.ts';

export type CustomerEditValues = {
  name: string;
  /** 비어 있으면 번호를 바꾸지 않는다 */
  phone: string;
  gender: Gender | '';
  /** 생년월일 `YYYYMMDD` 8자리. 비어 있으면 없음 (F91) */
  birthDate: string;
  /**
   * 연도만 있는 기존 고객의 출생 연도. 생년월일 칸을 비워 둔 채 저장해도 연도가 사라지지 않게 그대로 다시 보낸다 (월일을 지어내지 않는다).
   * 생년월일이 있던 고객이거나 아무것도 없던 고객이면 null
   */
  keepYear: number | null;
  channel: AcquisitionChannel | '';
};

/** 첫 번째 입력 오류 사유. 없으면 null. 서버가 다시 검사한다 (NFR-08) */
export function validateCustomerEdit(v: CustomerEditValues, today: Today = todayParts()): string | null {
  const name = v.name.trim();
  if (!name) return t('customer.new.needName');
  if (name.length > 50) return t('customer.new.nameMax');
  const phone = v.phone.trim();
  if (phone && !PHONE_FORMAT.test(phone)) return t('customer.new.phoneFormat');
  const birth = v.birthDate.trim();
  if (birth && !isValidBirthDate(birth, today)) return t('customer.birthDate.invalid');
  return null;
}

/** 빈 선택 칸은 null(서버가 비움), 번호는 비어 있으면 null(서버가 그대로 둠). 선호 언어는 보내지 않는다(서버가 그대로 둠, F76 ①) */
export function toCustomerEditRequest(v: CustomerEditValues) {
  return {
    name: v.name.trim(),
    phone: v.phone.trim() || null,
    gender: v.gender || null,
    // 생년월일이 있으면 그것만, 비웠으면 연도만 있던 고객의 연도를 그대로(없으면 null = 비움). birthDate를 빼면 서버가 생년월일을 비우고 birthYear를 저장한다
    ...(v.birthDate.trim() ? { birthDate: v.birthDate.trim() } : { birthYear: v.keepYear }),
    acquisitionChannel: v.channel || null,
  };
}
