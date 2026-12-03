// Tela do PaintWar: o mapa de mosaico com a tinta das facções por cima e,
// em volta, só o que o modo usa: controle do mapa, tropas, proporção do
// ataque, ouro, obras, solvente e as frentes em andamento.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Speed } from '../app/host';
import type { PaintHost } from '../app/painthost';
import { createStore, useStore, type Prefs, type Store } from '../app/store';
import { play } from '../audio/sfx';
import { createGame } from '../game/engine/create';
import {
  boatLimit, buildCost, clickIntent, fill, fmtN, goldIncome, landShare, solventCost, troopCap, troopRegen,
  type PaintCommand,
} from '../game/paint/engine';
import { cellAt, cellCenter, LAND, TERRAIN_NAME } from '../game/paint/grid';
import { BUILDING_INFO, BUILDING_ORDER, PAINT } from '../game/paint/rules';
import type { PaintBuildingKind } from '../game/paint/types';
import { MapView } from '../render/mapview';
import { PaintLayer } from '../render/paintlayer';
import { clock } from './format';
import { Glyph } from './Glyph';
import { GraphicsField } from './GraphicsField';

interface Props {
  host: PaintHost;
  prefs: Store<Prefs>;
  onNewMatch: () => void;
  onMenu: () => void;
}

const RATIOS = [0.1, 0.25, 0.35, 0.5, 0.75, 1];
const RATIO_KEY = 'dominatus.paint.ratio';
const BUILD_GLYPH = { cidade: 'urban_center', fabrica: 'commercial_hub', forte: 'city_defense', porto: 'naval_base' } as const;

interface Toast { id: number; text: string; tone: 'info' | 'good' | 'bad' | 'warn'; until: number }

interface PUI {
  ratio: number;
  tool: 'attack' | 'build' | 'solvent';
  build: PaintBuildingKind;
  hover: number;
  hx: number;
  hy: number;
  panel: 'none' | 'menu' | 'help';
  toasts: Toast[];
  board: boolean;
  feed: boolean;
}

function loadRatio(): number {
  try {
    const v = Number(localStorage.getItem(RATIO_KEY));
    return RATIOS.includes(v) ? v : 0.35;
  } catch {
    return 0.35;
  }
}

let toastSeq = 0;
const pct = (x: number) => `${(x * 100).toFixed(x > 0 && x < 0.01 ? 2 : x < 0.1 ? 1 : 0).replace('.', ',')}%`;

function useHostTick(host: PaintHost): number {
  return useSyncExternalStore(host.subscribe, host.getVersion, host.getVersion);
}

export function PaintScreen({ host, prefs, onNewMatch, onMenu }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef<MapView | null>(null);
  const layer = useRef<PaintLayer | null>(null);
  const wide = typeof window === 'undefined' || window.innerWidth > 760;
  const ui = useMemo(() => createStore<PUI>({ ratio: loadRatio(), tool: 'attack', build: 'cidade', hover: -1, hx: 0, hy: 0, panel: 'none', toasts: [], board: wide, feed: wide }), [wide]);
  const p = useStore(prefs, (x) => x);
  useHostTick(host);
  const game = host.game;
  const me = host.me;

  const toast = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const t: Toast = { id: ++toastSeq, text, tone, until: Date.now() + (tone === 'bad' || tone === 'warn' ? 7000 : 5000) };
    ui.set((u) => ({ toasts: [...u.toasts.slice(-2), t] }));
  }, [ui]);

  const act = useCallback((cmd: PaintCommand) => {
    const r = host.dispatch(cmd);
    if (!r.ok) { toast(r.reason, 'bad'); play('error'); }
    else play(cmd.type === 'build' ? 'build' : 'click');
    return r;
  }, [host, toast]);

  useEffect(() => {
    host.onNotice = (text) => { toast(text, 'bad'); play('error'); };
    return () => { host.onNotice = null; };
  }, [host, toast]);

  // mapa: o mosaico neutro do modo clássico com a camada de tinta por cima
  useEffect(() => {
    const c = canvasRef.current!;
    const g = host.game;
    const backdrop = createGame(g.map, { mapId: g.map.id, seed: 1, bots: 0, humanName: '', humanStyle: 0, difficulty: 'normal', dominationShare: 0.9, timeLimitMin: 0, allianceVictory: false });
    // só o mosaico neutro: nenhum território do modo clássico tem dono aqui
    for (const t of backdrop.state.terr) { t.owner = -1; t.capital = false; t.buildings = {}; }
    const v = new MapView(c, {
      onPoint: (mx, my, sx, sy) => {
        const cell = Number.isNaN(mx) ? -1 : cellAt(host.game.grid, mx, my);
        const valid = cell >= 0 && host.game.grid.kind[cell] === LAND ? cell : -1;
        const u = ui.get();
        if (u.hover !== valid || Math.abs(u.hx - sx) > 3 || Math.abs(u.hy - sy) > 3) ui.set({ hover: valid, hx: sx, hy: sy });
        if (layer.current) layer.current.ui.hover = valid;
        v.invalidate();
      },
      onTap: (mx, my) => onTap(cellAt(host.game.grid, mx, my)),
    });
    v.timeFn = () => host.renderTime();
    v.setUI({ mode: 'paint', showLabels: false, reducedMotion: prefs.get().reducedMotion });
    v.setGame(backdrop);
    const L = new PaintLayer(g, v, host.me);
    L.timeFn = () => host.renderTime();
    L.ui.reducedMotion = prefs.get().reducedMotion;
    v.setLayer(L);
    view.current = v;
    layer.current = L;
    host.onReplace = () => { L.setGame(host.game); v.invalidate(); };
    const pl = g.state.players[host.me];
    if (pl?.spawned) {
      const [x, y] = cellCenter(g.grid, pl.spawnCell);
      v.centerOn(x, y);
    }
    if (import.meta.env.DEV) Object.assign(window, { __paint: { host, view: v, layer: L } });
    return () => { v.destroy(); view.current = null; layer.current = null; host.onReplace = null; };
  }, [host, ui, prefs]); // eslint-disable-line react-hooks/exhaustive-deps

  // ferramenta atual → camada
  useEffect(() => ui.subscribe(() => {
    const u = ui.get();
    const L = layer.current;
    if (!L) return;
    L.ui.tool = u.tool;
    L.ui.build = u.build;
    view.current?.invalidate();
  }), [ui]);

  const onTap = (cell: number) => {
    const g = host.game;
    const s = g.state;
    const u = ui.get();
    if (cell < 0) return;
    if (s.phase === 'spawn') { act({ type: 'spawn', cell }); return; }
    if (s.phase !== 'running') return;
    if (u.tool === 'build') {
      const r = act({ type: 'build', kind: u.build, cell });
      if (r.ok) ui.set({ tool: 'attack' });
      return;
    }
    if (u.tool === 'solvent') {
      const r = act({ type: 'solvent', cell });
      if (r.ok) ui.set({ tool: 'attack' });
      return;
    }
    const it = clickIntent(g, host.me, cell, u.ratio);
    if (it.kind === 'none') { if (it.reason) { toast(it.reason, 'bad'); play('error'); } return; }
    act({ type: it.kind === 'boat' ? 'boat' : 'attack', cell, ratio: u.ratio });
  };

  // avisos do que acontece com você
  useEffect(() => {
    let seen = host.game.state.eventSeq;
    return host.subscribe(() => {
      const s = host.game.state;
      if (s.eventSeq === seen) return;
      const fresh = s.events.filter((e) => e.id > seen);
      seen = s.eventSeq;
      for (const e of fresh) {
        if (!e.players.includes(host.me)) continue;
        if (/ergueu/.test(e.text)) continue;
        const bad = e.players[0] !== host.me || /repelido/.test(e.text);
        toast(e.text, bad ? 'warn' : 'good');
        if (/saiu do mapa|venceu/.test(e.text)) play(s.winner?.players.includes(host.me) ? 'won' : 'lost');
      }
    });
  }, [host, toast]);

  // teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const u = ui.get();
      const v = view.current;
      const k = e.key;
      if (k === 'Escape') {
        if (u.tool !== 'attack') ui.set({ tool: 'attack' });
        else if (u.panel !== 'none') { ui.set({ panel: 'none' }); host.setPaused(false); }
        else if (host.game.state.phase === 'running') { ui.set({ panel: 'menu' }); host.setPaused(true); }
        e.preventDefault();
        return;
      }
      const n = Number(k);
      if (n >= 1 && n <= RATIOS.length) { setRatio(ui, RATIOS[n - 1]); return; }
      switch (k) {
        case ' ': host.setPaused(!host.paused); e.preventDefault(); break;
        case 'q': case 'Q': ui.set({ tool: 'build', build: 'cidade' }); break;
        case 'f': case 'F': ui.set({ tool: 'build', build: 'fabrica' }); break;
        case 'e': case 'E': ui.set({ tool: 'build', build: 'forte' }); break;
        case 'r': case 'R': ui.set({ tool: 'build', build: 'porto' }); break;
        case 'x': case 'X': ui.set({ tool: 'solvent' }); break;
        case 'ArrowLeft': case 'a': v?.panBy(-120, 0); e.preventDefault(); break;
        case 'ArrowRight': case 'd': v?.panBy(120, 0); e.preventDefault(); break;
        case 'ArrowUp': case 'w': v?.panBy(0, -120); e.preventDefault(); break;
        case 'ArrowDown': case 's': v?.panBy(0, 120); e.preventDefault(); break;
        case '+': case '=': v?.zoomAt(1.3); break;
        case '-': case '_': v?.zoomAt(1 / 1.3); break;
        case '0': v?.fitAll(); break;
        case 'h': case 'H': {
          const pl = host.game.state.players[host.me];
          if (pl?.spawned) { const [x, y] = cellCenter(host.game.grid, pl.spawnCell); v?.centerOn(x, y); }
          break;
        }
        default: break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ui, host]);

  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now();
      const t = ui.get().toasts;
      if (t.some((x) => x.until < now)) ui.set({ toasts: t.filter((x) => x.until >= now) });
    }, 1000);
    return () => clearInterval(id);
  }, [ui]);

  const vars = useMemo(() => {
    const o: Record<string, string> = {};
    game.state.players.forEach((_, i) => { o[`--p${i}`] = fill(game.state, i).fill; });
    return o;
  }, [game]);

  return (
    <div className={`jogo pw ${p.reducedMotion ? 'sem-movimento' : ''}`} style={vars}>
      <canvas ref={canvasRef} className="mapa" aria-label={`Mapa do PaintWar: ${game.map.name}. Clique para expandir ou atacar; arraste para mover; role para aproximar.`} />
      <PwTop host={host} ui={ui} />
      <PwBoard host={host} ui={ui} />
      <PwFeed host={host} ui={ui} />
      <PwBar host={host} ui={ui} act={act} />
      <PwHover host={host} ui={ui} />
      <PwToasts ui={ui} />
      <PwMapButtons view={view} host={host} />
      <PwSpawn host={host} />
      <PwEnd host={host} me={me} onNewMatch={onNewMatch} onMenu={onMenu} />
      <PwMenu host={host} ui={ui} prefs={prefs} onMenu={onMenu} />
      <PwLost host={host} onMenu={onMenu} />
    </div>
  );
}

function setRatio(ui: Store<PUI>, r: number): void {
  ui.set({ ratio: r });
  try { localStorage.setItem(RATIO_KEY, String(r)); } catch { /* sem armazenamento */ }
}

// ------------------------------------------------------------ topo

function PwTop({ host, ui }: { host: PaintHost; ui: Store<PUI> }) {
  useHostTick(host);
  const s = host.game.state;
  const me = host.me;
  const share = me >= 0 ? landShare(host.game, me) : 0;
  let lead = -1;
  s.players.forEach((pl, i) => { if (pl.kind !== 'tribe' && pl.alive && (lead < 0 || pl.cells > s.players[lead].cells)) lead = i; });
  const leadShare = lead >= 0 ? landShare(host.game, lead) : 0;
  const goal = s.settings.goal;
  const prot = s.phase === 'running' ? Math.max(0, Math.ceil(s.protectUntilS - s.timeS)) : 0;
  const speeds: Speed[] = [0.5, 1, 2, 3];
  return (
    <header className="pw-topo placa" aria-label="Controle do mapa">
      <div className="pw-controle">
        <div className="pw-controle-txt">
          <span>Você <strong>{pct(share)}</strong></span>
          {lead >= 0 && lead !== me ? <span>{s.players[lead].name} <strong>{pct(leadShare)}</strong></span> : null}
          <span className="pw-meta">Meta {pct(goal)}</span>
        </div>
        <div className="pw-trilho" role="img" aria-label={`Você controla ${pct(share)} do mapa; a meta é ${pct(goal)}.`}>
          {lead >= 0 && lead !== me ? <i className="pw-lider" style={{ width: `${(leadShare / goal) * 100}%`, background: `var(--p${lead})` }} /> : null}
          <i className="pw-voce" style={{ width: `${Math.min(100, (share / goal) * 100)}%`, background: me >= 0 ? `var(--p${me})` : undefined }} />
        </div>
      </div>
      <div className="pw-relogio">
        {prot ? <span className="pw-protecao" title="Até lá ninguém ataca outra facção; as tribos podem ser atacadas.">Proteção {clock(prot)}</span> : <span>{clock(s.timeS)}</span>}
        {!host.online ? (
          <span className="pw-velocidade">
            <button className="btn mini icon" onClick={() => host.setPaused(!host.paused)} aria-label={host.paused ? 'Continuar' : 'Pausar'}><Glyph id={host.paused ? 'play' : 'pausa'} size={13} /></button>
            {speeds.map((x) => <button key={x} className={`btn mini ${host.speed === x && !host.paused ? 'on' : ''}`} onClick={() => { host.setSpeed(x); host.setPaused(false); }}>{String(x).replace('.', ',')}×</button>)}
          </span>
        ) : <span className="sub">Sala {host.online.code}</span>}
        <button className="btn mini icon" aria-label="Menu" onClick={() => { ui.set({ panel: 'menu' }); host.setPaused(true); }}><Glyph id="ajustes" size={14} /></button>
      </div>
    </header>
  );
}

// ------------------------------------------------------------ placar

function PwBoard({ host, ui }: { host: PaintHost; ui: Store<PUI> }) {
  useHostTick(host);
  const open = useStore(ui, (u) => u.board);
  const s = host.game.state;
  const rows = s.players.map((pl, i) => ({ pl, i })).filter((x) => x.pl.alive && x.pl.spawned).sort((a, b) => b.pl.cells - a.pl.cells);
  const mine = rows.findIndex((r) => r.i === host.me);
  const top = rows.slice(0, 7);
  if (mine >= 7) top.push(rows[mine]);
  if (!open) return <button className="btn mini aba-oculta pw-aba-placar" onClick={() => ui.set({ board: true })}><Glyph id="coroa" size={14} /> Placar</button>;
  return (
    <section className="pw-placar placa" aria-label="Placar">
      <div className="pw-cab"><h3>Placar</h3><button className="btn mini icon recolher" aria-label="Esconder o placar" onClick={() => ui.set({ board: false })}><Glyph id="fechar" size={12} /></button></div>
      <ol>
        {top.map(({ pl, i }) => (
          <li key={i} className={i === host.me ? 'eu' : ''}>
            <i className="swatch" style={{ background: `var(--p${i})` }} />
            <span className="nome">{pl.name}{pl.kind === 'tribe' ? <small> tribo</small> : null}</span>
            <span className="num">{pct(landShare(host.game, i))}</span>
            <span className="num sub">{fmtN(pl.troops)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function PwFeed({ host, ui }: { host: PaintHost; ui: Store<PUI> }) {
  useHostTick(host);
  const open = useStore(ui, (u) => u.feed);
  const s = host.game.state;
  if (!open) return <button className="btn mini aba-oculta pw-aba-cronica" onClick={() => ui.set({ feed: true })}><Glyph id="cronica" size={14} /> Crônica</button>;
  const list = s.events.slice(-5).reverse();
  return (
    <section className="pw-cronica placa" aria-label="Crônica" aria-live="polite">
      <div className="pw-cab"><h3>Crônica</h3><button className="btn mini icon recolher" aria-label="Esconder a crônica" onClick={() => ui.set({ feed: false })}><Glyph id="fechar" size={12} /></button></div>
      <ul>{list.map((e) => <li key={e.id} className={e.players.includes(host.me) ? 'eu' : ''}><span className="hora">{clock(e.tS)}</span> {e.text}</li>)}</ul>
    </section>
  );
}

// ------------------------------------------------------------ barra de baixo

function PwBar({ host, ui, act }: { host: PaintHost; ui: Store<PUI>; act: (c: PaintCommand) => unknown }) {
  useHostTick(host);
  const u = useStore(ui, (x) => x);
  const g = host.game;
  const s = g.state;
  const me = host.me;
  const pl = me >= 0 ? s.players[me] : null;
  if (!pl || s.phase === 'spawn') return null;
  const cap = troopCap(s, me);
  const regen = troopRegen(s, me);
  const income = goldIncome(s, me);
  const fronts = s.attacks.filter((a) => a.p === me);
  const boats = s.boats.filter((b) => b.p === me).length;
  const sv = solventCost(s, me);
  const svWait = Math.max(0, Math.ceil(pl.solventReadyS - s.timeS));
  const protLeft = Math.max(0, Math.ceil(s.protectUntilS - s.timeS));
  return (
    <div className="pw-barra placa" role="toolbar" aria-label="Comandos">
      <div className="pw-bloco pw-tropas" title={`Tropas em casa defendem cada célula; as enviadas saem daqui. Teto ${fmtN(cap)}: cresce com a terra e com cidades.`}>
        <span className="pw-rotulo">Tropas</span>
        <strong>{fmtN(pl.troops)} <small>/ {fmtN(cap)}</small></strong>
        <span className={regen >= 0 ? 'bom' : 'ruim'}>{regen >= 0 ? '+' : ''}{fmtN(regen)}/s</span>
        <i className="pw-medidor"><b style={{ width: `${Math.min(100, (pl.troops / cap) * 100)}%` }} /></i>
      </div>
      <div className="pw-bloco pw-ataque">
        <span className="pw-rotulo">Enviar por clique <strong>{fmtN(pl.troops * u.ratio)}</strong></span>
        <div className="segmentado" role="radiogroup" aria-label="Parte das tropas enviada a cada clique">
          {RATIOS.map((r, i) => (
            <button key={r} role="radio" aria-checked={u.ratio === r} className={u.ratio === r ? 'on' : ''} title={`Tecla ${i + 1}`} onClick={() => setRatio(ui, r)}>{Math.round(r * 100)}%</button>
          ))}
        </div>
      </div>
      <div className="pw-bloco pw-ouro" title="O ouro paga obras e solvente. Vem da terra, das fábricas e do comércio entre portos.">
        <span className="pw-rotulo">Ouro</span>
        <strong>{fmtN(pl.gold)}</strong>
        <span className="bom">+{fmtN(income)}/s</span>
      </div>
      <div className="pw-bloco pw-obras" role="group" aria-label="Obras">
        {BUILDING_ORDER.map((k, i) => {
          const cost = buildCost(s, me, k);
          const on = u.tool === 'build' && u.build === k;
          return (
            <button key={k} className={`btn pw-obra ${on ? 'on' : ''}`} disabled={pl.gold < cost && !on} aria-pressed={on}
              title={`${BUILDING_INFO[k].name} (tecla ${'QFER'[i]}): ${BUILDING_INFO[k].hint} Depois clique na sua tinta.`}
              onClick={() => ui.set(on ? { tool: 'attack' } : { tool: 'build', build: k })}>
              <Glyph id={BUILD_GLYPH[k]} size={16} />
              <span>{BUILDING_INFO[k].name}</span>
              <small>{fmtN(cost)}</small>
            </button>
          );
        })}
        <button className={`btn pw-obra pw-solvente ${u.tool === 'solvent' ? 'on' : ''}`} disabled={(pl.gold < sv || svWait > 0 || protLeft > 0) && u.tool !== 'solvent'} aria-pressed={u.tool === 'solvent'}
          title={`Solvente (tecla X): dissolve a tinta dos outros num raio de ${PAINT.solvent.radius} células e mata as tropas que estavam lá. A terra volta a ficar livre. ${protLeft ? `Liberado em ${protLeft} s.` : svWait ? `Pronto em ${svWait} s.` : ''}`}
          onClick={() => ui.set({ tool: u.tool === 'solvent' ? 'attack' : 'solvent' })}>
          <Glyph id="disputa" size={16} />
          <span>Solvente</span>
          <small>{svWait ? `${svWait} s` : fmtN(sv)}</small>
        </button>
      </div>
      {fronts.length || boats ? (
        <div className="pw-bloco pw-frentes" aria-label="Frentes em andamento">
          <span className="pw-rotulo">Frentes{boats ? ` · ${boats}/${boatLimit(s, me)} barcos` : ''}</span>
          <div className="pw-frentes-lista">
            {fronts.map((a) => (
              <span key={a.id} className="chip">
                <i className="swatch" style={{ background: a.target >= 0 ? `var(--p${a.target})` : 'var(--pedra)' }} />
                {a.target >= 0 ? s.players[a.target].name : 'Terra livre'} {fmtN(a.troops)}
                <button className="link" title={`Recuar: voltam ${Math.round(PAINT.fight.retreatKeep * 100)}% das tropas`} onClick={() => act({ type: 'retreat', id: a.id })}>recuar</button>
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {u.tool !== 'attack' ? (
        <div className="pw-modo" role="status">
          {u.tool === 'build' ? `Clique na sua tinta para erguer: ${BUILDING_INFO[u.build].name}.` : 'Clique no alvo do solvente.'}{' '}
          <button className="link" onClick={() => ui.set({ tool: 'attack' })}>Cancelar (Esc)</button>
        </div>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------ dica sob o ponteiro

function PwHover({ host, ui }: { host: PaintHost; ui: Store<PUI> }) {
  useHostTick(host);
  const u = useStore(ui, (x) => x);
  const g = host.game;
  const s = g.state;
  const c = u.hover;
  if (c < 0 || u.panel !== 'none' || s.phase === 'ended') return null;
  const ti = g.grid.terr[c];
  const info = g.map.territories[ti];
  const o = s.own[c];
  const owner = o >= 0 ? s.players[o] : null;
  const region = `${info?.name ?? ''} · ${TERRAIN_NAME[g.grid.terrain[ti]] ?? 'Planície'}`;
  let action = '';
  let tone = '';
  if (s.phase === 'spawn') {
    const it = clickIntent(g, host.me, c, u.ratio);
    action = it.kind === 'spawn' ? 'Clique: nascer aqui' : it.kind === 'none' ? it.reason : '';
    tone = it.kind === 'none' ? 'ruim' : '';
  } else if (u.tool === 'build') {
    action = o === host.me ? `Clique: erguer ${BUILDING_INFO[u.build].name.toLowerCase()} (${fmtN(buildCost(s, host.me, u.build))})` : 'Obras só dentro da sua tinta.';
  } else if (u.tool === 'solvent') {
    action = `Clique: lançar solvente (${fmtN(solventCost(s, host.me))})`;
  } else {
    const it = clickIntent(g, host.me, c, u.ratio);
    if (it.kind === 'expand') action = `Clique: expandir com ${fmtN(it.troops)}`;
    else if (it.kind === 'attack') action = `Clique: atacar com ${fmtN(it.troops)}`;
    else if (it.kind === 'boat') action = `Clique: desembarcar com ${fmtN(it.troops)}`;
    else if (it.kind === 'none' && it.reason) { action = it.reason; tone = 'ruim'; }
  }
  const dens = owner ? owner.troops / Math.max(1, owner.cells) : 0;
  return (
    <div className="pw-dica placa" style={{ left: Math.min(u.hx + 16, window.innerWidth - 300), top: Math.min(u.hy + 16, window.innerHeight - 120) }} role="tooltip">
      <strong>{owner ? owner.name : 'Terra livre'}</strong>
      {owner ? <span className="sub">{owner.kind === 'tribe' ? 'Tribo' : owner.kind === 'bot' ? 'Computador' : 'Pessoa'} · {fmtN(owner.troops)} tropas · {dens.toFixed(1).replace('.', ',')} por célula</span> : null}
      <span className="sub">{region}{g.grid.coast[c] ? ' · costa' : ''}</span>
      {action ? <span className={tone}>{action}</span> : null}
    </div>
  );
}

function PwToasts({ ui }: { ui: Store<PUI> }) {
  const toasts = useStore(ui, (u) => u.toasts);
  return (
    <div className="pw-avisos" aria-live="polite">
      {toasts.map((t) => <div key={t.id} className={`aviso-item placa ${t.tone}`}>{t.text}</div>)}
    </div>
  );
}

function PwMapButtons({ view, host }: { view: { current: MapView | null }; host: PaintHost }) {
  const home = () => {
    const pl = host.game.state.players[host.me];
    if (pl?.spawned) { const [x, y] = cellCenter(host.game.grid, pl.spawnCell); view.current?.centerOn(x, y); }
  };
  return (
    <div className="pw-botoes-mapa">
      <button className="btn icon" aria-label="Aproximar" onClick={() => view.current?.zoomAt(1.4)}>+</button>
      <button className="btn icon" aria-label="Afastar" onClick={() => view.current?.zoomAt(1 / 1.4)}>−</button>
      <button className="btn icon" aria-label="Ver o mapa inteiro" onClick={() => view.current?.fitAll()}><Glyph id="mundo" size={15} /></button>
      <button className="btn icon" aria-label="Ir para a sua tinta" onClick={home}><Glyph id="casa" size={15} /></button>
    </div>
  );
}

// ------------------------------------------------------------ sobreposições

function useSpawnLeft(host: PaintHost): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!host.online) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [host]);
  return host.online ? Math.max(0, Math.ceil((host.online.spawnEndsAt - now) / 1000)) : 0;
}

function PwSpawn({ host }: { host: PaintHost }) {
  useHostTick(host);
  const left = useSpawnLeft(host);
  const s = host.game.state;
  if (s.phase !== 'spawn') return null;
  const pl = s.players[host.me];
  const waiting = s.players.filter((x) => x.kind === 'human' && !x.spawned).map((x) => x.name);
  return (
    <div className="pw-nascer placa" role="status" aria-live="polite">
      <h2>{pl?.spawned ? 'Lugar escolhido' : 'Escolha onde nascer'}</h2>
      {pl?.spawned ? (
        <p>{waiting.length ? `Ainda escolhendo: ${waiting.join(', ')}. ` : ''}Clique em outro ponto para trocar. {host.online ? `Começa em ${left} s.` : ''}</p>
      ) : (
        <p>Clique num ponto livre do mapa. Você nasce com uma pequena mancha de tinta e cresce clicando na terra em volta.{host.online ? ` Restam ${left} s; depois o lugar é sorteado.` : ''}</p>
      )}
      <p className="sub">As linhas do mapa são só referência: a tinta avança célula a célula por cima delas.</p>
    </div>
  );
}

function PwEnd({ host, me, onNewMatch, onMenu }: { host: PaintHost; me: number; onNewMatch: () => void; onMenu: () => void }) {
  useHostTick(host);
  const [watch, setWatch] = useState(false);
  const s = host.game.state;
  const pl = me >= 0 ? s.players[me] : null;
  const ended = s.phase === 'ended';
  const out = !!pl && pl.spawned && !pl.alive && !ended;
  if (!ended && !out) return null;
  if (watch && !ended) return null;
  const won = ended && !!s.winner?.players.includes(me);
  const rows = s.players.map((x, i) => ({ x, i })).filter((r) => r.x.kind !== 'tribe').sort((a, b) => b.x.cells - a.x.cells || b.x.peakCells - a.x.peakCells);
  return (
    <div className="veu" role="dialog" aria-modal="true" aria-label="Fim de partida">
      <div className="fim placa">
        <p className="selo">{won ? 'Vitória' : ended ? 'Fim de partida' : 'Sua tinta acabou'}</p>
        <h2>{ended ? s.winner?.reason : `${pl?.name} saiu do mapa aos ${clock(pl?.eliminatedAtS ?? 0)}.`}</h2>
        {pl ? (
          <dl className="dados linha-dados">
            <div><dt>Maior extensão</dt><dd>{pct(pl.peakCells / host.game.grid.landCells)}</dd></div>
            <div><dt>Células tomadas</dt><dd>{fmtN(pl.taken)}</dd></div>
            <div><dt>Duração</dt><dd>{clock(s.timeS)}</dd></div>
          </dl>
        ) : null}
        <table className="placar">
          <thead><tr><th>Facção</th><th>Mapa</th><th>Maior</th></tr></thead>
          <tbody>
            {rows.map(({ x, i }) => (
              <tr key={i} className={i === me ? 'eu' : ''}>
                <td><i className="swatch" style={{ background: `var(--p${i})` }} /> {x.name}{x.alive ? '' : ' (fora)'}</td>
                <td>{pct(landShare(host.game, i))}</td>
                <td>{pct(x.peakCells / host.game.grid.landCells)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="linha">
          {!ended ? <button className="btn" onClick={() => setWatch(true)}>Continuar assistindo</button> : null}
          {!host.online ? <button className="btn primario" onClick={onNewMatch}>Nova partida</button> : null}
          <button className={`btn ${host.online ? 'primario' : ''}`} onClick={onMenu}>Menu principal</button>
        </div>
      </div>
    </div>
  );
}

function PwMenu({ host, ui, prefs, onMenu }: { host: PaintHost; ui: Store<PUI>; prefs: Store<Prefs>; onMenu: () => void }) {
  const panel = useStore(ui, (u) => u.panel);
  const reduced = useStore(prefs, (x) => x.reducedMotion);
  if (panel === 'none') return null;
  const close = () => { ui.set({ panel: 'none' }); host.setPaused(false); };
  return (
    <div className="veu" role="dialog" aria-modal="true" aria-label={panel === 'help' ? 'Como jogar o PaintWar' : 'Menu'} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="janela-menu largo placa">
        {panel === 'menu' ? (
          <>
            <h2>PaintWar{host.online ? '' : ' (pausado)'}</h2>
            <div className="linha">
              <button className="btn primario" onClick={close}>Continuar</button>
              <button className="btn" onClick={() => ui.set({ panel: 'help' })}>Como jogar</button>
              <button className="btn perigo" onClick={onMenu}>{host.online ? 'Sair da partida' : 'Menu principal'}</button>
            </div>
            <fieldset className="ajustes">
              <legend>Ajustes</legend>
              <label><input type="checkbox" checked={reduced} onChange={(e) => prefs.set({ reducedMotion: e.target.checked })} /> Reduzir movimento</label>
              <GraphicsField prefs={prefs} />
            </fieldset>
          </>
        ) : (
          <>
            <h2>Como jogar o PaintWar</h2>
            <PaintHelp />
            <div className="linha"><button className="btn primario" onClick={close}>Voltar ao jogo</button></div>
          </>
        )}
      </div>
    </div>
  );
}

export function PaintHelp() {
  return (
    <div className="ajuda">
      <section>
        <h3>A ideia</h3>
        <p>Cada facção é uma tinta. Você escolhe onde nascer, ganha uma mancha pequena e cresce clicando no mapa. As linhas dos países e estados são só referência: a tinta avança célula a célula por cima delas. Vence quem pintar {Math.round(PAINT.victory.goal * 100)}% da terra ou ficar sozinho.</p>
      </section>
      <section>
        <h3>Tropas e cliques</h3>
        <p>Cada clique envia uma parte das suas tropas (10% a 100%, teclas 1 a 6). Em terra livre, a frente se espalha a partir da sua borda e puxa para onde você clicou. Contra outra facção, cada célula custa mais quanto mais tropas ela tem em casa por célula: só avança quem leva mais tropas, e a tomada é aos pouquinhos, nunca tudo de uma vez.</p>
        <p>As tropas que você envia deixam de defender a sua terra. Elas se recuperam sozinhas até o teto, que cresce com a terra e com cidades. Uma frente pode recuar e devolver {Math.round(PAINT.fight.retreatKeep * 100)}% do que sobrou.</p>
      </section>
      <section>
        <h3>Mar</h3>
        <p>Clicar numa costa longe da sua tinta manda um barco pela água, partindo da sua costa mais próxima. Ao chegar, ele toma a praia e vira uma frente dali.</p>
      </section>
      <section>
        <h3>Ouro e obras</h3>
        <p><strong>Cidade</strong> aumenta o teto de tropas. <strong>Fábrica</strong> rende ouro. <strong>Forte</strong> multiplica a defesa em volta. <strong>Porto</strong> faz comércio com os portos dos outros e libera mais um barco. O <strong>solvente</strong> dissolve a tinta alheia num círculo e deixa a terra livre.</p>
      </section>
      <section>
        <h3>Começo protegido e tribos</h3>
        <p>Nos primeiros {PAINT.protectS} segundos ninguém ataca outra facção. As tribos, em cinza, só crescem e se defendem: são presas boas no começo.</p>
      </section>
      <section>
        <h3>Atalhos</h3>
        <p>1–6 proporção · Q cidade · F fábrica · E forte · R porto · X solvente · Esc cancela · espaço pausa (sozinho) · H volta para a sua tinta · 0 mapa inteiro.</p>
      </section>
    </div>
  );
}

function PwLost({ host, onMenu }: { host: PaintHost; onMenu: () => void }) {
  useHostTick(host);
  const lost = host.online?.lost;
  if (!lost || host.game.state.phase === 'ended') return null;
  return (
    <div className="veu" role="alertdialog" aria-modal="true" aria-label="Conexão perdida">
      <div className="janela-menu placa">
        <h2>Partida interrompida</h2>
        <p>{lost}</p>
        <div className="linha"><button className="btn primario" onClick={onMenu}>Voltar ao menu</button></div>
      </div>
    </div>
  );
}
