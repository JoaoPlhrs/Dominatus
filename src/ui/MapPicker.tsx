// Escolha de mapa: um botão com o mapa atual e uma setinha; ao abrir, a
// lista completa aparece agrupada (mundo real e mapas fictícios).
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { MapIndexEntry } from '../game/map/types';
import { Glyph } from './Glyph';

interface Props {
  maps: MapIndexEntry[];
  value: string;
  onChange: (m: MapIndexEntry) => void;
  disabled?: boolean;
}

const GROUPS: Array<{ kind: 'real' | 'fictional'; label: string }> = [
  { kind: 'real', label: 'Mundo real' },
  { kind: 'fictional', label: 'Terras fictícias' },
];

export function MapPicker({ maps, value, onChange, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const ordered = GROUPS.flatMap((g) => maps.filter((m) => (m.kind ?? 'real') === g.kind));
  const chosen = maps.find((m) => m.id === value);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    list.current?.focus();
    list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const openList = () => {
    if (disabled) return;
    setActive(Math.max(0, ordered.findIndex((m) => m.id === value)));
    setOpen(true);
  };
  const pick = (m: MapIndexEntry) => { onChange(m); setOpen(false); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(ordered.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(ordered.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (ordered[active]) pick(ordered[active]); }
    else if (e.key === 'Escape' || e.key === 'Tab') { setOpen(false); }
  };

  return (
    <div className={`seletor-mapa ${open ? 'aberto' : ''}`} ref={box}>
      <button
        type="button"
        className="seletor-atual"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-lista`}
        disabled={disabled || !maps.length}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); openList(); } }}
      >
        <span className="seletor-nome">
          <strong>{chosen?.name ?? 'Carregando mapas…'}</strong>
          {chosen ? <span className="sub">{chosen.territories.toLocaleString('pt-BR')} territórios{chosen.kind === 'fictional' ? ', fictício' : ''}</span> : null}
        </span>
        <span className="seletor-seta" aria-hidden><Glyph id="abaixo" size={14} /></span>
      </button>
      {open ? (
        <ul
          className="seletor-lista"
          id={`${id}-lista`}
          role="listbox"
          tabIndex={-1}
          aria-label="Mapas"
          aria-activedescendant={`${id}-op-${active}`}
          ref={list}
          onKeyDown={onKey}
        >
          {GROUPS.map((g) => {
            const items = ordered.filter((m) => (m.kind ?? 'real') === g.kind);
            if (!items.length) return null;
            return (
              <li key={g.kind} role="presentation">
                <span className="seletor-grupo" role="presentation">{g.label}</span>
                <ul role="group" aria-label={g.label}>
                  {items.map((m) => {
                    const i = ordered.indexOf(m);
                    return (
                      <li
                        key={m.id}
                        id={`${id}-op-${i}`}
                        data-i={i}
                        role="option"
                        aria-selected={m.id === value}
                        className={`seletor-op ${i === active ? 'ativo' : ''} ${m.id === value ? 'on' : ''}`}
                        onPointerEnter={() => setActive(i)}
                        onClick={() => pick(m)}
                      >
                        <span className="seletor-linha">
                          <strong>{m.name}</strong>
                          {m.big ? <span className="selo">enorme</span> : null}
                          <span className="sub conta">{m.territories.toLocaleString('pt-BR')}</span>
                        </span>
                        <span className="sub">{m.blurb}</span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
