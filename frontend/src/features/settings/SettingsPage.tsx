import { useEffect, useState } from 'react';
import { PinGate } from '@/components/common/PinGate';
import { useStyleSheet } from '@/hooks/useStyleSheet';
import { canOpen, useSession } from '@/lib/session';
import { FeatureLockSection, OwnerPinSection } from './AccessSection';
import { ChangeLogSection } from './ChangeLogSection';
import { DayOffSection, StaffRegularOffSection } from './DayOffSection';
import { MenuSection } from './MenuSection';
import { SettingsSections } from './SettingsSections';
import { ShopSection } from './ShopSection';
import { StaffSection } from './StaffSection';
import styleText from './SettingsPage.css?inline';
import { t } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages/ko';

// 매장 설정 (FR-SET-01~07, FR-ACC-03~05 · 09). 화면 전체가 원장 PIN 기능이다 (OWNER_PIN, PinGate).
// 상단 탭을 누르면 그 탭의 구역만 보인다 (#543). 다른 탭은 내리므로 저장하지 않은 입력은 탭을 바꾸면 사라진다.
// - 매장 운영: 매장 정보 · 영업시간, 휴무일(매장 임시 휴무 · 스탭 개인 휴무)
// - 시술 메뉴 · 기본 주기: 카테고리 · 메뉴 · 기본 주기
// - 고객 관리: 예측 상태 기준, 발송 설정, 개인정보 보관 기간
// - 스탭 관리: 스탭 등록 · 수정 · PIN, 스탭 정기 휴무 요일, 원장 PIN 재설정
// - 권한 관리: 기능별 공용/PIN
// - 변경 이력: 누가 어떤 데이터를 바꿨는지 변경 전후 (#577, 읽기 전용)
// 원장 PIN 재설정(FR-ACC-09)은 원장 PIN을 잊었을 때 쓰므로 PinGate 바깥에 둔다 (매장 세션이면 되는 API, PUT /api/owner-pin).
// 그래서 잠겨 있을 때는 PIN 입력 아래에 보이고, 열려 있을 때는 「스탭 관리」 탭 안에 보인다.
// 다른 화면 · 기능 검색의 `/settings#st-…` 주소는 그 구역이 있는 탭을 열고 그 구역으로 내려간다.

type Tab = 'shop' | 'menu' | 'customer' | 'staff' | 'access' | 'changeLog';

const TABS: [Tab, MessageKey][] = [
  ['shop', 'settings.tab.shop'],
  ['menu', 'settings.tab.menu'],
  ['customer', 'settings.tab.customer'],
  ['staff', 'settings.tab.staff'],
  ['access', 'settings.tab.access'],
  ['changeLog', 'settings.tab.changeLog'],
];

/** 구역 id → 그 구역이 있는 탭 (주소의 #st-… 처리) */
const TAB_OF: Record<string, Tab> = {
  'st-shop': 'shop',
  'st-dayoff': 'shop',
  'st-menu': 'menu',
  'st-status': 'customer',
  'st-send': 'customer',
  'st-privacy': 'customer',
  'st-staff': 'staff',
  'st-regular': 'staff',
  'st-owner-pin': 'staff',
  'st-lock': 'access',
  'st-change-log': 'changeLog',
};

function tabOfHash(hash: string): Tab | null {
  return TAB_OF[hash.replace(/^#/, '')] ?? null;
}

export default function SettingsPage() {
  useStyleSheet('SettingsPage', styleText);
  // 켜 둔 매장 업종: 「매장 정보」가 알려 주면 「시술 메뉴 · 기본 주기」가 카테고리를 다시 읽는다. undefined 불러오는 중, null 모름
  const [industries, setIndustries] = useState<string[] | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>('shop');
  const session = useSession();
  const unlocked = canOpen(session, 'OWNER_PIN');

  // 주소의 #st-…: 그 탭을 열고, 그려진 뒤 그 구역으로 내려간다 (처음 들어올 때 · 같은 화면에서 주소만 바뀔 때)
  useEffect(() => {
    const open = () => {
      const target = tabOfHash(window.location.hash);
      if (!target) return;
      setTab(target);
      const id = window.location.hash.slice(1);
      // 탭 내용은 원장 PIN 인증 뒤에 그려지고 구역마다 데이터를 받으므로, 구역이 나타날 때까지 잠깐 기다린다
      let tries = 0;
      const timer = window.setInterval(() => {
        const el = document.getElementById(id);
        if (el || ++tries > 40) {
          window.clearInterval(timer);
          el?.scrollIntoView({ block: 'start' });
        }
      }, 100);
    };
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);

  const pick = (next: Tab) => {
    setTab(next);
    // 새로고침해도 같은 탭이 열리게 주소를 그 탭의 첫 구역으로 맞춘다 (페이지 이동 · 스크롤은 하지 않음)
    const first = Object.keys(TAB_OF).find((id) => TAB_OF[id] === next);
    if (first) window.history.replaceState(null, '', `#${first}`);
  };

  return (
    <>
      <PinGate id="settings" title={t('settings.title')}>
        <div className="st-wrap">
          <div>
            <h1 className="st-h1">{t('settings.title')}</h1>
            <p className="st-sub">{t('settings.sub')}</p>
          </div>
          <nav className="st-nav" aria-label={t('settings.navLabel')} data-guide="settings-nav">
            {TABS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={tab === id} onClick={() => pick(id)}>
                {t(label)}
              </button>
            ))}
          </nav>
          <div className="st-note">{t('settings.pinNote')}</div>

          <div className="st-sections">
            {tab === 'shop' ? (
              <>
                <ShopSection onIndustries={setIndustries} />
                <DayOffSection />
              </>
            ) : null}
            {tab === 'menu' ? <MenuSection industries={industries} /> : null}
            {tab === 'customer' ? <SettingsSections /> : null}
            {tab === 'staff' ? (
              <>
                <StaffSection />
                <StaffRegularOffSection />
                <OwnerPinSection />
              </>
            ) : null}
            {tab === 'access' ? <FeatureLockSection /> : null}
            {tab === 'changeLog' ? <ChangeLogSection /> : null}
          </div>
        </div>
      </PinGate>
      {/* 잠겨 있을 때만 바깥에 둔다. 열려 있으면 「스탭 관리」 탭 안에서 다른 구역과 같은 간격으로 보인다 */}
      {!unlocked ? (
        <div className="st-wrap" style={{ paddingTop: 0 }}>
          <OwnerPinSection />
        </div>
      ) : null}
    </>
  );
}
