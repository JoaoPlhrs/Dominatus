// Navegação entre o menu e a partida.
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { configureAudio } from '../audio/sfx';
import { FACTION_NAMES } from '../game/config/factions';
import { createGame } from '../game/engine/create';
import type { MatchSettings } from '../game/state/types';
import { Menu, type OnlineAction } from '../ui/Menu';
import type { OnlineSession } from '../net/session';
import { LocalHost, type GameHost } from './host';
import type { PaintHost } from './painthost';
import { loadMap } from './maps';
import { setGraphics } from './perf';
import { createStore, loadJSON, loadPrefs, saveJSON, savePrefs, useStore, type Prefs } from './store';

const SETUP_KEY = 'dominatus.setup.v1';

// Telas e módulos carregados só quando usados: quem abre o menu não baixa o
// PaintWar nem o código online, e quem joga o clássico não baixa o PaintWar.
// Se uma versão nova foi publicada com a página aberta, os arquivos antigos
// somem: recarrega uma vez para pegar a versão nova.
function reloadOnce<T>(p: Promise<T>): Promise<T> {
  return p.catch((e: unknown) => {
    try {
      if (!sessionStorage.getItem('dominatus.reloaded')) {
        sessionStorage.setItem('dominatus.reloaded', '1');
        location.reload();
        return new Promise<T>(() => {});
      }
    } catch {
      /* sem armazenamento: só falha */
    }
    throw e;
  });
}
const GameScreen = lazy(() => reloadOnce(import('../ui/GameScreen')).then((m) => ({ default: m.GameScreen })));
const PaintScreen = lazy(() => reloadOnce(import('../ui/PaintScreen')).then((m) => ({ default: m.PaintScreen })));
const OnlineRoom = lazy(() => reloadOnce(import('../ui/OnlineRoom')).then((m) => ({ default: m.OnlineRoom })));

const isPaintHost = (h: GameHost | PaintHost): h is PaintHost => (h as PaintHost).kind === 'paint';

function Loading() {
  return <div className="carregando-tela" role="status">Carregando…</div>;
}

const DEFAULT_SETUP: MatchSettings = {
  mapId: 'europe',
  seed: 1,
  bots: 7,
  difficulty: 'normal',
  dominationShare: 0.55,
  timeLimitMin: 20,
  allianceVictory: false,
  humanName: FACTION_NAMES[0],
  humanStyle: 0,
};

export function App() {
  const prefs = useMemo(() => createStore<Prefs>(loadPrefs()), []);
  const p = useStore(prefs, (x) => x);
  const [setup, setSetup] = useState<MatchSettings>(() => loadJSON(SETUP_KEY, DEFAULT_SETUP));
  const [host, setHost] = useState<GameHost | PaintHost | null>(null);
  const [session, setSession] = useState<OnlineSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setGraphics(p.graphics);
  }, [p.graphics]);

  useEffect(() => {
    savePrefs(p);
    configureAudio(p.sound, p.volume);
  }, [p]);

  const start = useCallback((s: MatchSettings) => {
    setLoading(true);
    setError('');
    setSetup(s);
    saveJSON(SETUP_KEY, s);
    const paintMods = s.mode === 'paintwar'
      ? reloadOnce(Promise.all([import('../game/paint/engine'), import('../game/paint/setup'), import('./painthost')]))
      : null;
    Promise.all([loadMap(s.mapId), paintMods])
      .then(([map, pm]) => {
        const h = pm
          ? new pm[2].LocalPaintHost(pm[0].createPaint(map, pm[1].paintSettingsFrom(s)), 0)
          : new LocalHost(createGame(map, { ...s, mode: 'classico', seats: undefined }));
        h.start();
        setHost((old) => { old?.stop(); return h; });
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const newMatch = useCallback(() => start({ ...setup, seed: Math.floor(Math.random() * 2 ** 31) }), [setup, start]);
  const toMenu = useCallback(() => {
    setHost((old) => { old?.stop(); return null; });
    setSession((old) => { old?.leave(); return null; });
  }, []);

  const online = useCallback(async (a: OnlineAction, profile: { name: string; style: number }) => {
    let mod: typeof import('../net/session');
    try {
      mod = await reloadOnce(import('../net/session'));
    } catch {
      setError('Não foi possível carregar o modo online. Confira a conexão e tente de novo.');
      return;
    }
    const { OnlineSession, defaultConfig } = mod;
    const sess = new OnlineSession();
    sess.onLaunch = (h) => setHost(h);
    setSession((old) => { old?.leave(); return sess; });
    const mode = a.kind === 'join' ? setup.mode ?? 'classico' : a.mode;
    const next = { ...setup, humanName: profile.name, humanStyle: profile.style, mode };
    setSetup(next);
    saveJSON(SETUP_KEY, next);
    if (a.kind === 'quick') void sess.quickMatch(profile, a.mode);
    else if (a.kind === 'create') void sess.createRoom(profile, { ...defaultConfig(a.mode, false), mapId: setup.mapId, bots: Math.max(0, setup.bots - 1), difficulty: setup.difficulty, timeLimitMin: setup.timeLimitMin || 20, dominationShare: setup.dominationShare });
    else void sess.joinCode(profile, a.code);
  }, [setup]);

  if (host && isPaintHost(host)) {
    return <Suspense fallback={<Loading />}><PaintScreen key={host.game.state.settings.seed + host.game.map.id} host={host} prefs={prefs} onNewMatch={host.online ? toMenu : newMatch} onMenu={toMenu} /></Suspense>;
  }
  if (host) {
    return <Suspense fallback={<Loading />}><GameScreen key={host.game.state.settings.seed + host.game.map.id} host={host} prefs={prefs} onNewMatch={host.online ? toMenu : newMatch} onMenu={toMenu} /></Suspense>;
  }
  if (session) return <Suspense fallback={<Loading />}><OnlineRoom session={session} reducedMotion={p.reducedMotion} onLeave={toMenu} /></Suspense>;
  return <Menu initial={setup} reducedMotion={p.reducedMotion} onStart={start} onOnline={online} loading={loading} error={error} />;
}
