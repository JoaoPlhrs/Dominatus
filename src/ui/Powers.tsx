// Cartas de potência (modo Ascensão): brasão em tesselas, carta completa
// para a escolha e a barra do decreto durante a partida.
import { useState } from 'react';
import { useStore } from '../app/store';
import { POWERS, POWER_RULES, type PowerId } from '../game/config/powers';
import { relation } from '../game/engine/core';
import { effectUntil, previewPower } from '../game/systems/powers';
import { useGame, useHud, useTick } from './ctx';
import { Glyph } from './Glyph';

export function Emblem({ id, size = 40 }: { id: PowerId; size?: number }) {
  const rows = POWERS[id].emblem;
  return (
    <svg className="brasao" width={size} height={size} viewBox="-0.5 -0.5 8 8" aria-hidden>
      <rect x={-0.5} y={-0.5} width={8} height={8} fill="#1c1713" />
      {rows.flatMap((row, y) =>
        [...row].map((c, x) =>
          c === '.' ? null : <rect key={`${x}-${y}`} x={x + 0.08} y={y + 0.08} width={0.84} height={0.84} fill={c === '+' ? 'var(--ouro)' : 'var(--pedra)'} />,
        ),
      )}
    </svg>
  );
}

function mechanicLine(id: PowerId): string {
  const m = POWERS[id].mechanic;
  return m.kind === 'active' ? `Decreto, recarga de ${m.cooldownS} s` : 'Regra permanente';
}

export function PowerCard({ id, chosen, onPick, disabled }: { id: PowerId; chosen?: boolean; onPick?: () => void; disabled?: boolean }) {
  const c = POWERS[id];
  const body = (
    <>
      <div className="carta-cab">
        <Emblem id={id} size={52} />
        <div>
          <h3>{c.name}</h3>
          <p className="carta-insp">{c.inspiration}</p>
        </div>
      </div>
      <p className="carta-resumo">{c.summary}</p>
      <ul className="carta-mods">
        {c.modsText.map((t) => <li key={t}>{t}</li>)}
      </ul>
      <div className="carta-mec">
        <strong>{c.mechanic.name}</strong>
        <span className="sub">{mechanicLine(id)}</span>
        <p>{c.mechanic.text}</p>
      </div>
    </>
  );
  if (!onPick) return <article className="carta placa">{body}</article>;
  return (
    <button type="button" className={`carta placa ${chosen ? 'on' : ''}`} onClick={onPick} disabled={disabled} aria-pressed={chosen}>
      {body}
      <span className="carta-acao">{chosen ? 'Escolhida' : 'Escolher esta potência'}</span>
    </button>
  );
}

/** Barra da potência na partida: brasão, efeitos ativos e o decreto. */
export function PowerBar() {
  useTick();
  const { game, ui, act, toast } = useGame();
  const { hud, show } = useHud();
  const sel = useStore(ui, (u) => u.selected);
  const [rival, setRival] = useState(-1);
  const s = game.state;
  const me = s.human;
  const pl = me >= 0 ? s.players[me] : null;
  if (!pl?.power || s.phase !== 'running' || pl.eliminated) return null;
  const pw = pl.power;
  const card = POWERS[pw.id];
  const m = card.mechanic;
  const now = s.timeS;

  const effects: string[] = [];
  const left = (k: string) => Math.ceil(effectUntil(pl, k) - now);
  if (left('lei_marcial') > 0) effects.push(`Lei marcial: ${left('lei_marcial')} s`);
  if (left('fronteiras') > 0) effects.push(`Fronteiras fechadas: ${left('fronteiras')} s`);
  if (left('sancoes') > 0) effects.push(`Sob sanções: ${left('sancoes')} s`);
  if (pw.id === 'mercado') effects.push(`${pw.zones.length} de ${POWER_RULES.zone.max} zonas especiais`);
  if (pw.id === 'tecnocracia') effects.push(`Inovação +${(pw.innovation * POWER_RULES.innovation.income * 100).toFixed(1).replace('.', ',')}% de renda`);

  let action = null;
  if (m.kind === 'active') {
    const target = m.target === 'rival' ? rival : m.target === 'own' || m.target === 'neutral' ? sel : -1;
    const pv = previewPower(game, me, target);
    const ready = pw.readyAtS <= now;
    let hint = '';
    if (ready && !pv.ok) {
      if (m.target === 'own' && (sel < 0 || s.terr[sel]?.owner !== me)) hint = 'Selecione um território seu no mapa.';
      else if (m.target === 'neutral' && (sel < 0 || s.terr[sel]?.owner >= 0)) hint = 'Selecione um território neutro vizinho.';
      else hint = pv.reason;
    }
    const rivals = s.players.map((q, i) => ({ q, i })).filter(({ q, i }) => i !== me && !q.eliminated && relation(s, me, i) !== 'ally' && relation(s, me, i) !== 'leaving');
    action = (
      <div className="decreto">
        {m.target === 'rival' && ready ? (
          <select value={rival} onChange={(e) => setRival(Number(e.target.value))} aria-label="Facção alvo">
            <option value={-1}>Escolha a facção</option>
            {rivals.map(({ q, i }) => <option key={i} value={i}>{q.name}</option>)}
          </select>
        ) : null}
        <button
          className="btn primario mini"
          disabled={!pv.ok}
          title={pv.ok ? pv.text : hint || pv.reason}
          onClick={() => { const r = act({ type: 'power', target }); if (r.ok) toast(`Decreto enviado: ${m.name}.`, 'good'); }}
        >
          {ready ? m.name : `${m.name} em ${Math.ceil(pw.readyAtS - now)} s`}
        </button>
        {ready && hud.power ? <span className="sub">{pv.ok ? pv.text : hint}</span> : null}
      </div>
    );
  }

  return (
    <section className={`potencia placa ${hud.power ? '' : 'recolhida'}`} aria-label={`Potência: ${card.name}`}>
      <Emblem id={pw.id} size={hud.power ? 34 : 24} />
      <div className="potencia-txt">
        <strong>{card.name}</strong>
        {hud.power ? <span className="sub">{m.kind === 'passive' ? `${m.name}: ${m.text}` : effects.length ? effects.join('. ') : card.summary}</span> : null}
        {hud.power && m.kind === 'passive' && effects.length ? <span className="sub">{effects.join('. ')}</span> : null}
        {action}
      </div>
      <button className="btn mini icon recolher" onClick={() => show('power', !hud.power)} aria-label={hud.power ? 'Resumir a potência' : 'Mostrar a potência inteira'} title={hud.power ? 'Resumir' : 'Mostrar tudo'}>
        <Glyph id={hud.power ? 'abaixo' : 'olho'} size={10} />
      </button>
    </section>
  );
}

/** Linha curta para listas (placar, diplomacia). */
export function PowerTag({ id }: { id: PowerId }) {
  return <span className="chip"><Emblem id={id} size={12} /> {POWERS[id].name}</span>;
}

