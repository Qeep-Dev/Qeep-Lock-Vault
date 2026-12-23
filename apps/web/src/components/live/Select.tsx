'use client';

import { useEffect, useRef, useState } from 'react';

export interface Option<T> {
  value: T;
  label: string;
  /** Second line under the label, for example the balance. */
  note?: string;
  icon?: React.ReactNode;
}

const MENU_MAX = 300;

/**
 * Dropdown in the app's own style (ARIA "select-only combobox"): focus stays on the button, and the arrow keys, Home,
 * End, and typing move through the list; Enter, Space, or Tab picks, Escape closes. Label it with `htmlFor={id}`.
 * The list opens upward when there is no room below.
 */
export function Select<T extends string | number | bigint>({ id, value, options, onChange, disabled }: { id: string; value: T; options: readonly Option<T>[]; onChange: (v: T) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  const current = options[at];

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  function show() {
    const r = button.current!.getBoundingClientRect();
    // Phones have the tab bar at the bottom.
    const below = window.innerHeight - r.bottom - (window.innerWidth <= 860 ? 84 : 16);
    const need = Math.min(MENU_MAX, options.length * (options.some((o) => o.note) ? 60 : 48) + 14);
    setUp(below < need && r.top > below);
    setActive(at);
    setOpen(true);
  }
  function pick(i: number) {
    setOpen(false);
    if (options[i] && options[i].value !== value) onChange(options[i].value);
  }
  function find(key: string) {
    const now = Date.now();
    const text = (now - typed.current.at < 700 ? typed.current.text : '') + key.toLowerCase();
    typed.current = { text, at: now };
    const from = open ? active : at;
    // One letter steps to the next match; more letters narrow from the current one.
    const order = options.map((_, i) => (from + i + (text.length === 1 ? 1 : 0)) % options.length);
    const hit = order.find((i) => options[i].label.toLowerCase().startsWith(text));
    if (!open) show();
    if (hit !== undefined) setActive(hit);
  }
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.ctrlKey || e.metaKey) return;
    const typing = Date.now() - typed.current.at < 700 && typed.current.text !== '';
    if (e.key === 'Tab') {
      if (open) pick(active);
      return;
    }
    if (e.key === 'Escape') {
      if (!open) return;
      e.stopPropagation();
      setOpen(false);
    } else if (e.key.length === 1 && (e.key !== ' ' || typing)) find(e.key);
    else if (!open) {
      if (!['ArrowDown', 'ArrowUp', 'Enter', ' ', 'Home', 'End'].includes(e.key)) return;
      show();
      if (e.key === 'Home') setActive(0);
      if (e.key === 'End') setActive(options.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ' || (e.key === 'ArrowUp' && e.altKey)) pick(active);
    else if (e.key === 'ArrowDown') setActive(Math.min(options.length - 1, active + 1));
    else if (e.key === 'ArrowUp') setActive(Math.max(0, active - 1));
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(options.length - 1);
    else return;
    e.preventDefault();
  }

  return (
    <div className={'sel' + (open ? ' is-open' : '') + (up ? ' sel--up' : '')}>
      <button
        ref={button}
        className="input sel__btn"
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
      >
        {current?.icon}
        <span className="sel__t">
          <b>{current?.label}</b>
          {current?.note && <small>{current.note}</small>}
        </span>
        <svg className="ic sel__chev" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9.5 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul ref={list} className="sel__list" id={`${id}-list`} role="listbox" aria-labelledby={id} style={{ maxHeight: MENU_MAX }} onPointerDown={(e) => e.preventDefault()}>
          {options.map((o, i) => (
            <li key={String(o.value)} id={`${id}-${i}`} role="option" aria-selected={i === at} className={i === active ? 'is-active' : undefined} onPointerMove={() => i !== active && setActive(i)} onClick={() => pick(i)}>
              {o.icon}
              <span className="sel__t">
                <b>{o.label}</b>
                {o.note && <small>{o.note}</small>}
              </span>
              {i === at && (
                <svg className="ic sel__check" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m5 12.5 4.5 4.5L19 7.5" />
                </svg>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
