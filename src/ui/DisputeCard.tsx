// Cartão de uma disputa em andamento, com as respostas possíveis para quem
// participa (defensor, atacante ou aliado).
import { RULES } from '../game/config/rules';
import { alliesOf, relation, type Game } from '../game/engine/core';
import { sectorName } from '../game/map/graph';
import type { DisputeState } from '../game/state/types';
import { previewInvest, previewRespond } from '../game/systems/disputes';
import { checkProposal } from '../game/systems/diplomacy';
import { useGame } from './ctx';
import { n0, secs } from './format';
import { Glyph, Swatch } from './Glyph';

function sideName(game: Game, p: number): string {
  if (p < 0) return 'Neutros';
  return p === game.state.human ? 'Você' : game.state.players[p].name;
}

export function DisputeCard({ d, compact = false }: { d: DisputeState; compact?: boolean }) {
  const { game, act, view, ui, toast } = useGame();
  const s = game.state;
  const me = s.human;
  const t = d.target;
  const tName = game.map.territories[t].name;
  const sec = game.map.sectorById.get(d.sectorId);
  const now = s.timeS;
  const role = d.defender === me ? 'defesa' : d.attacker === me ? 'ataque' : relation(s, me, d.defender) === 'ally' || relation(s, me, d.attacker) === 'ally' ? 'aliado' : 'fora';
  const att = s.players[d.attacker];
  const pendA = d.pending.filter((a) => a.side === 'attack').reduce((x, a) => x + a.amount, 0);
  const pendD = d.pending.filter((a) => a.side === 'defense').reduce((x, a) => x + a.amount, 0);
  const pl = me >= 0 ? s.players[me] : null;

  let status: string;
  let k = 0.5;
  if (d.status === 'preparing') {
    status = `Começa em ${secs(d.prepEndS - now)}. Força a caminho: ${n0(d.committed)} × ${d.attackMult.toFixed(2)}.`;
  } else {
    const a = Math.max(0, d.attack), b = Math.max(0, d.defense);
    k = a + b > 0 ? a / (a + b) : 0.5;
    const left = Math.min(a, b) / Math.max(0.01, d.rate);
    status = `Força ${n0(a)} contra resistência ${n0(b)}. Decide em cerca de ${secs(left)}.`;
  }

  const send = (amount: number) => {
    const r = act({ type: 'respond', disputeId: d.id, amount: Math.floor(amount) });
    if (r.ok) toast(`${n0(amount)} de reserva a caminho de ${tName}.`, 'info');
  };
  const presets = pl ? [0.25, 0.5, 1].map((f) => Math.floor(pl.reserve * f * (role === 'aliado' ? RULES.diplomacy.supportMaxShare : 1))) : [];
  const rp = pl ? previewRespond(game, me, d.id, Math.max(1, presets[1] ?? 1)) : null;

  const allies = me >= 0 ? alliesOf(s, me).filter((a) => a !== d.attacker && a !== d.defender) : [];
  const other = role === 'defesa' ? d.attacker : d.defender;

  return (
    <article className={`disputa ${role} ${compact ? 'compact' : ''}`} aria-label={`Disputa por ${tName}`}>
      <header>
        <Swatch style={att.style} size={14} />
        <strong>{sideName(game, d.attacker)}</strong>
        <span className="contra">disputa</span>
        <button className="link" onClick={() => { view.current?.focus(t); ui.set({ selected: t }); }}>{tName}</button>
        {d.defender >= 0 ? <span className="dono">de {sideName(game, d.defender)}</span> : null}
      </header>
      <div className="barra-disputa" role="img" aria-label={d.status === 'active' ? `Força ${Math.round(k * 100)}% contra ${Math.round((1 - k) * 100)}%` : 'Em preparação'}>
        {d.status === 'active' ? (
          <>
            <span style={{ width: `${k * 100}%`, background: `var(--f${att.style})` }} />
            <span style={{ width: `${(1 - k) * 100}%`, background: d.defender >= 0 ? `var(--f${s.players[d.defender].style})` : 'var(--pedra)' }} />
          </>
        ) : (
          <span className="prep" style={{ width: `${Math.min(100, Math.max(0, (1 - (d.prepEndS - now) / Math.max(0.1, d.prepEndS - d.startS)) * 100))}%` }} />
        )}
      </div>
      <p className="status">{status}</p>
      {sec && !compact ? <p className="sub">{sectorName(game.map, sec, t)}{pendA || pendD ? `. A caminho: ${pendA ? `${n0(pendA)} para o ataque` : ''}${pendA && pendD ? ', ' : ''}${pendD ? `${n0(pendD)} para a defesa` : ''}.` : '.'}</p> : null}
      {pl && role !== 'fora' && !compact ? (
        <div className="acoes">
          <div className="linha">
            <span className="rotulo">{role === 'defesa' ? 'Responder com reserva' : role === 'ataque' ? 'Reforçar' : 'Apoiar'}</span>
            {presets.map((v, i) => (
              <button key={i} className="btn mini" disabled={v < 1} onClick={() => send(v)} title={rp?.ok ? `Chega em ${secs(rp.seconds)}` : rp?.reason}>
                {i === 2 ? `Tudo (${n0(v)})` : n0(v)}
              </button>
            ))}
          </div>
          {rp && rp.plan ? <p className="sub">{rp.seconds < 1 ? 'Reforços chegam na hora.' : `Reforços chegam em ${secs(rp.seconds)}${rp.plan.mode === 'air' ? ' pela base aérea' : ''}.`}</p> : rp ? <p className="sub aviso">{rp.reason}</p> : null}
          {role === 'defesa' ? (
            <div className="linha">
              <span className="rotulo">Investir em estabilidade</span>
              {[100, 250].map((v) => {
                const ip = previewInvest(game, me, t, v);
                return (
                  <button key={v} className="btn mini" disabled={!ip.ok} title={ip.ok ? `+${n0(ip.stabilityGain)} de estabilidade, +${n0(ip.defenseGain)} de resistência` : ip.reason} onClick={() => act({ type: 'invest_stability', territory: t, amount: v })}>
                    {n0(v)}
                  </button>
                );
              })}
            </div>
          ) : null}
          <div className="linha">
            {role === 'ataque' ? (
              <button className="btn mini perigo" onClick={() => act({ type: 'retreat', disputeId: d.id })} title={d.status === 'preparing' ? 'A reserva volta inteira.' : `Volta ${Math.round(RULES.dispute.retreatReturn * 100)}% da força restante.`}>
                Recuar
              </button>
            ) : null}
            {other >= 0 && (role === 'defesa' || role === 'ataque') ? (() => {
              const why = checkProposal(game, me, other, 'truce', { disputeId: d.id });
              return (
                <button className="btn mini" disabled={!!why} title={why || `Se aceita: a disputa acaba e ninguém disputa o outro por ${RULES.diplomacy.truceNapS} s.`} onClick={() => { const r = act({ type: 'propose', to: other, kind: 'truce', disputeId: d.id }); if (r.ok) toast('Trégua proposta.', 'info'); }}>
                  <Glyph id="tregua" size={12} /> Propor trégua
                </button>
              );
            })() : null}
            {role === 'defesa' && allies.length ? allies.map((a) => {
              const need = Math.max(10, Math.ceil(d.status === 'active' ? (d.attack - d.defense) / d.defenseMult : d.committed));
              const why = checkProposal(game, me, a, 'support_request', { disputeId: d.id, amount: need });
              return (
                <button key={a} className="btn mini" disabled={!!why} title={why || `Pede ${n0(need)} de reserva a ${s.players[a].name}.`} onClick={() => { const r = act({ type: 'propose', to: a, kind: 'support_request', amount: need, disputeId: d.id }); if (r.ok) toast(`Pedido de apoio enviado a ${s.players[a].name}.`, 'info'); }}>
                  Pedir apoio a {s.players[a].name}
                </button>
              );
            }) : null}
          </div>
        </div>
      ) : null}
    </article>
  );
}
