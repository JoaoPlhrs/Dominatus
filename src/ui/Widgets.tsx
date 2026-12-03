// Crônica, minimapa, busca, avisos e cartão de passagem do cursor.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../app/store';
import { countOwned } from '../game/engine/core';
import { canSee } from '../game/systems/visibility';
import { useGame, useHud, useTick } from './ctx';
import { clock, n0, pop } from './format';
import { Glyph, Swatch } from './Glyph';

// ------------------------------------------------------------ crônica

type Filter = 'tudo' | 'seus' | 'disputas' | 'diplomacia' | 'bots';

export function Chronicle() {
  useTick();
  const { game, ui, view } = useGame();
  const { hud, show } = useHud();
  const open = useStore(ui, (u) => u.panel === 'chronicle');
  const [filter, setFilter] = useState<Filter>('seus');
  const s = game.state;
  const me = s.human;
  const ev = s.events;
  const latest = ev.slice(-3).reverse();
  const go = (t: number) => {
    if (t >= 0) { view.current?.focus(t); ui.set({ selected: t }); }
  };
  if (!open) {
    if (!hud.chronicle) {
      return (
        <button className="btn mini aba-oculta" onClick={() => show('chronicle', true)} title="Mostrar as últimas notícias">
          <Glyph id="cronica" size={12} /> Crônica
        </button>
      );
    }
    return (
      <div className="cronica-mini placa">
        <div className="cronica-botoes">
          <button className="btn mini" onClick={() => ui.set({ panel: 'chronicle' })} title="Abrir crônica (C)"><Glyph id="cronica" size={12} /> Crônica</button>
          <button className="btn mini icon recolher" onClick={() => show('chronicle', false)} aria-label="Esconder as notícias" title="Esconder as notícias"><Glyph id="abaixo" size={10} /></button>
        </div>
        <ul>
          {latest.map((e) => (
            <li key={e.id} className={e.important ? 'imp' : ''}>
              <span className="hora">{clock(e.tS)}</span>
              <button className="link" onClick={() => go(e.territory)} disabled={e.territory < 0}>{e.text}</button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const list = filter === 'bots'
    ? s.botLog.slice().reverse().map((b, i) => ({ id: `b${i}`, tS: b.tS, text: `${s.players[b.player].name} ${b.text}.`, territory: -1, important: false }))
    : ev
      .filter((e) => filter === 'tudo' || (filter === 'seus' && e.players.includes(me)) || (filter === 'disputas' && e.kind.startsWith('dispute')) || (filter === 'diplomacia' && ['diplomacy', 'alliance', 'treaty'].includes(e.kind)))
      .slice()
      .reverse()
      .map((e) => ({ id: String(e.id), tS: e.tS, text: e.text, territory: e.territory, important: e.important }));
  const labels: Record<Filter, string> = { tudo: 'Tudo', seus: 'Com você', disputas: 'Disputas', diplomacia: 'Diplomacia', bots: 'Decisões dos bots' };
  return (
    <div className="janela placa cronica" role="dialog" aria-label="Crônica">
      <div className="titulo-linha">
        <h2>Crônica</h2>
        <button className="btn icon fechar" onClick={() => ui.set({ panel: 'none' })} aria-label="Fechar (Esc)"><Glyph id="fechar" size={12} /></button>
      </div>
      <div className="abas" role="tablist">
        {(Object.keys(labels) as Filter[]).map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{labels[f]}</button>
        ))}
      </div>
      <ul className="lista-cronica">
        {list.slice(0, 250).map((e) => (
          <li key={e.id} className={e.important ? 'imp' : ''}>
            <span className="hora">{clock(e.tS)}</span>
            {e.territory >= 0 ? <button className="link" onClick={() => go(e.territory)}>{e.text}</button> : <span>{e.text}</span>}
          </li>
        ))}
        {!list.length ? <li className="sub">Nada registrado ainda.</li> : null}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------ minimapa

export function Minimap() {
  const { game, view } = useGame();
  const { hud, show } = useHud();
  const ref = useRef<HTMLCanvasElement>(null);
  const aspect = game.map.height / game.map.width;
  // ocupa a largura da coluna, sem passar de 190 px de altura
  const W = Math.round(Math.min(286, 190 / aspect));
  const H = Math.round(W * aspect);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      if (now - last > 250 && ref.current) {
        last = now;
        view.current?.renderMinimap(ref.current);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [view]);
  const click = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = ref.current;
    const v = view.current;
    if (!c || !v) return;
    const r = c.getBoundingClientRect();
    const [mx, my] = v.minimapToMap(c, ((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height);
    v.centerOn(mx, my);
  };
  const me = game.state.human;
  return (
    <div className={`minimapa placa ${hud.minimap ? '' : 'recolhido'}`}>
      {hud.minimap ? (
        <>
          <Search />
          <canvas ref={ref} width={W * 2} height={H * 2} style={{ width: W, height: H }} onPointerDown={click} aria-label="Minimapa: clique para mover a vista" role="img" />
        </>
      ) : null}
      <div className="linha">
        <button className="btn mini icon" onClick={() => show('minimap', !hud.minimap)} aria-label={hud.minimap ? 'Esconder o minimapa' : 'Mostrar o minimapa'} title={hud.minimap ? 'Esconder o minimapa e a busca' : 'Mostrar o minimapa e a busca'}>
          <Glyph id={hud.minimap ? 'abaixo' : 'mundo'} size={11} />
        </button>
        <button className="btn mini" onClick={() => { const pl = game.state.players[me]; if (pl && pl.capital >= 0) view.current?.focus(pl.capital); }} disabled={me < 0 || game.state.players[me]?.capital < 0} title="Voltar à capital (H)">
          <Glyph id="casa" size={12} /> Capital
        </button>
        <button className="btn mini" onClick={() => view.current?.fitAll()} title="Mapa inteiro (0)">Mapa inteiro</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ busca

const norm = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function Search() {
  const { game, view, ui } = useGame();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const index = useMemo(() => game.map.playable.map((t) => ({ t, key: norm(`${game.map.territories[t].name} ${game.map.territories[t].country}`) })), [game]);
  const res = q.trim().length >= 2 ? index.filter((x) => x.key.includes(norm(q.trim()))).slice(0, 8) : [];
  const pick = (t: number) => {
    view.current?.focus(t);
    ui.set({ selected: t });
    setQ('');
    setOpen(false);
  };
  return (
    <div className="busca" role="search">
      <Glyph id="busca" size={14} />
      <input
        id="busca"
        value={q}
        placeholder="Buscar território"
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && res[0]) pick(res[0].t);
          if (e.key === 'Escape') { setQ(''); (e.target as HTMLInputElement).blur(); }
        }}
        aria-label="Buscar território (tecla /)"
        aria-autocomplete="list"
      />
      {open && res.length ? (
        <ul className="placa resultados" role="listbox">
          {res.map(({ t }) => {
            const info = game.map.territories[t];
            const o = game.state.terr[t].owner;
            return (
              <li key={t}>
                <button onClick={() => pick(t)} role="option" aria-selected={false}>
                  {o >= 0 ? <Swatch style={game.state.players[o].style} size={12} /> : <span className="vazio" />}
                  <span>{info.name}</span>
                  {info.country !== info.name ? <span className="sub">{info.country}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------ avisos

export function Toasts() {
  const { ui, view } = useGame();
  const toasts = useStore(ui, (u) => u.toasts);
  useEffect(() => {
    if (!toasts.length) return;
    const next = Math.min(...toasts.map((t) => t.until)) - Date.now();
    const id = window.setTimeout(() => ui.set((u) => ({ toasts: u.toasts.filter((t) => t.until > Date.now()) })), Math.max(50, next));
    return () => window.clearTimeout(id);
  }, [toasts, ui]);
  return (
    <div className="avisos" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`aviso-item placa ${t.tone}`}>
          <p>{t.text}</p>
          <div className="linha">
            {t.territory !== undefined && t.territory >= 0 ? (
              <button className="btn mini" onClick={() => { view.current?.focus(t.territory!); ui.set({ selected: t.territory! }); }}>Ver</button>
            ) : null}
            <button className="btn mini icon fechar-aviso" aria-label="Dispensar aviso" title="Dispensar" onClick={() => ui.set((u) => ({ toasts: u.toasts.filter((x) => x.id !== t.id) }))}><Glyph id="fechar" size={10} /></button>
          </div>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------ botões do mapa (celular)

/** No celular, o minimapa e a crônica dão lugar a botões redondos no canto. */
export function MapControls() {
  useTick();
  const { game, view, ui } = useGame();
  const { hud, show, clean, toggleAll } = useHud();
  const me = game.state.human;
  const cap = me >= 0 ? game.state.players[me]?.capital ?? -1 : -1;
  if (game.state.phase === 'spawn') return null;
  return (
    <nav className="controles-mapa" aria-label="Controles do mapa">
      <button className={`btn icon ${clean ? 'on' : ''}`} onClick={toggleAll} aria-pressed={clean} aria-label={clean ? 'Mostrar os painéis' : 'Esconder os painéis'} title={clean ? 'Mostrar os painéis' : 'Esconder os painéis'}><Glyph id="olho" size={16} /></button>
      <button className={`btn icon ${hud.overview ? 'on' : ''}`} onClick={() => { ui.set({ selected: -1 }); show('overview', true); }} disabled={me < 0} aria-label="Sua casa: mobilização e resposta automática" title="Sua casa"><Glyph id="coroa" size={16} /></button>
      <button className="btn icon" onClick={() => ui.set({ panel: 'chronicle' })} aria-label="Crônica" title="Crônica"><Glyph id="cronica" size={16} /></button>
      <button className="btn icon" onClick={() => view.current?.fitAll()} aria-label="Mapa inteiro" title="Mapa inteiro"><Glyph id="mundo" size={16} /></button>
      <button className="btn icon" onClick={() => { if (cap >= 0) { view.current?.focus(cap); ui.set({ selected: cap }); } }} disabled={cap < 0} aria-label="Voltar à capital" title="Voltar à capital"><Glyph id="casa" size={16} /></button>
    </nav>
  );
}

// ------------------------------------------------------------ cartão sob o cursor

export function HoverCard() {
  useTick();
  const { game, ui } = useGame();
  const hover = useStore(ui, (u) => u.hover);
  const x = useStore(ui, (u) => u.hoverX);
  const y = useStore(ui, (u) => u.hoverY);
  if (hover < 0 || !game.map.territories[hover]?.playable) return null;
  const s = game.state;
  const info = game.map.territories[hover];
  const st = s.terr[hover];
  const o = st.owner;
  const vis = s.human >= 0 ? canSee(game, s.human, hover) : true;
  // coordenadas locais do mapa; o cartão fica dentro da área do jogo
  const left = Math.max(4, Math.min(x + 16, (document.querySelector('.jogo')?.clientWidth ?? window.innerWidth) - 240));
  return (
    <div className="cartao-cursor placa" style={{ left, top: y + 16 }} aria-hidden>
      <strong>{info.name}</strong>
      <span className="sub">{o >= 0 ? <><Swatch style={s.players[o].style} size={11} /> {s.players[o].name} ({countOwned(game, o)})</> : 'Neutro'}</span>
      <span className="sub">População {pop(st.pop)}. Estabilidade {n0(st.stability)}. {o < 0 ? `Resistência ${n0(st.guard)}.` : vis ? `Reserva local ${n0(st.guard)}.` : 'Sem visão.'}</span>
    </div>
  );
}
