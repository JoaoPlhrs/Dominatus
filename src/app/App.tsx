// Navegação entre o menu e a partida.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { configureAudio } from '../audio/sfx';
import { FACTION_NAMES } from '../game/config/factions';
import { createGame } from '../game/engine/create';
import type { MatchSettings } from '../game/state/types';
import { GameScreen } from '../ui/GameScreen';
import { Menu } from '../ui/Menu';
import { LocalHost } from './host';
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
  const [host, setHost] = useState<LocalHost | null>(null);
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
        const game = createGame(map, s);
        const h = new LocalHost(game);
        h.start();
        setHost((old) => { old?.stop(); return h; });
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const newMatch = useCallback(() => start({ ...setup, seed: Math.floor(Math.random() * 2 ** 31) }), [setup, start]);
  const toMenu = useCallback(() => setHost((old) => { old?.stop(); return null; }), []);

  if (host) return <GameScreen key={host.game.state.settings.seed + host.game.map.id} host={host} prefs={prefs} onNewMatch={newMatch} onMenu={toMenu} />;
  return <Menu initial={setup} reducedMotion={p.reducedMotion} onStart={start} loading={loading} error={error} />;
}
