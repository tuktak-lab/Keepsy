'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { isSearchShortcut, KEYWORDS_URL, matchFeature, type FeatureEntry } from '@/lib/featureSearch';
import { LocaleSelect } from '@/components/common/LocaleSelect';
import { t } from '@/lib/i18n';
import { extendPin, lockPin, logout, refreshSession, useSession, useSessionFailed, useWorkerRequired } from '@/lib/session';
import { formatRemaining, remainingSeconds } from '@/lib/pinTimer';
import { UsageGuideButton } from './UsageGuideButton';
import { confirmLeave } from '@/hooks/useUnsavedChanges';

// 모든 화면 공통 상단 (docs ARCHITECTURE 4장 「모든 화면에 공통」)
// - 기능 검색 (FR-SCH-01 · 02): 키워드 사전 public/search-keywords.json, `/` · Ctrl+K로 포커스
// - 현재 근무자 크게 표시 · [근무자 전환] · [로그아웃] (FR-ACC-10)
// - PIN 인증 중이면 인증 스탭 이름 · 남은 시간 · [연장] · [잠금] (FR-ACC-08, F82 · #545)

const divider = { width: '1px', height: '16px', background: 'rgba(122,68,80,0.22)', flex: 'none' } as const;
const pillBtn = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  height: '26px',
  padding: '0 12px var(--ink-lift)', // 글씨를 눈으로 보이는 가운데에 (base.css --ink-lift, #600)
  borderRadius: '999px',
  font: "500 12.5px 'Noto Sans KR', sans-serif",
  cursor: 'pointer',
} as const;

/** [잠금]. 마우스를 올리거나 포커스하면 아래에 안내 말풍선 (상단바라 위에는 자리가 없다) */
function LockButton() {
  const [tip, setTip] = useState(false);
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }} onMouseEnter={() => setTip(true)} onMouseLeave={() => setTip(false)}>
      <button
        type="button"
        onClick={() => void lockPin()}
        onFocus={() => setTip(true)}
        onBlur={() => setTip(false)}
        aria-label={t('shell.topbar.lock')}
        aria-describedby="kp-lock-tip"
        style={{ ...pillBtn, width: '30px', padding: 0, justifyContent: 'center', border: 0, background: 'linear-gradient(180deg, #8c5262 0%, #74404c 100%)', color: '#fff', boxShadow: '0 4px 10px -4px rgba(122,68,80,0.5)' }}
      >
        {/* 자물쇠 (Lucide lock, ISC) */}
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="16" height="11" x="4" y="11" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      </button>
      <span
        id="kp-lock-tip"
        role="tooltip"
        style={{
          position: 'absolute',
          top: 'calc(100% + 10px)',
          right: 0,
          zIndex: 50,
          padding: '7px 12px',
          borderRadius: '10px',
          background: 'rgba(255,255,255,0.92)',
          boxShadow: '0 0 0 1px rgba(150,100,108,0.12), 0 8px 20px -6px rgba(150,90,100,0.3)',
          font: "400 12px 'Noto Sans KR', sans-serif",
          color: '#6B605B',
          whiteSpace: 'nowrap',
          pointerEvents: 'none',
          opacity: tip ? 1 : 0,
          transform: tip ? 'translateY(0)' : 'translateY(-2px)',
          transition: 'opacity .15s, transform .15s',
        }}
      >
        {t('shell.topbar.lockHint')}
        {/* 말풍선 꼬리 */}
        <span aria-hidden="true" style={{ position: 'absolute', top: '-5px', right: '22px', width: '10px', height: '10px', background: 'rgba(255,255,255,0.92)', transform: 'rotate(45deg)', boxShadow: '-1px -1px 0 0 rgba(150,100,108,0.12)' }} />
      </span>
    </span>
  );
}

/** PIN 인증 남은 시간 (1초마다). 만료되면 lib/session의 타이머가 세션을 다시 읽어 표시를 내린다 */
function PinCountdown(props: { expiresAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = remainingSeconds(props.expiresAt, now);
  const time = formatRemaining(left);
  return (
    <span
      className="num"
      role="timer"
      aria-label={t('shell.topbar.pinRemaining', { time })}
      title={t('shell.topbar.pinRemaining', { time })}
      // 1분 남으면 붉게
      style={{ minWidth: '34px', textAlign: 'right', color: left <= 60 ? '#B0475A' : '#6B605B', fontWeight: left <= 60 ? 600 : 500 }}
    >
      {time}
    </span>
  );
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export function Topbar() {
  const pathname = usePathname();
  const router = useRouter();
  const session = useSession();
  // 세션을 한 번도 못 읽었으면 「확인 중」에 멈추지 않고 실패 표시 · 다시 시도 · 로그아웃을 보여 준다 (#489)
  const sessionFailed = useSessionFailed() && !session;
  useWorkerRequired(session);
  const [q, setQ] = useState('');
  const [miss, setMiss] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [seenPath, setSeenPath] = useState(pathname);

  // 상단바는 화면을 옮겨도 유지되므로, 경로가 바뀌면 검색어 · 검색 실패 표시 · 열린 메뉴를 처음으로 돌린다
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setQ('');
    setMiss(false);
    setMenuOpen(false);
  }
  const [keywords, setKeywords] = useState<FeatureEntry[]>([]);
  const searchInput = useRef<HTMLInputElement>(null);

  // 스크롤되면 헤더에 배경·경계선을 깔아 아래 콘텐츠와 구분
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  useEffect(() => {
    fetch(KEYWORDS_URL)
      .then((res) => (res.ok ? res.json() : []))
      .then((list: FeatureEntry[]) => setKeywords(list))
      .catch(() => setKeywords([]));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isSearchShortcut(e, isTyping(e.target))) return;
      e.preventDefault();
      searchInput.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function onSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    const path = matchFeature(keywords, q);
    if (path) {
      setMiss(false);
      setQ('');
      void confirmLeave().then((ok) => ok && router.push(path)); // 저장하지 않은 변경이 있으면 확인 (#637)
    } else {
      setMiss(true);
    }
  }

  const menuItem: React.CSSProperties = {
    display: 'block',
    width: '100%',
    padding: 'calc(10px - var(--ink-lift) / 2) 16px calc(10px + var(--ink-lift) / 2)',
    border: 0,
    background: 'transparent',
    textAlign: 'left',
    font: "400 13px 'Noto Sans KR', sans-serif",
    color: '#3E3532',
    cursor: 'pointer',
  };

  return (
    // 간격 · 여백 · 높이 · 검색 폭은 좁은 화면에서 바뀌므로 base.css .kp-top에 둔다 (NFR-11, #493)
    <header
      className={'kp-top' + (scrolled ? ' scrolled' : '')}
      style={{
        fontFamily: "'Noto Sans KR', system-ui, sans-serif",
        fontSize: '14px',
        color: '#3E3532',
      }}
    >
      <form
        onSubmit={onSearch}
        role="search"
        className="kp-top-search"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          height: '42px',
          padding: '0 16px',
          boxSizing: 'border-box',
          borderRadius: '999px',
          background: 'rgba(255,255,255,0.6)',
          border: `1px solid ${miss ? '#C98B8B' : 'rgba(255,255,255,0.9)'}`,
          boxShadow: 'inset 0 1px 0 #fff, 0 0 0 1px rgba(150,100,108,0.12), 0 6px 18px -8px rgba(150,90,100,0.25)',
          WebkitBackdropFilter: 'blur(14px) saturate(1.15)',
          backdropFilter: 'blur(14px) saturate(1.15)',
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6B605B" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7"></circle>
          <path d="M20 20l-4-4"></path>
        </svg>
        <input
          ref={searchInput}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setMiss(false);
          }}
          placeholder={miss ? t('shell.topbar.searchMiss') : t('shell.topbar.searchPlaceholder')}
          aria-keyshortcuts="/ Control+K"
          aria-label={t('shell.topbar.searchLabel')}
          style={{ flex: 1, minWidth: 0, border: 0, outline: 0, background: 'transparent', font: "400 13px 'Noto Sans KR', sans-serif", color: '#3E3532' }}
        />
      </form>
      <UsageGuideButton />
      {/* 화면 언어 (FR-I18N-02). 브라우저별 저장, 바꾸면 새로고침 */}
      <LocaleSelect />
      {session?.pinStaff && (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '10px',
            height: '32px',
            padding: '0 4px 0 12px',
            borderRadius: '999px',
            background: 'rgba(255,255,255,0.55)',
            border: '1px solid rgba(255,255,255,0.9)',
            boxShadow: '0 0 0 1px rgba(150,100,108,0.12)',
            font: "500 12.5px 'Noto Sans KR', sans-serif",
            color: '#7A4450',
            whiteSpace: 'nowrap',
          }}
        >
          {/* 사람 + 열린 자물쇠 아이콘. PIN 입력 창의 user-lock에서 고리만 연 모양 (Lucide user-lock · lock-open, ISC) */}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#7A4450" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="10" cy="7" r="4" />
            <path d="M10.3 15H7a4 4 0 0 0-4 4v2" />
            <path d="M15 16V13a2 2 0 0 1 3.9-.6" />
            <rect width="8" height="5" x="13" y="16" rx=".9" />
          </svg>
          <span className="kp-top-name" title={session.pinStaff.name}>
            {t('shell.topbar.pinActive', { name: session.pinStaff.name })}
          </span>
          {session.pinExpiresAt ? <PinCountdown expiresAt={session.pinExpiresAt} /> : null}
          <span style={divider} aria-hidden="true" />
          <button
            type="button"
            onClick={() => void extendPin()}
            title={t('shell.topbar.extendHint')}
            style={{ ...pillBtn, border: '1px solid #E3C9CE', background: 'rgba(255,255,255,0.7)', color: '#7A4450' }}
          >
            {/* 시계 (Lucide clock, ISC) */}
            {/* 글씨만 올리고 아이콘은 제자리에: 아래 여백(--ink-lift)으로 같이 올라간 만큼 다시 내린다 (#600) */}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginTop: 'var(--ink-lift)' }}>
              <circle cx="12" cy="12" r="10" />
              <path d="M12 6v6l4 2" />
            </svg>
            {t('shell.topbar.extend')}
          </button>
          <LockButton />
        </span>
      )}
      <span style={{ position: 'relative' }}>
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '10px',
            border: 0,
            background: 'transparent',
            font: "400 13px 'Noto Sans KR', sans-serif",
            color: '#4A3F3B',
            cursor: 'pointer',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#221D1B', fontWeight: 600, fontSize: '16px', whiteSpace: 'nowrap' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#7A4450' }} />
            <span className="kp-top-name" title={session?.currentStaff?.name}>
              {session?.currentStaff
                ? t('shell.topbar.worker', { name: session.currentStaff.name })
                : t(sessionFailed ? 'shell.topbar.workerFailed' : 'shell.topbar.workerChecking')}
            </span>
          </span>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 9l6 6 6-6"></path>
          </svg>
        </button>
        {menuOpen && (
          <span
            role="menu"
            style={{
              position: 'absolute',
              top: 'calc(100% + 8px)',
              right: 0,
              zIndex: 50,
              minWidth: '160px',
              padding: '6px 0',
              borderRadius: '14px',
              background: '#FFFFFF',
              border: '1px solid #F1E4E0',
              boxShadow: '0 6px 22px rgba(160,90,90,.12)',
            }}
          >
            <button type="button" role="menuitem" style={menuItem} onClick={() => void confirmLeave().then((ok) => ok && router.push('/shift'))}>
              {t('shell.topbar.switchWorker')}
            </button>
          </span>
        )}
      </span>
      {sessionFailed && (
        <button
          type="button"
          onClick={() => void refreshSession()}
          style={{
            height: '24px',
            padding: '0 10px var(--ink-lift)',
            border: 0,
            borderRadius: '999px',
            background: '#7A4450',
            color: '#fff',
            font: "500 12px 'Noto Sans KR', sans-serif",
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {t('common.retry')}
        </button>
      )}
      {(session || sessionFailed) && (
        <>
          <span style={{ width: '1px', height: '14px', background: '#D9CBC4' }} />
          {/* 로그아웃은 근무자 메뉴 대신 상단바에 바로 둔다. 근무자 전환은 근무자 이름을 누른 메뉴에서 */}
          <button
            type="button"
            onClick={() =>
              void confirmLeave().then((ok) => {
                if (ok) void logout();
              })
            }
            style={{
              border: 0,
              background: 'transparent',
              padding: 0,
              font: "500 13px 'Noto Sans KR', sans-serif",
              color: '#7A4450',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {t('shell.topbar.logout')}
          </button>
        </>
      )}
      <span className="kp-top-avatar" style={{ width: '1px', height: '26px', background: '#D9CBC4' }} />
      <span
        aria-hidden="true"
        className="kp-top-avatar"
        style={{
          width: '48px',
          height: '48px',
          borderRadius: '50%',
          background: '#D8CCC6',
          overflow: 'hidden',
        }}
      >
        <svg width="36" height="36" viewBox="0 0 24 24" fill="#F3ECE8">
          <circle cx="12" cy="9" r="4.2"></circle>
          <path d="M3.5 24c0-5 3.8-8 8.5-8s8.5 3 8.5 8z"></path>
        </svg>
      </span>
    </header>
  );
}
