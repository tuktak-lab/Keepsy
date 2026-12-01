'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import styles from './ConfirmDialog.module.css';

// 브라우저 기본 확인창(window.confirm) 대신 쓰는 Keepsy 확인 팝업 (#547).
// `await confirmDialog({...})`가 [확인]이면 true, [취소] · Esc · 바깥 클릭이면 false. ClientEffects가 Host를 한 번 그린다.

export type ConfirmOptions = {
  message: string; // 줄바꿈(\n)은 그대로 보인다
  confirmLabel: string;
  cancelLabel: string;
  title?: string;
};

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  // 이미 떠 있으면 앞의 것은 취소로 끝낸다 (한 번에 하나만)
  pending?.resolve(false);
  return new Promise((resolve) => {
    pending = { ...options, resolve };
    emit();
  });
}

function settle(ok: boolean) {
  const p = pending;
  pending = null;
  emit();
  p?.resolve(ok);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function ConfirmDialogHost() {
  const current = useSyncExternalStore(
    subscribe,
    () => pending,
    () => null,
  );
  // 처음 포커스는 [취소] 쪽에: Enter 한 번으로 삭제 · 결제 취소가 되지 않게
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!current) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') settle(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current]);

  if (!current) return null;
  return (
    <div className={styles.overlay} onClick={() => settle(false)}>
      <div
        className={styles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={current.title ? 'confirm-title' : undefined}
        aria-describedby="confirm-message"
        onClick={(e) => e.stopPropagation()}
      >
        {current.title ? <h3 id="confirm-title">{current.title}</h3> : null}
        <p id="confirm-message">{current.message}</p>
        <div className={styles.acts}>
          <button type="button" className="btn" ref={cancelRef} onClick={() => settle(false)}>
            {current.cancelLabel}
          </button>
          <button type="button" className="btn btn-p" onClick={() => settle(true)}>
            {current.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
