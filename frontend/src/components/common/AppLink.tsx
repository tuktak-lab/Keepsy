'use client';

import type { AnchorHTMLAttributes } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { confirmLeave } from '@/hooks/useUnsavedChanges';
import { hasUnsaved } from '@/lib/unsaved';

// 디자인 소스의 <a href="X.dc.html"> 를 앱 안 이동으로 바꾼 링크.
// '/' 로 시작하는 주소는 새로고침 없이 이동하고, 그 밖의 주소(#해시·tel: 등)는 일반 <a> 로 둡니다.
// 저장하지 않은 변경이 있으면 이동 전에 확인한다 (#637). 새 탭으로 여는 클릭(Ctrl · Cmd · Shift · 가운데 버튼)은 그대로 둔다
export function AppLink({ href = '', onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  const router = useRouter();
  if (!href.startsWith('/')) return <a href={href} onClick={onClick} {...rest} />;
  return (
    <Link
      href={href}
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || !hasUnsaved() || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        void confirmLeave().then((ok) => ok && router.push(href));
      }}
    />
  );
}
