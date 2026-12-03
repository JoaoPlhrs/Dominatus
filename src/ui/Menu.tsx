// Tela inicial: o mapa escolhido aparece vivo ao fundo (uma partida entre
// bots), e a placa à esquerda reúne as opções da partida.
import { useEffect, useState } from 'react';
import { loadIndex } from '../app/maps';
import { BOT_PROFILES } from '../game/config/bots';
import { DIFFICULTY, type Difficulty } from '../game/config/bots';
import { FACTION_NAMES, FACTION_STYLES } from '../game/config/factions';
import { presetForMap } from '../game/config/rules';
import type { MapIndexEntry } from '../game/map/types';
import type { GameMode, MatchSettings } from '../game/state/types';
import { POWER_IDS } from '../game/config/powers';
import { Backdrop } from './Backdrop';
import { HelpContent } from './Overlays';
import { Glyph, Swatch } from './Glyph';
import { MapPicker } from './MapPicker';
import { DEFAULT_TRIBES, PAINT_GOALS } from '../game/paint/setup';
import { PAINT } from '../game/paint/rules';

export type OnlineAction =
  | { kind: 'quick'; mode: GameMode }
  | { kind: 'create'; mode: GameMode }
  | { kind: 'join'; code: string };

interface Props {
  initial: MatchSettings;
  onOnline: (a: OnlineAction, profile: { name: string; style: number }) => void;
  reducedMotion: boolean;
  onStart: (s: MatchSettings) => void;
  loading: boolean;
  error: string;
}

/** metas de domínio oferecidas no menu, de 35% a 80% */
const SHARE_OPTIONS = Array.from({ length: 10 }, (_, i) => Math.round((0.35 + i * 0.05) * 100) / 100);

const PAINT_TEXT = 'Cada facção é uma tinta. Nasça onde quiser e cresça clicando no mapa, célula a célula, por cima das fronteiras. Para tomar terra de outra facção é preciso levar mais tropas do que ela tem em casa, e a tomada é aos poucos. Com cidades, fábricas, fortes, portos, barcos e solvente.';

const DIFF_TEXT: Record<Difficulty, string> = {
  facil: 'Rivais decidem devagar, olham poucos alvos e demoram a defender.',
  normal: 'Rivais atentos, que defendem quase sempre e planejam alguns passos.',
  dificil: 'Rivais rápidos, que comparam muitos alvos e reagem em um segundo.',
};

export function Menu({ initial, reducedMotion, onStart, onOnline, loading, error }: Props) {
  const [tab, setTab] = useState<'solo' | 'online'>(() => (initial.mode === 'ascensao' ? 'online' : 'solo'));
  const [mode, setMode] = useState<GameMode>(initial.mode ?? 'classico');
  const [code, setCode] = useState('');
  const [maps, setMaps] = useState<MapIndexEntry[]>([]);
  const [st, setSt] = useState<MatchSettings>(initial);
  const [help, setHelp] = useState(false);
  const [mapErr, setMapErr] = useState('');
  useEffect(() => {
    loadIndex().then(setMaps).catch((e: Error) => setMapErr(e.message));
  }, []);

  const set = (p: Partial<MatchSettings>) => setSt((x) => ({ ...x, ...p }));
  const chooseMap = (m: MapIndexEntry) => {
    const pr = presetForMap(m.territories);
    set({ mapId: m.id, bots: pr.bots, timeLimitMin: pr.timeLimitMin, dominationShare: m.victoryShare ?? st.dominationShare });
  };
  const nameIsDefault = !st.humanName || FACTION_NAMES.includes(st.humanName);
  const profile = () => ({ name: st.humanName.trim() || FACTION_NAMES[st.humanStyle], style: st.humanStyle });

  const chosen = maps.find((m) => m.id === st.mapId);
  const paint = st.mode === 'paintwar';
  const tribes = st.tribes ?? DEFAULT_TRIBES;

  const house = (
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
  );


  return (
    <div className="menu">
      <Backdrop mapId={st.mapId} reducedMotion={reducedMotion} onError={setMapErr} />
      <main className="menu-placa placa">
        <header className="logo">
          <h1>Dominatus</h1>
          <p>Estratégia territorial em tempo real, grátis no navegador. Construa, dispute fronteiras e negocie alianças num mapa feito de pedra, sozinho ou online. <a className="link" href="./sobre/">Como jogar</a></p>
        </header>
        <div className="abas-menu" role="tablist" aria-label="Tipo de partida">
          <button role="tab" type="button" aria-selected={tab === 'solo'} className={tab === 'solo' ? 'on' : ''} onClick={() => setTab('solo')}>
            <Glyph id="casa" size={14} /> Sozinho
          </button>
          <button role="tab" type="button" aria-selected={tab === 'online'} className={tab === 'online' ? 'on' : ''} onClick={() => setTab('online')}>
            <Glyph id="mundo" size={14} /> Online
          </button>
        </div>
        {help ? (
          <div className="menu-ajuda">
            <HelpContent />
            <div className="acoes-menu">
              <button className="btn" onClick={() => setHelp(false)}>Voltar às opções</button>
            </div>
          </div>
        ) : tab === 'online' ? (
          <div className="opcoes">
            {house}
            <fieldset>
              <legend>Modo</legend>
              <div className="segmentado" role="radiogroup" aria-label="Modo de jogo">
                <button type="button" role="radio" aria-checked={mode === 'classico'} className={mode === 'classico' ? 'on' : ''} onClick={() => setMode('classico')}>Clássico</button>
                <button type="button" role="radio" aria-checked={mode === 'ascensao'} className={mode === 'ascensao' ? 'on' : ''} onClick={() => setMode('ascensao')}>Ascensão</button>
                <button type="button" role="radio" aria-checked={mode === 'paintwar'} className={mode === 'paintwar' ? 'on' : ''} onClick={() => setMode('paintwar')}>PaintWar</button>
              </div>
              <p className="sub mapa-texto">
                {mode === 'classico'
                  ? 'As regras de sempre, com pessoas no lugar de alguns rivais. Os lugares vazios ficam com bots.'
                  : mode === 'paintwar'
                  ? PAINT_TEXT
                  : `Antes de começar, cada jogador recebe três cartas de potência, sorteadas entre ${POWER_IDS.length}, e escolhe um estilo de governo: imperial, militarista, socialismo de mercado, talassocracia e outros. Cada um muda o jeito de jogar. Só existe online.`}
              </p>
            </fieldset>
            <fieldset className="jogar-online">
              <legend>Jogar</legend>
              <div className="via">
                <button type="button" className="btn primario grande" onClick={() => onOnline({ kind: 'quick', mode }, profile())}>
                  <Glyph id="mundo" size={14} /> Jogar com qualquer pessoa
                </button>
                <span className="sub">Entra numa sala pública aberta deste modo, ou abre uma e espera alguém chegar.</span>
              </div>
              <div className="via">
                <button type="button" className="btn grande" onClick={() => onOnline({ kind: 'create', mode }, profile())}>
                  <Glyph id="chave" size={14} /> Criar sala privada
                </button>
                <span className="sub">Você recebe um código de 6 dígitos para passar aos amigos.</span>
              </div>
              <form className="via codigo" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) onOnline({ kind: 'join', code }, profile()); }}>
                <label className="campo">
                  Entrar com código
                  <input
                    className="nome codigo-input"
                    inputMode="numeric"
                    autoComplete="off"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    placeholder="000000"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  />
                </label>
                <button type="submit" className="btn grande" disabled={code.length !== 6}>Entrar</button>
              </form>
            </fieldset>
            <p className="sub">A conexão é direta entre os navegadores; a partida roda no navegador de quem cria a sala. Redes muito fechadas (algumas empresas e escolas) podem impedir a conexão.</p>
            {error ? <p className="aviso" role="alert">{error}</p> : null}
            <div className="acoes-menu">
              <button type="button" className="btn" onClick={() => setHelp(true)}>Como jogar</button>
            </div>
          </div>
        ) : (
          <form className="opcoes" onSubmit={(e) => { e.preventDefault(); onStart({ ...st, mode: paint ? 'paintwar' : 'classico', humanName: st.humanName.trim() || FACTION_NAMES[st.humanStyle], seed: Math.floor(Math.random() * 2 ** 31) }); }}>
            <fieldset>
              <legend>Modo</legend>
              <div className="segmentado" role="radiogroup" aria-label="Modo de jogo">
                <button type="button" role="radio" aria-checked={!paint} className={!paint ? 'on' : ''} onClick={() => set({ mode: 'classico' })}>Clássico</button>
                <button type="button" role="radio" aria-checked={paint} className={paint ? 'on' : ''} onClick={() => set({ mode: 'paintwar' })}>PaintWar</button>
              </div>
              <p className="sub mapa-texto">{paint ? PAINT_TEXT : 'Territórios inteiros, construções, disputas por setor de fronteira, comércio e diplomacia.'}</p>
            </fieldset>
            <fieldset>
              <legend>Mapa</legend>
              <MapPicker maps={maps} value={st.mapId} onChange={chooseMap} />
              {mapErr ? <p className="aviso">{mapErr}</p> : !maps.length ? <p className="sub">Carregando mapas…</p> : null}
              {chosen ? <p className="sub mapa-texto">{chosen.blurb} {paint ? 'No PaintWar as divisões do mapa são só referência.' : `Partidas de cerca de ${presetForMap(chosen.territories).timeLimitMin} min.`}{chosen.big ? ' Mapa enorme: pede um computador mais folgado e leva mais tempo para carregar.' : ''}</p> : null}
            </fieldset>
            {house}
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
              {paint ? (
                <>
                  <div className="campo">
                    <span id="rotulo-tribos">Tribos</span>
                    <span className="passo" role="group" aria-labelledby="rotulo-tribos">
                      <button type="button" className="btn mini" onClick={() => set({ tribes: Math.max(0, tribes - 2) })} aria-label="Menos tribos">−</button>
                      <strong aria-live="polite">{tribes}</strong>
                      <button type="button" className="btn mini" onClick={() => set({ tribes: Math.min(30, tribes + 2) })} aria-label="Mais tribos">+</button>
                    </span>
                  </div>
                  <label className="campo">
                    Meta de terra
                    <select value={st.paintGoal ?? PAINT.victory.goal} onChange={(e) => set({ paintGoal: Number(e.target.value) })}>
                      {PAINT_GOALS.map((v) => <option key={v} value={v}>{Math.round(v * 100)}% da terra</option>)}
                    </select>
                  </label>
                </>
              ) : (
                <label className="campo">
                  Meta de domínio
                  <select value={st.dominationShare} onChange={(e) => set({ dominationShare: Number(e.target.value) })}>
                    {SHARE_OPTIONS.map((v) => <option key={v} value={v}>{Math.round(v * 100)}% do mapa{chosen?.victoryShare === v ? ' (sugerida)' : ''}</option>)}
                  </select>
                </label>
              )}
              <label className="campo">
                Tempo limite
                <select value={st.timeLimitMin} onChange={(e) => set({ timeLimitMin: Number(e.target.value) })}>
                  {[0, 10, 15, 20, 25, 30, 45].map((v) => <option key={v} value={v}>{v ? `${v} min` : 'Sem limite'}</option>)}
                </select>
              </label>
              {paint ? (
                <p className="sub largo">{DIFF_TEXT[st.difficulty]} As tribos, em cinza, só crescem e se defendem.</p>
              ) : (
                <>
                  <label className="check">
                    <input type="checkbox" checked={st.allianceVictory} onChange={(e) => set({ allianceVictory: e.target.checked })} />
                    Aliados somam territórios para a vitória
                  </label>
                  <p className="sub largo">{DIFF_TEXT[st.difficulty]} Cada rival recebe um perfil: {Object.values(BOT_PROFILES).map((b) => b.label.toLowerCase()).join(', ')}.</p>
                </>
              )}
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
        Fronteiras e população: Natural Earth (domínio público), simplificadas para o jogo. Divisões e nomes servem à jogabilidade e não expressam posição política. Arquipélago, Mar Interior e Pangeia são fictícios. <a className="link" href="./sobre/">Sobre o jogo</a>
      </footer>
    </div>
  );
}
