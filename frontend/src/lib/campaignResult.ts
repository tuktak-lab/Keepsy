// 캠페인 결과 화면 계산 (순수 함수). 값은 docs CONTRACTS 3절 「캠페인 상태」 · 「발송 상태」, 4장 퍼널 · 대조군 비교

import { t } from './i18n.ts';
import type { MessageKey } from './messages/ko.ts';

export const CAMPAIGN_STATUS_LABEL: Record<string, string> = {
  get DRAFT() {
    return t('campaign.status.draft');
  },
  get SCHEDULED() {
    return t('campaign.status.scheduled');
  },
  get SENDING() {
    return t('campaign.status.sending');
  },
  get SENT() {
    return t('campaign.status.sent');
  },
  get CANCELED() {
    return t('campaign.status.canceled');
  },
};

export const SEND_STATUS_LABEL: Record<string, string> = {
  get PENDING() {
    return t('campaign.send.pending');
  },
  get SENT() {
    return t('campaign.send.sent');
  },
  get FAILED() {
    return t('campaign.send.failed');
  },
};

/**
 * 발송 실패 사유: 서버는 고정 한국어 문구를 준다 (가상 발송기 VirtualMessageSender, 발송 시점 제외 CampaignSendService).
 * 아는 문구만 화면 언어로 바꾸고 나머지는 그대로
 */
const FAILURE_KEY: Record<string, MessageKey> = {
  '번호 형식 오류': 'campaign.fail.invalidPhone',
  '가상 발송 실패': 'campaign.fail.random',
  '마케팅 동의 철회': 'campaign.fail.noMarketingConsent',
  '삭제된 고객': 'campaign.fail.deletedCustomer',
  '발송 불가': 'campaign.fail.unsendable',
  '재발송 제한': 'campaign.fail.resendLimited',
  '야간 광고 동의 없음': 'campaign.fail.noNightAdConsent',
};
export const failureText = (reason: string): string => (FAILURE_KEY[reason] ? t(FAILURE_KEY[reason]) : reason);

/**
 * 연결 매출 경로 (FR-ANL-02 · 04). 고객 ID를 주면 그 고객들의 연결 매출(`customers`, 보낸 순서)도 함께 받는다.
 * 캠페인 상세 한 페이지(최대 100명)의 ID를 그대로 보낸다 (CONTRACTS 6장 `GET …/revenue`)
 */
export const revenuePath = (campaignId: number, customerIds: number[] = []): string =>
  `/api/campaigns/${campaignId}/revenue` + (customerIds.length ? `?customerIds=${customerIds.join(',')}` : '');

/** 전환율(%) 글자. 분모가 0이면 보이지 않는다 (CONTRACTS 퍼널 · 대조군 비교) */
export const rateText = (count: number, base: number): string | null => (base > 0 ? `${Math.round((count / base) * 1000) / 10}%` : null);
