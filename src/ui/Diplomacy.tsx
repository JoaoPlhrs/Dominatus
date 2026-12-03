// Diplomacia: facções, relações, propostas, alianças e tesouro entre
// aliados. Cada ação mostra o motivo quando não pode ser feita.
import { useState } from 'react';
import { BOT_PROFILES } from '../game/config/bots';
import { RULES } from '../game/config/rules';
import { allianceBetween, alliesOf, countOwned, plural, relation, treatyBetween } from '../game/engine/core';
import { checkProposal, maxAllies, previewAllyFunds } from '../game/systems/diplomacy';
import { routesOf, tradeSlots } from '../game/systems/trade';
import { useGame, useTick } from './ctx';
import { n0, pct, secs, signed } from './format';
import { Glyph, Swatch } from './Glyph';
import { POWERS } from '../game/config/powers';

export function Diplomacy() {
  useTick();
  const { game, act, ui, toast, view } = useGame();
  const s = game.state;
  const me = s.human;
  const [amount, setAmount] = useState(100);
  if (me < 0) return null;
  const total = game.map.playable.length;
  const rows = s.players.map((p, i) => ({ p, i, n: countOwned(game, i) })).filter((r) => r.i !== me).sort((a, b) => b.n - a.n);
  const myRoutes = routesOf(game, me);

  const propose = (to: number, kind: 'alliance' | 'nap' | 'funds_request', extra: { durationS?: number; amount?: number } = {}) => {
    const r = act({ type: 'propose', to, kind, ...extra });
    if (r.ok) toast(`Proposta enviada a ${s.players[to].name}.`, 'info');
  };

  return (
    <div className="janela placa diplomacia" role="dialog" aria-label="Diplomacia">
      <div className="titulo-linha">
        <h2>Diplomacia</h2>
        <button className="btn icon fechar" onClick={() => ui.set({ panel: 'none' })} aria-label="Fechar (Esc)"><Glyph id="fechar" size={12} /></button>
      </div>
      <p className="sub">
        Alianças: {alliesOf(s, me).length} de {maxAllies(game, me)}. Aliados atravessam os territórios um do outro, não podem se disputar e
        {s.settings.allianceVictory ? ' somam territórios para a vitória.' : ' não somam territórios para a vitória nesta partida.'} Encerrar uma aliança abre {RULES.diplomacy.exitWindowS} s sem disputas entre os dois e custa {Math.abs(RULES.diplomacy.breakReputation)} de reputação.
      </p>
      <div className="faccoes">
        {rows.map(({ p, i, n }) => {
          const rel = relation(s, me, i);
          const al = allianceBetween(s, me, i);
          const tr = treatyBetween(s, me, i);
          const whyAl = checkProposal(game, me, i, 'alliance');
          const whyNap = checkProposal(game, me, i, 'nap', { durationS: RULES.diplomacy.napDurationsS[0] });
          const fp = previewAllyFunds(game, me, i, amount);
          const whyReq = checkProposal(game, me, i, 'funds_request', { amount });
          return (
            <div key={i} className={`faccao ${p.eliminated ? 'fora' : ''}`}>
              <div className="faccao-cab">
                <Swatch style={p.style} size={18} />
                <div>
                  <strong>{p.name}</strong>
                  <span className="sub">
                    {p.eliminated ? 'Eliminada' : `${plural(n, 'território', 'territórios')} (${pct(n / total)})`}
                    {p.isBot ? '' : '. Jogador'}
                    {p.profile ? `. Perfil ${BOT_PROFILES[p.profile].label.toLowerCase()}` : ''}
                    {p.power ? `. ${POWERS[p.power.id].name}` : ''}
                    {p.reputation < 0 ? `. Reputação ${n0(p.reputation)}` : ''}
                  </span>
                </div>
                <span className={`chip rel-${rel}`}>
                  {rel === 'ally' ? 'Aliado' : rel === 'leaving' ? `Saindo (${secs((al?.endsS ?? 0) - s.timeS)})` : rel === 'nap' ? `Não agressão (${secs((tr?.endS ?? 0) - s.timeS)})` : rel === 'truce' ? `Trégua (${secs((tr?.endS ?? 0) - s.timeS)})` : 'Sem acordo'}
                </span>
              </div>
              {!p.eliminated ? (
                <div className="linha">
                  {rel === 'ally' && al ? (
                    <>
                      <button className="btn mini" onClick={() => act({ type: 'toggle_vision', allianceId: al.id })}>
                        <Glyph id="olho" size={12} /> {al.sharedVision ? 'Fechar visão' : 'Abrir visão'}
                      </button>
                      <button className="btn mini" disabled={!fp.ok} title={fp.ok ? `Chega em ${secs(fp.seconds)}` : fp.reason} onClick={() => act({ type: 'ally_funds', to: i, amount })}>
                        Enviar {n0(amount)}
                      </button>
                      <button className="btn mini" disabled={!!whyReq} title={whyReq} onClick={() => propose(i, 'funds_request', { amount })}>
                        Pedir {n0(amount)}
                      </button>
                      <button className="btn mini perigo" onClick={() => act({ type: 'end_alliance', allianceId: al.id })}>Encerrar aliança</button>
                    </>
                  ) : (
                    <>
                      <button className="btn mini" disabled={!!whyAl} title={whyAl || 'Propor aliança'} onClick={() => propose(i, 'alliance')}>
                        <Glyph id="alianca" size={12} /> Propor aliança
                      </button>
                      {RULES.diplomacy.napDurationsS.map((d) => (
                        <button key={d} className="btn mini" disabled={!!whyNap} title={whyNap || `Ninguém disputa o outro por ${d / 60} min`} onClick={() => propose(i, 'nap', { durationS: d })}>
                          Não agressão {d / 60} min
                        </button>
                      ))}
                    </>
                  )}
                  <button className="link mini" onClick={() => { if (p.capital >= 0) { view.current?.focus(p.capital); ui.set({ selected: p.capital, panel: 'none' }); } }}>Ver no mapa</button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="linha">
        <label htmlFor="dip-valor">Valor para envios e pedidos de tesouro</label>
        <input id="dip-valor" type="number" min={1} step={10} value={amount} onChange={(e) => setAmount(Math.max(1, Number(e.target.value) || 1))} />
        <span className="sub">Até {pct(RULES.diplomacy.fundsTransferMaxShare)} do tesouro por envio, um envio a cada {RULES.diplomacy.fundsTransferCooldownS} s.</span>
      </div>
      <h3>Suas rotas comerciais</h3>
      <p className="sub">{myRoutes.length} de {plural(tradeSlots(game, me), 'vaga', 'vagas')} em uso. Abra rotas pelo painel de um entreposto (aba Logística).</p>
      {myRoutes.map((r) => (
        <div key={r.id} className="rota-item">
          <span>{game.map.territories[r.a].name} e {game.map.territories[r.b].name}</span>
          <span className={r.status === 'active' ? 'bom' : 'ruim'}>{r.status === 'active' ? `${signed(r.value)}/s` : r.blockedReason}</span>
          <button className="link mini" onClick={() => act({ type: 'trade_remove', routeId: r.id })}>Encerrar</button>
        </div>
      ))}
    </div>
  );
}
