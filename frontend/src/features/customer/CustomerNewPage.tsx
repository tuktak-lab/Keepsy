import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AppLink } from '@/components/common/AppLink';
import { toast } from '@/components/common/Toast';
import { api, ApiError } from '@/lib/api';
import { CHANNELS, CONSENT_METHODS, NEW_GENDERS } from '@/lib/newCustomer';
import { OPTIONAL_CONSENTS, privacyDesc, privacyLabel } from '@/lib/consents';
import { useShop } from '@/hooks/useIndustries';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import type {
  AcquisitionChannel,
  ConsentItem,
  ConsentMethod,
  CustomerCreateRequest,
  CustomerCreateResponse,
  Gender,
} from './types';
import styles from './CustomerNewPage.module.css';
import { t } from '@/lib/i18n';
import { formatPhone } from '@/lib/phone';
import { birthInputText, digits8, isValidBirthDate, todayParts } from '@/lib/birthDate';

// 고객 등록 (FR-CUS-01). POST /api/customers. 처리 스탭은 서버가 현재 근무자로 남긴다 (FR-ACC-10).
// 개인정보 수집 · 이용 동의(PRIVACY)가 없으면 고객으로 등록하지 않는다 (E3) — 그런 손님은 고객 없는 예약으로 시간만 막는다.
// 고객 선호 언어는 받지 않는다 (FR-I18N-01 범위 제외, F76). API 필드는 선택이라 보내지 않아도 된다.
// 성별은 필수이고 여성 · 남성만 고른다 (#635, F90). 기존 「기타」 고객은 기본 정보 수정에서 그대로 보인다.

type Field = 'name' | 'phone' | 'gender' | 'birthDate' | 'consents' | 'consentMethod';

export default function CustomerNewPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState<Gender | ''>('');
  const [birthDate, setBirthDate] = useState('');
  const [channel, setChannel] = useState<AcquisitionChannel | ''>('');
  const [privacy, setPrivacy] = useState(false);
  const [consents, setConsents] = useState<ConsentItem[]>([]);
  const [method, setMethod] = useState<ConsentMethod | ''>('');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  // 동의서의 보관 기간은 매장 설정값 (FR-SET-06). 모르는 동안은 개인정보 동의를 받지 않는다
  const [shopTry, setShopTry] = useState(0);
  const shop = useShop(shopTry);
  const privacyText = privacyDesc(shop?.retentionYears);

  const toggle = (item: ConsentItem) =>
    setConsents((list) => (list.includes(item) ? list.filter((c) => c !== item) : [...list, item]));

  /** 등록에 성공하면 true. 이동 확인의 [저장]으로도 불리므로 빠진 필수 항목은 안내하고 false (화면에 남는다) */
  async function save(): Promise<boolean> {
    if (pending) return false;
    setError('');
    setErrors({});
    const missing = !gender ? 'customer.new.needGender' : !privacy ? 'customer.new.needPrivacy' : !method ? 'customer.new.hintMethod' : !privacyText ? 'customer.new.retentionFailed' : null;
    if (missing || !gender || !method) {
      setError(t(missing ?? 'customer.new.retentionFailed'));
      return false;
    }
    // 생년월일은 선택이지만 적었다면 실제 있는 날짜여야 한다 (서버도 다시 검사한다, F91)
    if (birthDate && !isValidBirthDate(birthDate, todayParts())) {
      setErrors({ birthDate: t('customer.birthDate.invalid') });
      return false;
    }
    setPending(true);
    const body: CustomerCreateRequest = {
      name: name.trim(),
      phone: phone.trim(),
      consents: ['PRIVACY', ...consents],
      consentMethod: method,
      gender,
      birthDate: birthDate || undefined,
      acquisitionChannel: channel || undefined,
    };
    try {
      await api<CustomerCreateResponse>('/api/customers', { method: 'POST', body, silent: true });
      toast(t('customer.new.toast', { name: body.name }));
      router.push('/customers');
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid' && Array.isArray(err.details)) {
        const byField: Partial<Record<Field, string>> = {};
        for (const d of err.details as { field: string; reason: string }[]) byField[d.field as Field] ??= d.reason;
        setErrors(byField);
      } else if (err instanceof ApiError && err.code === 'duplicate') {
        setErrors({ phone: err.message });
      } else {
        setError(err instanceof ApiError ? err.message : t('common.pin.tryLater'));
      }
      setPending(false);
      return false;
    }
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!gender || !privacy || !method || !privacyText) return; // 버튼이 막혀 있어야 할 상태: 아무 일도 하지 않는다
    void save();
  }

  // 적다 만 칸이 있으면 이동 전에 확인한다 (#637)
  useUnsavedChanges(name !== '' || phone !== '' || gender !== '' || birthDate !== '' || channel !== '' || privacy || consents.length > 0 || method !== '', save);

  const fieldError = (f: Field) => errors[f] && <span className={styles.fieldError}>{errors[f]}</span>;

  return (
    <>
      <form className={styles.wrap} onSubmit={onSubmit}>
        <div className={styles.head}>
          <h1 className={styles.title}>{t('customer.new.title')}</h1>
          <p className={styles.sub}>{t('customer.new.sub')}</p>
        </div>

        <section className={styles.card} aria-labelledby="basic">
          <h2 id="basic" className={styles.cardTitle}>{t('customer.new.basic')}</h2>
          {/* 이름 · 휴대폰 · 성별 / 생년월일 · 유입 경로 (#606) */}
          <div className={styles.basicGrid}>
            <label className={styles.field}>
              <span className={styles.label}>
                {t('customer.new.name')} <em>{t('customer.required')}</em>
              </span>
              <input className={styles.input} value={name} onChange={(e) => setName(e.target.value)} maxLength={50} required aria-invalid={Boolean(errors.name)} />
              {fieldError('name')}
            </label>
            <label className={styles.field}>
              <span className={styles.label}>
                {t('customer.new.phone')} <em>{t('customer.required')}</em>
              </span>
              <input
                className={styles.input}
                type="tel"
                inputMode="numeric"
                placeholder="010-0000-0000"
                value={phone}
                onChange={(e) => setPhone(formatPhone(e.target.value))}
                required
                aria-invalid={Boolean(errors.phone)}
              />
              {fieldError('phone')}
            </label>
            <div className={styles.field}>
              <span className={styles.label} id="gender-label">
                {t('customer.new.gender')} <em>{t('customer.required')}</em>
              </span>
              <div className={styles.radios} role="radiogroup" aria-labelledby="gender-label" aria-required="true" aria-invalid={Boolean(errors.gender)}>
                {NEW_GENDERS.map(([value, label]) => (
                  <label key={value} className={styles.radio}>
                    <input type="radio" name="gender" checked={gender === value} onChange={() => setGender(value)} />
                    {t(label)}
                  </label>
                ))}
              </div>
              {fieldError('gender')}
            </div>
            <label className={styles.field}>
              <span className={styles.label}>{t('customer.new.birthDate')}</span>
              <input
                className={styles.input}
                inputMode="numeric"
                placeholder={t('customer.new.birthPlaceholder')}
                maxLength={10}
                value={birthInputText(birthDate)}
                onChange={(e) => setBirthDate(digits8(e.target.value))}
                aria-invalid={Boolean(errors.birthDate)}
              />
              {fieldError('birthDate')}
            </label>
            <label className={styles.field}>
              <span className={styles.label}>{t('customer.new.channelLabel')}</span>
              <select className={styles.input} value={channel} onChange={(e) => setChannel(e.target.value as AcquisitionChannel | '')}>
                <option value="">{t('customer.new.notSelected')}</option>
                {CHANNELS.map(([value, label]) => (
                  <option key={value} value={value}>{t(label)}</option>
                ))}
              </select>
            </label>
          </div>
        </section>

        <section className={styles.card} aria-labelledby="consent">
          <h2 id="consent" className={styles.cardTitle}>{t('customer.new.consentTitle')}</h2>

          {/* 필수 동의 · 선택 동의 4개 · 동의 받은 방법을 같은 2열 칸에 (폭 · 높이 · 정렬선 통일, #606) */}
          <div className={styles.consentGrid}>
            <label className={`${styles.consent} ${styles.required}`}>
              <input type="checkbox" checked={privacy && privacyText !== null} disabled={!privacyText} onChange={(e) => setPrivacy(e.target.checked)} />
              <span>
                <b>
                  {privacyLabel()} <em>{t('customer.required')}</em>
                </b>
                <span className={styles.consentDesc}>
                  {privacyText ??
                    (shop === undefined ? (
                      t('customer.new.retentionLoading')
                    ) : (
                      <>
                        {t('customer.new.retentionFailed')}{' '}
                        <button type="button" className={styles.secondary} onClick={() => setShopTry((n) => n + 1)}>
                          {t('common.retry')}
                        </button>
                      </>
                    ))}
                </span>
              </span>
            </label>
            {OPTIONAL_CONSENTS.map(([item, label, desc]) => (
              <label key={item} className={styles.consent}>
                <input type="checkbox" checked={consents.includes(item)} onChange={() => toggle(item)} />
                <span>
                  <b>{t(label)}</b>
                  <span className={styles.consentDesc}>{t(desc)}</span>
                </span>
              </label>
            ))}
            <div className={styles.methodBox}>
              <span className={styles.label} id="method-label">
                {t('customer.new.method')} <em>{t('customer.required')}</em>
              </span>
              <div className={styles.radios} role="radiogroup" aria-labelledby="method-label">
                {CONSENT_METHODS.map(([value, label]) => (
                  <label key={value} className={styles.radio}>
                    <input type="radio" name="consentMethod" checked={method === value} onChange={() => setMethod(value)} />
                    {t(label)}
                  </label>
                ))}
              </div>
            </div>
          </div>
          {fieldError('consents')}
          {fieldError('consentMethod')}
        </section>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.actions}>
          {!gender ? (
            <span className={styles.hint}>{t('customer.new.hintGender')}</span>
          ) : !privacy ? (
            <span className={styles.hint}>{t('customer.new.hintNoPrivacy')}</span>
          ) : !method ? (
            <span className={styles.hint}>{t('customer.new.hintMethod')}</span>
          ) : null}
          <AppLink href="/customers" className={styles.secondary}>
            {t('common.cancel')}
          </AppLink>
          <button className={styles.primary} type="submit" disabled={pending || !gender || !privacy || !method || !privacyText}>
            {pending ? t('reservation.newCustomer.registering') : t('customer.new.title')}
          </button>
        </div>
      </form>
    </>
  );
}
