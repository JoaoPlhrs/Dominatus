// Escolha do território inicial, fim de partida, pausa/ajustes e ajuda.
import { useState } from 'react';
import { useStore } from '../app/store';
import { RULES } from '../game/config/rules';
import { checkStart, suggestStart } from '../game/engine/create';
import { territoryIncome } from '../game/systems/formulas';
import { scoreboard } from '../game/systems/victory';
import { plural } from '../game/engine/core';
import { useGame, useTick } from './ctx';
import { clock, n0, n1, pct, pop } from './format';
import { Glyph, Swatch } from './Glyph';

export function SpawnOverlay() {
  useTick();
  const { game, ui, act, view } = useGame();
  const sel = useStore(ui, (u) => u.selected);
  if (game.state.phase !== 'spawn') return null;
  const valid = sel >= 0 && !checkStart(game, sel);
  const info = valid ? game.map.territories[sel] : null;
  const st = valid ? game.state.terr[sel] : null;
  const pick = () => {
    const t = suggestStart(game);
    ui.set({ selected: t });
    view.current?.focus(t);
  };
  return (
    <div className="spawn placa" role="dialog" aria-label="Escolha do território inicial">
      <h2>Escolha onde começar</h2>
      <p>Clique num território do mapa. Ele será sua capital. Os rivais escolhem depois, longe de você.</p>
      {info && st ? (
        <div className="spawn-info">
          <h3>{info.name}</h3>
          {info.country !== info.name ? <p className="sub">{info.country}</p> : null}
          <dl className="dados">
            <div><dt>População</dt><dd>{pop(st.pop)}</dd></div>
            <div><dt>Renda inicial</dt><dd>{n1(territoryIncome(game, sel).total)}/s</dd></div>
            <div><dt>Vizinhos</dt><dd>{game.map.links[sel].length}{game.map.links[sel].some((l) => l.sea) ? ' (alguns por mar)' : ''}</dd></div>
            <div><dt>Litoral</dt><dd>{info.coastal ? 'Sim: pode ter base naval' : 'Não'}</dd></div>
          </dl>
          <p className="sub">Territórios populosos rendem mais; muitos vizinhos dão espaço para crescer, mas também mais frentes a defender.</p>
        </div>
      ) : sel >= 0 ? <p className="sub aviso">{checkStart(game, sel)}</p> : null}
      <div className="linha">
        <button className="btn" onClick={pick}>Sugerir um território</button>
        <button className="btn primario grande" disabled={!valid} onClick={() => { const r = act({ type: 'choose_start', territory: sel }); if (r.ok) ui.set({ selected: -1 }); }}>
          Começar aqui
        </button>
      </div>
    </div>
  );
}

export function EndOverlay() {
  useTick();
  const { game, newMatch, toMenu, host } = useGame();
  const [watching, setWatching] = useState(false);
  const s = game.state;
  const me = s.human;
  const pl = me >= 0 ? s.players[me] : null;
  const ended = s.phase === 'ended';
  const out = pl?.eliminated && !ended;
  if (!ended && !out) return null;
  if (watching && !ended) return null;
  const won = ended && s.winner?.players.includes(me);
  const board = scoreboard(game);
  return (
    <div className="veu" role="dialog" aria-modal="true" aria-label="Fim de partida">
      <div className="fim placa">
        <p className="selo">{won ? 'Vitória' : ended ? 'Fim de partida' : 'Sua facção caiu'}</p>
        <h2>{ended ? s.winner?.reason : `${pl?.name} perdeu o último território aos ${clock(pl?.eliminatedAtS ?? 0)}.`}</h2>
        {pl ? (
          <dl className="dados linha-dados">
            <div><dt>Maior extensão</dt><dd>{plural(pl.stats.peakTerritories, 'território', 'territórios')}</dd></div>
            <div><dt>Conquistas</dt><dd>{pl.stats.won}</dd></div>
            <div><dt>Perdas</dt><dd>{pl.stats.lost}</dd></div>
            <div><dt>Construções</dt><dd>{pl.stats.built}</dd></div>
            <div><dt>Duração</dt><dd>{clock(s.timeS)}</dd></div>
          </dl>
        ) : null}
        <table className="placar">
          <thead><tr><th>Facção</th><th>Territórios</th><th>Renda/s</th><th>Pontos</th></tr></thead>
          <tbody>
            {board.map((r) => {
              const p = s.players[r.player];
              return (
                <tr key={r.player} className={r.player === me ? 'eu' : ''}>
                  <td><Swatch style={p.style} size={12} /> {p.name}{p.eliminated ? ' (eliminada)' : ''}</td>
                  <td>{r.territories} <small>({pct(r.share)})</small></td>
                  <td>{n0(r.income)}</td>
                  <td>{n1(r.score)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="sub">Pontos: participação em territórios (peso {RULES.victory.scoreWeights.territory}), renda ({RULES.victory.scoreWeights.economy}), população ({RULES.victory.scoreWeights.population}) e estabilidade ({RULES.victory.scoreWeights.stability}).</p>
        <div className="linha fim">
          {out ? <button className="btn" onClick={() => { setWatching(true); host.setPaused(false); }}>Continuar assistindo</button> : null}
          <button className="btn" onClick={toMenu}>Voltar ao menu</button>
          <button className="btn primario grande" onClick={newMatch}>Nova partida</button>
        </div>
      </div>
    </div>
  );
}

export function PauseMenu() {
  useTick();
  const { ui, prefs, host, toMenu, newMatch, game, act } = useGame();
  const open = useStore(ui, (u) => u.panel === 'menu');
  const p = useStore(prefs, (x) => x);
  const [confirm, setConfirm] = useState<'menu' | 'nova' | null>(null);
  if (!open || game.state.phase === 'ended') return null;
  const me = game.state.human;
  const pl = me >= 0 ? game.state.players[me] : null;
  return (
    <div className="veu" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="janela-menu placa">
        <div className="titulo-linha">
          <h2>Partida em {game.map.name}</h2>
          <button className="btn icon fechar" onClick={() => ui.set({ panel: 'none' })} aria-label="Fechar (Esc)"><Glyph id="fechar" size={12} /></button>
        </div>
        <div className="linha">
          <button className="btn primario" onClick={() => { host.setPaused(false); ui.set({ panel: 'none' }); }}>Continuar</button>
          <button className="btn" onClick={() => ui.set({ panel: 'help' })}>Como jogar</button>
        </div>
        <fieldset className="ajustes">
          <legend>Ajustes</legend>
          <label><input type="checkbox" checked={p.reducedMotion} onChange={(e) => prefs.set({ reducedMotion: e.target.checked })} /> Reduzir movimento (sem animações de troca e pulsos)</label>
          <label><input type="checkbox" checked={p.showLabels} onChange={(e) => prefs.set({ showLabels: e.target.checked })} /> Mostrar nomes no mapa</label>
          <label><input type="checkbox" checked={p.sound} onChange={(e) => prefs.set({ sound: e.target.checked })} /> Sons</label>
          <label className="faixa">Volume <input type="range" min={0} max={1} step={0.05} value={p.volume} onChange={(e) => prefs.set({ volume: Number(e.target.value) })} disabled={!p.sound} /></label>
          {pl ? (
            <label className="faixa">Resposta automática <input type="range" min={0} max={80} step={5} value={Math.round(pl.autoDefense * 100)} onChange={(e) => act({ type: 'auto_defense', share: Number(e.target.value) / 100 })} /> {pct(pl.autoDefense)}</label>
          ) : null}
        </fieldset>
        <p className="sub">Atalhos: Espaço pausa; 1, 2, 3 mudam a velocidade; setas movem o mapa; + e − dão zoom; H volta à capital; 0 mostra o mapa inteiro; D abre a diplomacia; C a crônica; / busca; Esc fecha.</p>
        {confirm ? (
          <div className="confirmar" role="alertdialog">
            <p>{confirm === 'menu' ? 'Sair desta partida e voltar ao menu? O progresso desta partida se perde.' : 'Começar uma nova partida com as mesmas opções? O progresso desta partida se perde.'}</p>
            <div className="linha">
              <button className="btn" onClick={() => setConfirm(null)}>Ficar</button>
              <button className="btn perigo" onClick={confirm === 'menu' ? toMenu : newMatch}>{confirm === 'menu' ? 'Sair' : 'Recomeçar'}</button>
            </div>
          </div>
        ) : (
          <div className="linha">
            <button className="btn" onClick={() => setConfirm('nova')}>Recomeçar</button>
            <button className="btn perigo" onClick={() => setConfirm('menu')}>Sair para o menu</button>
          </div>
        )}
      </div>
    </div>
  );
}

export function HelpContent() {
  return (
    <div className="ajuda">
      <section>
        <h3>O objetivo</h3>
        <p>Controle a fração do mapa definida na partida e mantenha por {RULES.victory.holdS} segundos, elimine os rivais ou tenha mais pontos quando o tempo acabar.</p>
      </section>
      <section>
        <h3>Recursos</h3>
        <p><Glyph id="tesouro" size={13} /> <strong>Tesouro</strong> paga obras, disputas e envios. Vem da renda dos territórios e do comércio, menos manutenção e administração.</p>
        <p><Glyph id="reserva" size={13} /> <strong>Reserva</strong> é a capacidade abstrata de disputar e defender. Regenera com população e estabilidade, até um limite.</p>
        <p><Glyph id="estabilidade" size={13} /> <strong>Estabilidade</strong> multiplica renda e reserva. Cai depois de conquistas e durante disputas.</p>
        <p><Glyph id="populacao" size={13} /> <strong>População</strong> e <Glyph id="infra" size={13} /> <strong>infraestrutura</strong> crescem com o tempo e com construções.</p>
      </section>
      <section>
        <h3>Disputar um território</h3>
        <p>Selecione um vizinho e use “Planejar disputa”. Escolha o setor da fronteira (o terreno muda a resistência), quanto da reserva comprometer e veja o risco antes de confirmar. A reserva viaja até o setor; o defensor é avisado e pode responder. Depois, os dois lados perdem força no mesmo ritmo: quem tiver mais, vence.</p>
      </section>
      <section>
        <h3>Construções</h3>
        <p>Centros urbanos e comerciais rendem; bases terrestres aumentam a reserva e servem de ponto de mobilização; a base naval libera travessias marítimas; a base aérea encurta deslocamentos; a defesa urbana aumenta a resistência. Cada território aceita até três tipos.</p>
      </section>
      <section>
        <h3>Diplomacia</h3>
        <p>Alianças abrem passagem e impedem disputas entre os aliados. Tratados de não agressão têm prazo. Romper uma aliança custa reputação e abre uma janela sem disputas.</p>
      </section>
    </div>
  );
}

export function HelpOverlay() {
  const { ui } = useGame();
  const open = useStore(ui, (u) => u.panel === 'help');
  if (!open) return null;
  return (
    <div className="veu" role="dialog" aria-modal="true" aria-label="Como jogar">
      <div className="janela-menu placa largo">
        <div className="titulo-linha">
          <h2>Como jogar</h2>
          <button className="btn icon fechar" onClick={() => ui.set({ panel: 'none' })} aria-label="Fechar (Esc)"><Glyph id="fechar" size={12} /></button>
        </div>
        <HelpContent />
      </div>
    </div>
  );
}

export function Legend() {
  const { game } = useGame();
  const s = game.state;
  return (
    <div className="legenda" aria-label="Facções">
      {s.players.map((p, i) => (
        <span key={i} className={p.eliminated ? 'fora' : ''} title={p.name}>
          <Swatch style={p.style} size={12} /> {i === s.human ? 'Você' : p.name}
        </span>
      ))}
    </div>
  );
}
