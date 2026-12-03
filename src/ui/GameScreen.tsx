// Tela da partida: o mapa ocupa tudo; painéis flutuam por cima.
import { useEffect, useMemo, useRef } from 'react';
import type { GameHost } from '../app/host';
import { HUD_ALL, HUD_NONE, createStore, useStore, type Prefs, type Store } from '../app/store';
import { play } from '../audio/sfx';
import { FACTION_STYLES } from '../game/config/factions';
import { applyCommand, type Command } from '../game/engine/commands';
import { previewTrade } from '../game/systems/trade';
import { MapView } from '../render/mapview';
import { Ctx, initialUI, type GameCtx, type Toast, type UIState } from './ctx';
import { Diplomacy } from './Diplomacy';
import { EndOverlay, HelpOverlay, Legend, LostOverlay, PauseMenu, SpawnOverlay } from './Overlays';
import { PowerBar } from './Powers';
import { SidePanel } from './SidePanel';
import { TerritoryPanel } from './TerritoryPanel';
import { TopBar } from './TopBar';
import { Chronicle, HoverCard, MapControls, Minimap, Toasts } from './Widgets';
import { n1 } from './format';

interface Props {
  host: GameHost;
  prefs: Store<Prefs>;
  onNewMatch: () => void;
  onMenu: () => void;
}

let toastSeq = 0;

export function GameScreen({ host, prefs, onNewMatch, onMenu }: Props) {
  const game = host.game;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef<MapView | null>(null);
  const ui = useMemo(() => createStore<UIState>({ ...initialUI }), []);
  const p = useStore(prefs, (x) => x);

  const ctx: GameCtx = useMemo(() => {
    const toast = (text: string, tone: Toast['tone'] = 'info', extra: Partial<Toast> = {}) => {
      const t: Toast = { id: ++toastSeq, text, tone, until: Date.now() + (tone === 'warn' || tone === 'bad' ? 9000 : 6000), ...extra };
      ui.set((u) => ({ toasts: [...u.toasts.slice(-3), t] }));
    };
    return {
      host,
      game,
      view,
      ui,
      prefs,
      act: (cmd: Command) => {
        const r = host.dispatch(cmd);
        if (!r.ok) {
          toast(r.reason, 'bad');
          play('error');
        } else if (cmd.type === 'build' || cmd.type === 'dispute' || cmd.type === 'transfer' || cmd.type === 'respond') {
          play(cmd.type === 'build' ? 'build' : 'click');
        }
        return r;
      },
      toast,
      newMatch: onNewMatch,
      toMenu: onMenu,
    };
  }, [host, game, ui, prefs, onNewMatch, onMenu]);

  // recusas que o anfitrião manda depois (ex.: alguém agiu antes)
  useEffect(() => {
    host.onNotice = (text) => { ctx.toast(text, 'bad'); play('error'); };
    return () => { host.onNotice = null; };
  }, [host, ctx]);

  // renderizador
  useEffect(() => {
    const c = canvasRef.current!;
    const v = new MapView(c, {
      onHover: (t, x, y) => {
        const u = ui.get();
        if (u.hover !== t || Math.abs(u.hoverX - x) > 2 || Math.abs(u.hoverY - y) > 2) ui.set({ hover: t, hoverX: x, hoverY: y });
      },
      onClick: (t, sectorId) => onMapClick(ctx, t, sectorId),
    });
    v.timeFn = () => host.renderTime();
    v.setGame(game, game.state.human);
    view.current = v;
    // gancho só no modo de desenvolvimento, para testes de navegador
    if (import.meta.env.DEV) Object.assign(window, { __dom: { host, view: v, ui, game, cmd: (who: number, c: Command) => applyCommand(game, who, c) } });
    const pl = game.state.human >= 0 ? game.state.players[game.state.human] : null;
    if (pl && pl.capital >= 0) v.focus(pl.capital, false);
    return () => { v.destroy(); view.current = null; };
  }, [game, host, ui, ctx]);

  // estado da interface → renderizador
  useEffect(() => {
    const sync = () => {
      const u = ui.get();
      const pr = prefs.get();
      view.current?.setUI({
        mode: game.state.phase === 'spawn' ? 'spawn' : u.mode,
        selected: u.selected,
        disputeTarget: u.disputeTarget,
        sectorId: u.sectorId,
        tradeFrom: u.tradeFrom,
        showLabels: pr.showLabels,
        reducedMotion: pr.reducedMotion,
      });
    };
    sync();
    const a = ui.subscribe(sync);
    const b = prefs.subscribe(sync);
    const c = host.subscribe(sync);
    return () => { a(); b(); c(); };
  }, [ui, prefs, host, game]);

  // eventos → avisos e sons
  useEffect(() => {
    let seen = game.state.eventSeq;
    const me = game.state.human;
    return host.subscribe(() => {
      const s = game.state;
      if (s.eventSeq === seen) return;
      const fresh = s.events.filter((e) => e.id > seen);
      seen = s.eventSeq;
      for (const e of fresh) {
        if (!e.players.includes(me)) continue;
        switch (e.kind) {
          case 'dispute_start':
            if (e.players[1] === me) {
              const d = s.disputes.find((x) => x.target === e.territory && x.defender === me && x.status === 'preparing');
              ctx.toast(`${e.text} Responda no painel à direita.`, 'warn', { territory: e.territory, disputeId: d?.id });
              play('alarm');
            }
            break;
          case 'dispute_won':
            if (e.players[0] === me) { ctx.toast(`Conquista: ${game.map.territories[e.territory].name} é seu.`, 'good', { territory: e.territory }); play('won'); }
            else { ctx.toast(`Você perdeu ${game.map.territories[e.territory].name}.`, 'bad', { territory: e.territory }); play('lost'); }
            break;
          case 'dispute_lost':
            if (e.players[0] === me) { ctx.toast(`${game.map.territories[e.territory].name} resistiu à sua disputa.`, 'bad', { territory: e.territory }); play('lost'); }
            else { ctx.toast(`Você manteve ${game.map.territories[e.territory].name}.`, 'good', { territory: e.territory }); play('won'); }
            break;
          case 'built':
            play('built');
            break;
          case 'diplomacy':
            // propostas recebidas ficam no painel da direita; expirações só na crônica
            if (/expirou/.test(e.text)) break;
            if (e.players[1] === me && /propôs|pede|pediu/.test(e.text)) { play('diplo'); break; }
            // a própria interface já confirma o envio das suas propostas
            if (e.players[0] === me && /propôs/.test(e.text)) break;
            ctx.toast(e.text, 'info');
            play('diplo');
            break;
          case 'alliance':
          case 'treaty':
            ctx.toast(e.text, 'info');
            play('diplo');
            break;
          case 'blocked':
            ctx.toast(e.text, 'warn', { territory: e.territory });
            break;
          case 'eliminated':
          case 'victory':
            ctx.toast(e.text, e.players[0] === me ? 'good' : 'warn');
            break;
          default:
            break;
        }
      }
    });
  }, [game, host, ctx]);

  // teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
      const u = ui.get();
      const v = view.current;
      const k = e.key;
      if (k === 'Escape') {
        if (u.mode !== 'normal') ui.set({ mode: 'normal', disputeTarget: -1, sectorId: '', tradeFrom: -1 });
        else if (u.panel === 'menu') { ui.set({ panel: 'none' }); host.setPaused(false); }
        else if (u.panel !== 'none') { ui.set({ panel: 'none' }); }
        else if (u.selected >= 0) ui.set({ selected: -1 });
        else if (game.state.phase === 'running') { ui.set({ panel: 'menu' }); host.setPaused(true); }
        e.preventDefault();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const step = 120;
      switch (k) {
        case ' ': host.setPaused(!host.paused); e.preventDefault(); break;
        case '1': host.setSpeed(1); host.setPaused(false); break;
        case '2': host.setSpeed(2); host.setPaused(false); break;
        case '3': host.setSpeed(3); host.setPaused(false); break;
        case 'ArrowLeft': case 'a': v?.panBy(-step, 0); e.preventDefault(); break;
        case 'ArrowRight': v?.panBy(step, 0); e.preventDefault(); break;
        case 'ArrowUp': case 'w': v?.panBy(0, -step); e.preventDefault(); break;
        case 'ArrowDown': case 's': v?.panBy(0, step); e.preventDefault(); break;
        case '+': case '=': v?.zoomAt(1.3); break;
        case '-': case '_': v?.zoomAt(1 / 1.3); break;
        case '0': v?.fitAll(); break;
        case 'h': case 'H': {
          const pl = game.state.players[game.state.human];
          if (pl && pl.capital >= 0) v?.focus(pl.capital);
          break;
        }
        case 'd': case 'D': ui.set({ panel: u.panel === 'diplomacy' ? 'none' : 'diplomacy' }); break;
        case 'c': case 'C': ui.set({ panel: u.panel === 'chronicle' ? 'none' : 'chronicle' }); break;
        case 'i': case 'I': {
          const any = Object.values(prefs.get().hud).some(Boolean);
          prefs.set({ hud: any ? { ...HUD_NONE } : { ...HUD_ALL } });
          break;
        }
        case '/': document.getElementById('busca')?.focus(); e.preventDefault(); break;
        default: break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ui, host, game, prefs]);

  // altura real da placa superior: os painéis começam logo abaixo dela
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    const bar = el?.querySelector('.topbar');
    if (!el || !bar) return;
    const set = () => el.style.setProperty('--topo', `${Math.ceil(bar.getBoundingClientRect().bottom - el.getBoundingClientRect().top) + 8}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(bar);
    window.addEventListener('resize', set);
    return () => { ro.disconnect(); window.removeEventListener('resize', set); };
  }, []);

  const panel = useStore(ui, (u) => u.panel);
  const mode = useStore(ui, (u) => u.mode);
  const vars = useMemo(() => {
    const o: Record<string, string> = {};
    FACTION_STYLES.forEach((st, i) => { o[`--f${i}`] = st.fill; });
    return o;
  }, []);

  return (
    <Ctx.Provider value={ctx}>
      <div ref={root} className={`jogo ${p.reducedMotion ? 'sem-movimento' : ''} modo-${mode}`} style={vars}>
        <canvas ref={canvasRef} className="mapa" aria-label={`Mapa: ${game.map.name}. Clique num território para selecionar; arraste para mover; role para aproximar.`} />
        <TopBar />
        <TerritoryPanel />
        <div className="coluna-dir">
          <PowerBar />
          <SidePanel />
          <Toasts />
          <Minimap />
        </div>
        <div className="rodape">
          <Chronicle />
          <Legend />
        </div>
        <MapControls />
        <HoverCard />
        {mode === 'trade' ? (
          <div className="faixa-modo placa" role="status">
            Clique no entreposto de destino (seu ou de aliado). <button className="link" onClick={() => ui.set({ mode: 'normal', tradeFrom: -1 })}>Cancelar (Esc)</button>
          </div>
        ) : null}
        {panel === 'diplomacy' ? <Diplomacy /> : null}
        <SpawnOverlay />
        <EndOverlay />
        <PauseMenu />
        <HelpOverlay />
        <LostOverlay />
      </div>
    </Ctx.Provider>
  );
}

function onMapClick(ctx: GameCtx, t: number, sectorId: string | null): void {
  const { game, ui } = ctx;
  const s = game.state;
  const u = ui.get();
  if (s.phase === 'spawn') {
    if (t >= 0 && game.map.territories[t].playable) ui.set({ selected: t });
    return;
  }
  if (u.mode === 'dispute') {
    if (sectorId) { ui.set({ sectorId }); return; }
    if (t === u.disputeTarget) return;
    ui.set({ mode: 'normal', disputeTarget: -1, sectorId: '', selected: t >= 0 && game.map.territories[t].playable ? t : -1 });
    return;
  }
  if (u.mode === 'trade') {
    if (t < 0 || t === u.tradeFrom) { ui.set({ mode: 'normal', tradeFrom: -1 }); return; }
    const pv = previewTrade(game, s.human, u.tradeFrom, t);
    if (!pv.ok) { ctx.toast(pv.reason, 'bad'); play('error'); return; }
    const r = ctx.act({ type: 'trade_create', a: u.tradeFrom, b: t });
    if (r.ok) { ctx.toast(`Rota aberta: +${n1(pv.value)}/s.`, 'good'); ui.set({ mode: 'normal', tradeFrom: -1 }); }
    return;
  }
  ui.set({ selected: t >= 0 && game.map.territories[t].playable ? t : -1 });
  if (t >= 0) play('click');
}
