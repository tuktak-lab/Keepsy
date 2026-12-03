import { useEffect, useRef, useState } from 'react';

// 영업시간 시각 고르기 (#633). 기본 <select>는 목록 높이를 정할 수 없어 30분 단위 48개가 화면을 길게 덮으므로,
// 높이를 고정한 목록 안에서 스크롤한다. 열면 지금 고른 시각이 목록 가운데에 오고, 밖을 누르거나 Esc면 닫힌다.
// 키보드: 버튼에서 ↓ · Enter · Space로 열고, 목록에서 ↑ ↓ 로 옮기고 Enter로 고른다.
export function TimeSelect(props: { value: string; options: string[]; onChange: (v: string) => void; disabled?: boolean; ariaLabel: string }) {
  const { value, options, onChange } = props;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // 열 때 고른 시각을 가운데로
  useEffect(() => {
    if (!open) return;
    const el = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && list.current) list.current.scrollTop = el.offsetTop - list.current.clientHeight / 2 + el.offsetHeight / 2;
  }, [open]);

  // 밖을 누르면 닫는다
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  // 키보드로 옮긴 항목이 보이게
  useEffect(() => {
    if (open && active >= 0) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const openList = () => {
    setActive(Math.max(0, options.indexOf(value)));
    setOpen(true);
  };
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    button.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        openList();
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.min(options.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (active >= 0) pick(options[active]);
    }
  };

  return (
    <span className="st-tsel" ref={box} onKeyDown={onKey}>
      <button
        ref={button}
        type="button"
        className="st-time st-tsel-btn num"
        disabled={props.disabled}
        aria-label={props.ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openList())}
      >
        <span>{props.disabled ? '' : value}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <ul ref={list} className="st-tsel-list num" role="listbox" aria-label={props.ariaLabel}>
          {options.map((o, i) => (
            <li
              key={o}
              role="option"
              aria-selected={o === value}
              className={i === active ? 'on' : undefined}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(o)}
            >
              {o}
            </li>
          ))}
        </ul>
      ) : null}
    </span>
  );
}
