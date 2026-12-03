// Navegação entre o menu e a partida.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { configureAudio } from '../audio/sfx';
import { FACTION_NAMES } from '../game/config/factions';
import { createGame } from '../game/engine/create';
import type { MatchSettings } from '../game/state/types';
import { GameScreen } from '../ui/GameScreen';
import { Menu, type OnlineAction } from '../ui/Menu';
import { OnlineRoom } from '../ui/OnlineRoom';
import { OnlineSession, defaultConfig } from '../net/session';
import { LocalHost, type GameHost } from './host';
import { isPaintHost, LocalPaintHost, type PaintHost } from './painthost';
import { createPaint } from '../game/paint/engine';
import { paintSettingsFrom } from '../game/paint/setup';
import { PaintScreen } from '../ui/PaintScreen';
import { loadMap } from './maps';
import { createStore, loadJSON, loadPrefs, saveJSON, savePrefs, useStore, type Prefs } from './store';

const SETUP_KEY = 'dominatus.setup.v1';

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
    savePrefs(p);
    configureAudio(p.sound, p.volume);
  }, [p]);

  const start = useCallback((s: MatchSettings) => {
    setLoading(true);
    setError('');
    setSetup(s);
    saveJSON(SETUP_KEY, s);
    loadMap(s.mapId)
      .then((map) => {
        const h = s.mode === 'paintwar'
          ? new LocalPaintHost(createPaint(map, paintSettingsFrom(s)), 0)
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

  const online = useCallback((a: OnlineAction, profile: { name: string; style: number }) => {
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
    return <PaintScreen key={host.game.state.settings.seed + host.game.map.id} host={host} prefs={prefs} onNewMatch={host.online ? toMenu : newMatch} onMenu={toMenu} />;
  }
  if (host) {
    return <GameScreen key={host.game.state.settings.seed + host.game.map.id} host={host} prefs={prefs} onNewMatch={host.online ? toMenu : newMatch} onMenu={toMenu} />;
  }
  if (session) return <OnlineRoom session={session} reducedMotion={p.reducedMotion} onLeave={toMenu} />;
  return <Menu initial={setup} reducedMotion={p.reducedMotion} onStart={start} onOnline={online} loading={loading} error={error} />;
}
