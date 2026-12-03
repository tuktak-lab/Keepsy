'use client';

import { useEffect, useRef } from 'react';
import { choiceDialog } from '@/components/common/ConfirmDialog';
import { t } from '@/lib/i18n';
import { currentUnsaved, decideLeave, registerUnsaved } from '@/lib/unsaved';

/**
 * 별도 [저장]이 있는 편집 화면: 실제 변경이 있는 동안만 등록해 이동 · 새로고침 때 확인을 받는다 (#637).
 * `save`는 저장에 성공하면 true, 실패하면 false(입력값과 화면은 그대로 둔다)를 돌려준다.
 */
export function useUnsavedChanges(dirty: boolean, save: () => Promise<boolean>) {
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    if (!dirty) return;
    return registerUnsaved({ save: () => saveRef.current() });
  }, [dirty]);
}

/** 화면 안 이동(링크 · 메뉴 · 탭 · 창 닫기) 전에 부른다. 이동해도 되면 true */
export function confirmLeave(): Promise<boolean> {
  return decideLeave(currentUnsaved(), async () => {
    const c = await choiceDialog({
      message: t('common.unsaved.message'),
      confirmLabel: t('common.unsaved.save'),
      extraLabel: t('common.unsaved.discard'),
      cancelLabel: t('common.unsaved.keep'),
    });
    return c === 'confirm' ? 'save' : c === 'extra' ? 'discard' : 'keep';
  });
}
