// Coluna direita: disputas em que você participa, propostas e o que está em
// trânsito. Só aparece quando há algo.
import { useGame, useTick } from './ctx';
import { DisputeCard } from './DisputeCard';
import { n0, secs } from './format';
import { Glyph, Swatch } from './Glyph';
import { PROPOSAL_LABEL } from '../game/systems/diplomacy';
import { relation } from '../game/engine/core';

const KIND: Record<string, string> = {
  reserve: 'Reforço',
  funds: 'Fundos',
  ally_funds: 'Tesouro para aliado',
  support: 'Apoio',
  mobilize: 'Mobilização',
};

export function SidePanel() {
  useTick();
  const { game, act, view, ui } = useGame();
  const s = game.state;
  const me = s.human;
  if (me < 0 || s.phase === 'spawn') return null;
  const disputes = s.disputes.filter(
    (d) => (d.status === 'active' || d.status === 'preparing') &&
      (d.attacker === me || d.defender === me || d.supporters.includes(me) ||
        (d.defender >= 0 && relation(s, me, d.defender) === 'ally') || relation(s, me, d.attacker) === 'ally'),
  );
  disputes.sort((a, b) => (b.defender === me ? 1 : 0) - (a.defender === me ? 1 : 0));
  const incoming = s.proposals.filter((p) => p.to === me);
  const outgoing = s.proposals.filter((p) => p.from === me);
  const transfers = s.transfers.filter((t) => t.owner === me && t.status === 'moving' && t.kind !== 'mobilize');
  if (!disputes.length && !incoming.length && !outgoing.length && !transfers.length) return null;

  return (
    <aside className="painel dir" aria-label="Acontecimentos em andamento">
      {incoming.length ? (
        <section className="placa bloco">
          <h3>Propostas para você</h3>
          {incoming.map((p) => {
            const from = s.players[p.from];
            const extra = p.kind === 'nap' ? ` por ${Math.round(p.durationS / 60)} min` : p.kind === 'funds_request' ? ` de ${n0(p.amount)}` : p.kind === 'support_request' ? ` de ${n0(p.amount)} de reserva` : '';
            return (
              <div key={p.id} className="proposta">
                <p><Swatch style={from.style} size={13} /> <strong>{from.name}</strong> propõe {PROPOSAL_LABEL[p.kind]}{extra}.</p>
                <p className="sub">Expira em {secs(p.expiresS - s.timeS)}.</p>
                <div className="linha">
                  <button className="btn mini primario" onClick={() => act({ type: 'answer', proposalId: p.id, accept: true })}>Aceitar</button>
                  <button className="btn mini" onClick={() => act({ type: 'answer', proposalId: p.id, accept: false })}>Recusar</button>
                </div>
              </div>
            );
          })}
        </section>
      ) : null}
      {disputes.length ? (
        <section className="placa bloco">
          <h3>Disputas</h3>
          {disputes.map((d) => <DisputeCard key={d.id} d={d} />)}
        </section>
      ) : null}
      {outgoing.length ? (
        <section className="placa bloco">
          <h3>Aguardando resposta</h3>
          {outgoing.map((p) => (
            <p key={p.id} className="sub">{PROPOSAL_LABEL[p.kind][0].toUpperCase() + PROPOSAL_LABEL[p.kind].slice(1)} para {s.players[p.to].name}, expira em {secs(p.expiresS - s.timeS)}.</p>
          ))}
        </section>
      ) : null}
      {transfers.length ? (
        <section className="placa bloco">
          <h3>Em trânsito</h3>
          {transfers.map((tr) => (
            <button key={tr.id} className="transito" onClick={() => { view.current?.focus(tr.to); ui.set({ selected: tr.to }); }}>
              <Glyph id={tr.kind === 'funds' || tr.kind === 'ally_funds' ? 'tesouro' : 'reserva'} size={13} />
              <span>{KIND[tr.kind]} de {n0(tr.amount)} para {tr.kind === 'ally_funds' ? s.players[tr.recipient].name : game.map.territories[tr.to].name}</span>
              <span className="sub">{secs(tr.arriveS - s.timeS)}</span>
            </button>
          ))}
        </section>
      ) : null}
    </aside>
  );
}
