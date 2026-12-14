import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@/styles/base.css';
import { ClientEffects } from '@/components/common/ClientEffects';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { LocaleRoot } from '@/components/common/LocaleRoot';
import { LOCALE_PENDING_ATTR, LOCALE_STORAGE_KEY, LOCALES } from '@/lib/i18n';

export const metadata: Metadata = {
  title: 'Keepsy',
};

// 저장된 화면 언어가 한국어가 아니면, LocaleRoot가 적용할 때까지 본문을 숨겨 한국어 HTML이 잠깐 보이지 않게 한다 (F74)
const localePendingScript = `try{var l=localStorage.getItem(${JSON.stringify(LOCALE_STORAGE_KEY)});if(l!=='ko'&&${JSON.stringify(LOCALES)}.indexOf(l)>=0)document.documentElement.setAttribute(${JSON.stringify(LOCALE_PENDING_ATTR)},'')}catch(e){}`;

const FONT_CSS = [
  'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;600;700&display=swap',
  'https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@400;500;600&family=Playfair+Display:wght@400;500;600&display=swap',
];
// 글꼴 CSS를 다 받으면 적용한다. 스크립트보다 먼저 받았으면 바로 적용
const fontCssScript = `document.querySelectorAll('link[data-font-css]').forEach(function(l){function on(){l.media='all'}if(l.sheet)on();else l.addEventListener('load',on)})`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // 위 스크립트와 LocaleRoot가 <html>의 속성을 hydration 전후에 바꾼다
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: localePendingScript }} />
        <style>{`html[${LOCALE_PENDING_ATTR}] body{visibility:hidden}`}</style>
        {/* 데모(index.html)에서 옮긴 글꼴. media="print"로 받아 그리기를 막지 않고, 받은 뒤 all로 바꿔 적용한다
            (Lighthouse에서 이 CSS 2개가 첫 그림을 3초 넘게 막았다). 그동안은 기본 글꼴로 보인다(display=swap과 같은 동작) */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {FONT_CSS.map((href) => (
          <link key={href} rel="stylesheet" href={href} media="print" data-font-css="" suppressHydrationWarning />
        ))}
        <script dangerouslySetInnerHTML={{ __html: fontCssScript }} />
        <noscript>
          {FONT_CSS.map((href) => (
            <link key={href} rel="stylesheet" href={href} />
          ))}
        </noscript>
      </head>
      <body>
        {/* 맨 위로 버튼 · 토스트 · PIN 창도 저장된 언어로 다시 그려지도록 LocaleRoot 안에 둔다 */}
        <LocaleRoot>
          {/* children보다 앞에 둔다: 화면의 조회가 시작되기 전에 세기 시작한다 */}
          <LoadingScreen />
          {children}
          <ClientEffects />
        </LocaleRoot>
      </body>
    </html>
  );
}
