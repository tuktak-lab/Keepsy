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
  extraLabel?: string; // 있으면 [취소]와 [확인] 사이의 세 번째 버튼 (choiceDialog)
};

// 선택지가 셋이면 `choiceDialog`: [확인] 'confirm' · [세 번째] 'extra' · [취소] · Esc · 바깥 클릭 'cancel' (#637)
export type Choice = 'confirm' | 'extra' | 'cancel';
type Pending = ConfirmOptions & { resolve: (choice: Choice) => void };

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function choiceDialog(options: ConfirmOptions): Promise<Choice> {
  // 이미 떠 있으면 앞의 것은 취소로 끝낸다 (한 번에 하나만)
  pending?.resolve('cancel');
  return new Promise((resolve) => {
    pending = { ...options, resolve };
    emit();
  });
}

export const confirmDialog = (options: ConfirmOptions): Promise<boolean> =>
  choiceDialog({ ...options, extraLabel: undefined }).then((c) => c === 'confirm');

function settle(choice: Choice) {
  const p = pending;
  pending = null;
  emit();
  p?.resolve(choice);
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
      if (e.key === 'Escape') settle('cancel');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current]);

  if (!current) return null;
  return (
    <div className={styles.overlay} onClick={() => settle('cancel')}>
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
          <button type="button" className="btn" ref={cancelRef} onClick={() => settle('cancel')}>
            {current.cancelLabel}
          </button>
          {current.extraLabel ? (
            <button type="button" className="btn" onClick={() => settle('extra')}>
              {current.extraLabel}
            </button>
          ) : null}
          <button type="button" className="btn btn-p" onClick={() => settle('confirm')}>
            {current.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
