// Sala online: procura, código para os amigos, jogadores, ajustes do
// anfitrião e a escolha das cartas de potência (Ascensão).
import { useEffect, useState } from 'react';
import { loadIndex } from '../app/maps';
import { useStore } from '../app/store';
import { DIFFICULTY, type Difficulty } from '../game/config/bots';
import { FACTION_STYLES } from '../game/config/factions';
import { POWER_IDS } from '../game/config/powers';
import { presetForMap } from '../game/config/rules';
import type { MapIndexEntry } from '../game/map/types';
import { MAX_HUMANS, type OnlineSession } from '../net/session';
import { Backdrop } from './Backdrop';
import { Glyph, Swatch } from './Glyph';
import { MapPicker } from './MapPicker';
import { PowerCard } from './Powers';

function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

import { PAINT } from '../game/paint/rules';
import { DEFAULT_TRIBES } from '../game/paint/setup';

const MODE_NAME = { classico: 'Clássico', ascensao: 'Ascensão', paintwar: 'PaintWar' } as const;

export function OnlineRoom({ session, reducedMotion, onLeave }: { session: OnlineSession; reducedMotion: boolean; onLeave: () => void }) {
  const v = useStore(session.view, (x) => x);
  const [maps, setMaps] = useState<MapIndexEntry[]>([]);
  const [copied, setCopied] = useState(false);
  const now = useNow(v.stage === 'draft' || v.countdownEndsAt > 0);

  useEffect(() => {
    loadIndex().then(setMaps).catch(() => {});
  }, []);

  const isHost = v.role === 'host';
  const c = v.config;
  const chosen = maps.find((m) => m.id === c.mapId);
  const copy = () => {
    void navigator.clipboard?.writeText(v.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }).catch(() => {});
  };
  const factions = FACTION_STYLES.length;
  const botsMax = factions - v.members.length;
  const bots = Math.min(c.bots, botsMax);

  let content;
  if (v.stage === 'error') {
    content = (
      <div className="sala-estado" role="alert">
        <h2>Não foi possível entrar</h2>
        <p>{v.error}</p>
        <div className="acoes-menu">
          <button className="btn primario grande" onClick={onLeave}>Voltar ao menu</button>
        </div>
      </div>
    );
  } else if (v.stage === 'searching' || v.stage === 'connecting' || v.stage === 'launching' || v.stage === 'idle' || v.stage === 'game') {
    content = (
      <div className="sala-estado" role="status" aria-live="polite">
        <div className="tesselas-espera" aria-hidden><i /><i /><i /><i /></div>
        <h2>{v.stage === 'searching' ? 'Procurando partida' : v.stage === 'launching' || v.stage === 'game' ? 'A partida vai começar' : 'Conectando'}</h2>
        <p>{v.status || 'Abrindo a conexão…'}</p>
        {v.stage === 'searching' ? <p className="sub">Modo {MODE_NAME[c.mode]}. Se ninguém estiver procurando agora, uma sala pública nova é aberta para você esperar.</p> : null}
        <div className="acoes-menu">
          <button className="btn" onClick={onLeave}>Cancelar</button>
        </div>
      </div>
    );
  } else if (v.stage === 'draft') {
    const left = Math.max(0, Math.ceil((v.draftEndsAt - now) / 1000));
    const waiting = v.members.filter((m) => !m.picked).map((m) => m.name);
    content = (
      <div className="escolha">
        <div className="titulo-linha">
          <div>
            <h2>Escolha sua potência</h2>
            <p className="sub">Três cartas entre {POWER_IDS.length}. A escolha vale a partida inteira e os outros jogadores verão qual foi. Sem escolha em {left} s, fica a primeira carta.</p>
          </div>
          <span className="relogio" aria-label={`${left} segundos`}>{left}</span>
        </div>
        <div className="cartas">
          {v.hand.map((id) => (
            <PowerCard key={id} id={id} chosen={v.pick === id} onPick={() => session.pickCard(id)} disabled={!!v.pick && v.pick !== id} />
          ))}
        </div>
        <p className="sub">{v.pick ? (waiting.length ? `Esperando: ${waiting.join(', ')}.` : 'Todos escolheram.') : 'Clique numa carta para escolher.'}</p>
      </div>
    );
  } else {
    const countdown = v.countdownEndsAt ? Math.max(0, Math.ceil((v.countdownEndsAt - now) / 1000)) : 0;
    content = (
      <div className="opcoes sala">
        <section className="sala-codigo">
          <span className="sub">{c.isPublic ? 'Sala pública' : 'Código da sala'}</span>
          <div className="digitos" aria-label={`Código ${v.code.split('').join(' ')}`}>
            {v.code.split('').map((d, i) => <span key={i} className={i === 3 ? 'pausa' : ''}>{d}</span>)}
          </div>
          {c.isPublic ? (
            <p className="sub">Quem procurar uma partida de {MODE_NAME[c.mode]} entra aqui. {countdown ? `Começa sozinha em ${countdown} s.` : 'A contagem começa quando chegar o segundo jogador.'}</p>
          ) : (
            <p className="sub">
              Passe o código aos amigos: eles abrem o jogo, vão em Online e usam “Entrar com código”.{' '}
              <button type="button" className="link mini" onClick={copy}>{copied ? 'Código copiado' : 'Copiar código'}</button>
            </p>
          )}
        </section>
        <fieldset>
          <legend>Jogadores ({v.members.length} de {MAX_HUMANS})</legend>
          <ul className="jogadores">
            {v.members.map((m) => (
              <li key={m.id}>
                <Swatch style={m.style} size={18} />
                <span>{m.name}</span>
                {m.id === v.hostId ? <span className="chip">anfitrião</span> : null}
                {m.id === v.selfId ? <span className="chip">você</span> : null}
              </li>
            ))}
          </ul>
          <p className="sub">{bots > 0 ? `${bots} ${bots === 1 ? 'bot completa' : 'bots completam'} a partida.` : 'Sem bots nesta partida.'} Cores repetidas são trocadas na hora de começar.</p>
        </fieldset>
        <fieldset className="grade">
          <legend>Partida</legend>
          <div className="campo largo">
            <span>Mapa</span>
            {isHost ? (
              <MapPicker
                maps={maps}
                value={c.mapId}
                onChange={(m) => {
                  const pr = presetForMap(m.territories);
                  session.updateConfig({ mapId: m.id, bots: Math.max(0, pr.bots - 1), timeLimitMin: pr.timeLimitMin, dominationShare: m.victoryShare ?? c.dominationShare });
                }}
              />
            ) : <strong>{chosen?.name ?? c.mapId}</strong>}
            {chosen ? <span className="sub">{chosen.blurb}</span> : null}
          </div>
          <div className="campo">
            <span id="rotulo-modo">Modo</span>
            {isHost && !c.isPublic ? (
              <div className="segmentado" role="radiogroup" aria-labelledby="rotulo-modo">
                {(['classico', 'ascensao', 'paintwar'] as const).map((m) => (
                  <button type="button" key={m} role="radio" aria-checked={c.mode === m} className={c.mode === m ? 'on' : ''} onClick={() => session.updateConfig({ mode: m })}>{MODE_NAME[m]}</button>
                ))}
              </div>
            ) : <strong>{MODE_NAME[c.mode]}</strong>}
          </div>
          <div className="campo">
            <span id="rotulo-bots">Bots</span>
            {isHost ? (
              <span className="passo" role="group" aria-labelledby="rotulo-bots">
                <button type="button" className="btn mini" onClick={() => session.updateConfig({ bots: Math.max(0, bots - 1) })} aria-label="Menos bots">−</button>
                <strong aria-live="polite">{bots}</strong>
                <button type="button" className="btn mini" onClick={() => session.updateConfig({ bots: Math.min(botsMax, bots + 1) })} aria-label="Mais bots">+</button>
              </span>
            ) : <strong>{bots}</strong>}
          </div>
          <div className="campo">
            <span id="rotulo-dif-on">Dificuldade dos bots</span>
            {isHost ? (
              <div className="segmentado" role="radiogroup" aria-labelledby="rotulo-dif-on">
                {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
                  <button type="button" key={d} role="radio" aria-checked={c.difficulty === d} className={c.difficulty === d ? 'on' : ''} onClick={() => session.updateConfig({ difficulty: d })}>{DIFFICULTY[d].label}</button>
                ))}
              </div>
            ) : <strong>{DIFFICULTY[c.difficulty].label}</strong>}
          </div>
          <label className="campo">
            Tempo limite
            {isHost ? (
              <select value={c.timeLimitMin} onChange={(e) => session.updateConfig({ timeLimitMin: Number(e.target.value) })}>
                {[10, 15, 20, 25, 30, 45].map((m) => <option key={m} value={m}>{m} min</option>)}
              </select>
            ) : <strong>{c.timeLimitMin} min</strong>}
          </label>
          <div className="campo">
            <span>{c.mode === 'paintwar' ? 'Meta de terra' : 'Meta de domínio'}</span>
            <strong>{c.mode === 'paintwar' ? `${Math.round(PAINT.victory.goal * 100)}% da terra, com ${DEFAULT_TRIBES} tribos` : `${Math.round(c.dominationShare * 100)}% do mapa`}</strong>
          </div>
        </fieldset>
        <div className="acoes-menu">
          <button type="button" className="btn" onClick={onLeave}>Sair da sala</button>
          {isHost ? (
            <button type="button" className="btn primario grande" onClick={() => session.startMatch()}>
              <Glyph id="play" size={13} /> {c.mode === 'ascensao' ? 'Distribuir as cartas' : 'Começar partida'}
            </button>
          ) : (
            <span className="sub espera">Aguardando o anfitrião começar.</span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="menu">
      <Backdrop mapId={c.mapId} reducedMotion={reducedMotion} />
      <main className={`menu-placa placa ${v.stage === 'draft' ? 'larga' : ''}`}>
        <header className="logo compacto">
          <h1>Dominatus</h1>
          <p>Online, modo {MODE_NAME[c.mode]}.</p>
        </header>
        {content}
      </main>
    </div>
  );
}
