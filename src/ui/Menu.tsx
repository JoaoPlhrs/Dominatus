// Tela inicial: o mapa escolhido aparece vivo ao fundo (uma partida entre
// bots), e a placa à esquerda reúne as opções da partida.
import { useEffect, useRef, useState } from 'react';
import { LocalHost } from '../app/host';
import { loadIndex, loadMap } from '../app/maps';
import { BOT_PROFILES } from '../game/config/bots';
import { DIFFICULTY, type Difficulty } from '../game/config/bots';
import { FACTION_NAMES, FACTION_STYLES } from '../game/config/factions';
import { presetForMap } from '../game/config/rules';
import { createGame } from '../game/engine/create';
import type { MapIndexEntry } from '../game/map/types';
import type { MatchSettings } from '../game/state/types';
import { MapView } from '../render/mapview';
import { HelpContent } from './Overlays';
import { Glyph, Swatch } from './Glyph';

interface Props {
  initial: MatchSettings;
  reducedMotion: boolean;
  onStart: (s: MatchSettings) => void;
  loading: boolean;
  error: string;
}

/** metas de domínio oferecidas no menu, de 35% a 80% */
const SHARE_OPTIONS = Array.from({ length: 10 }, (_, i) => Math.round((0.35 + i * 0.05) * 100) / 100);

const DIFF_TEXT: Record<Difficulty, string> = {
  facil: 'Rivais decidem devagar, olham poucos alvos e demoram a defender.',
  normal: 'Rivais atentos, que defendem quase sempre e planejam alguns passos.',
  dificil: 'Rivais rápidos, que comparam muitos alvos e reagem em um segundo.',
};

export function Menu({ initial, reducedMotion, onStart, loading, error }: Props) {
  const [maps, setMaps] = useState<MapIndexEntry[]>([]);
  const [st, setSt] = useState<MatchSettings>(initial);
  const [help, setHelp] = useState(false);
  const [mapErr, setMapErr] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<MapView | null>(null);
  const demo = useRef<LocalHost | null>(null);

  useEffect(() => {
    loadIndex().then(setMaps).catch((e: Error) => setMapErr(e.message));
  }, []);

  useEffect(() => {
    const v = new MapView(canvas.current!, {});
    v.setUI({ mode: 'menu', showLabels: false, reducedMotion });
    v.drift = true;
    view.current = v;
    return () => { v.destroy(); view.current = null; demo.current?.stop(); };
  }, [reducedMotion]);

  // partida de demonstração no mapa escolhido
  useEffect(() => {
    let cancel = false;
    loadMap(st.mapId).then((map) => {
      if (cancel || !view.current) return;
      demo.current?.stop();
      const preset = presetForMap(map.playable.length);
      const game = createGame(map, { ...st, humanName: '', bots: preset.bots + 1, seed: 7, difficulty: 'normal', timeLimitMin: 0, dominationShare: 0.9 });
      const host = new LocalHost(game);
      // ritmo normal: a demonstração é só fundo, não precisa correr
      host.speed = 1;
      host.start();
      demo.current = host;
      view.current.timeFn = () => host.renderTime();
      view.current.setGame(game);
      // o mapa aparece na área livre, à direita da placa
      const wide = window.innerWidth > 760;
      const free = wide ? window.innerWidth - Math.min(600, window.innerWidth * 0.45) : window.innerWidth;
      const s = Math.min(free / (map.width * 0.8), window.innerHeight / (map.height * 0.8));
      view.current.scale = s;
      view.current.driftShift = wide ? (window.innerWidth - free) / 2 : 0;
      view.current.cx = map.width / 2 - view.current.driftShift / s;
      view.current.cy = map.height / 2;
    }).catch((e: Error) => setMapErr(e.message));
    return () => { cancel = true; };
  }, [st.mapId]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (p: Partial<MatchSettings>) => setSt((x) => ({ ...x, ...p }));
  const chooseMap = (m: MapIndexEntry) => {
    const pr = presetForMap(m.territories);
    set({ mapId: m.id, bots: pr.bots, timeLimitMin: pr.timeLimitMin, dominationShare: m.victoryShare ?? st.dominationShare });
  };
  const nameIsDefault = !st.humanName || FACTION_NAMES.includes(st.humanName);

  const chosen = maps.find((m) => m.id === st.mapId);

  return (
    <div className="menu">
      <canvas ref={canvas} className="mapa fundo" aria-hidden />
      <main className="menu-placa placa">
        <header className="logo">
          <h1 aria-label="Dominatus">DOMINATVS</h1>
          <p>Estratégia territorial em tempo real. Construa, dispute fronteiras e negocie alianças num mapa feito de pedra.</p>
        </header>
        {help ? (
          <div className="menu-ajuda">
            <HelpContent />
            <div className="acoes-menu">
              <button className="btn" onClick={() => setHelp(false)}>Voltar às opções</button>
            </div>
          </div>
        ) : (
          <form className="opcoes" onSubmit={(e) => { e.preventDefault(); onStart({ ...st, humanName: st.humanName.trim() || FACTION_NAMES[st.humanStyle], seed: Math.floor(Math.random() * 2 ** 31) }); }}>
            <fieldset>
              <legend>Mapa</legend>
              <div className="mapas">
                {maps.map((m) => (
                  <label key={m.id} className={`mapa-op ${st.mapId === m.id ? 'on' : ''}`}>
                    <input type="radio" name="mapa" checked={st.mapId === m.id} onChange={() => chooseMap(m)} />
                    <strong>{m.name}</strong>
                    <span className="sub">{m.territories}</span>
                  </label>
                ))}
              </div>
              {mapErr ? <p className="aviso">{mapErr}</p> : !maps.length ? <p className="sub">Carregando mapas…</p> : null}
              {chosen ? <p className="sub mapa-texto">{chosen.blurb} {chosen.territories} territórios; partidas de cerca de {presetForMap(chosen.territories).timeLimitMin} min.</p> : null}
            </fieldset>
            <fieldset>
              <legend>Sua casa</legend>
              <input
                className="nome"
                value={st.humanName}
                maxLength={28}
                onChange={(e) => set({ humanName: e.target.value })}
                aria-label="Nome da sua facção"
                placeholder={FACTION_NAMES[st.humanStyle]}
              />
              <div className="pedras" role="radiogroup" aria-label="Cor e padrão">
                {FACTION_STYLES.map((fs, i) => (
                  <button
                    type="button"
                    key={i}
                    role="radio"
                    aria-checked={st.humanStyle === i}
                    aria-label={`${fs.stone}, padrão ${fs.pattern}`}
                    className={`pedra ${st.humanStyle === i ? 'on' : ''}`}
                    onClick={() => set({ humanStyle: i, humanName: nameIsDefault ? FACTION_NAMES[i] : st.humanName })}
                    title={`${fs.stone}, padrão ${fs.pattern}`}
                  >
                    <Swatch style={i} size={24} title={fs.stone} />
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="grade">
              <legend>Partida</legend>
              <div className="campo">
                <span id="rotulo-rivais">Rivais</span>
                <span className="passo" role="group" aria-labelledby="rotulo-rivais">
                  <button type="button" className="btn mini" onClick={() => set({ bots: Math.max(1, st.bots - 1) })} aria-label="Menos rivais">−</button>
                  <strong aria-live="polite">{st.bots}</strong>
                  <button type="button" className="btn mini" onClick={() => set({ bots: Math.min(11, st.bots + 1) })} aria-label="Mais rivais">+</button>
                </span>
              </div>
              <div className="campo">
                <span id="rotulo-dif">Dificuldade</span>
                <div className="segmentado" role="radiogroup" aria-labelledby="rotulo-dif">
                  {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
                    <button type="button" key={d} role="radio" aria-checked={st.difficulty === d} className={st.difficulty === d ? 'on' : ''} onClick={() => set({ difficulty: d })}>
                      {DIFFICULTY[d].label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="campo">
                Meta de domínio
                <select value={st.dominationShare} onChange={(e) => set({ dominationShare: Number(e.target.value) })}>
                  {SHARE_OPTIONS.map((v) => <option key={v} value={v}>{Math.round(v * 100)}% do mapa{chosen?.victoryShare === v ? ' (sugerida)' : ''}</option>)}
                </select>
              </label>
              <label className="campo">
                Tempo limite
                <select value={st.timeLimitMin} onChange={(e) => set({ timeLimitMin: Number(e.target.value) })}>
                  {[0, 10, 15, 20, 25, 30, 45].map((v) => <option key={v} value={v}>{v ? `${v} min` : 'Sem limite'}</option>)}
                </select>
              </label>
              <label className="check">
                <input type="checkbox" checked={st.allianceVictory} onChange={(e) => set({ allianceVictory: e.target.checked })} />
                Aliados somam territórios para a vitória
              </label>
              <p className="sub largo">{DIFF_TEXT[st.difficulty]} Cada rival recebe um perfil: {Object.values(BOT_PROFILES).map((b) => b.label.toLowerCase()).join(', ')}.</p>
            </fieldset>
            {error ? <p className="aviso" role="alert">{error}</p> : null}
            <div className="acoes-menu">
              <button type="button" className="btn" onClick={() => setHelp(true)}>Como jogar</button>
              <button type="submit" className="btn primario grande" disabled={loading || !maps.length}>
                <Glyph id="play" size={13} /> {loading ? 'Preparando o mapa…' : 'Começar partida'}
              </button>
            </div>
          </form>
        )}
      </main>
      <footer className="creditos">
        Fronteiras e população: Natural Earth (domínio público), simplificadas para o jogo. Divisões e nomes servem à jogabilidade e não expressam posição política. O arquipélago é fictício.
      </footer>
    </div>
  );
}
