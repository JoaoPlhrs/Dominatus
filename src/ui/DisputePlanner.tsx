// Planejamento de disputa: setor, reserva comprometida e prévia completa
// (força, resistência, risco, custo, tempo e consequências) antes de gastar.
import { useStore } from '../app/store';
import { RULES } from '../game/config/rules';
import { TERRAIN } from '../game/config/terrain';
import { otherSide, sectorName } from '../game/map/graph';
import { frontSectors, previewDispute, sectorUsable } from '../game/systems/disputes';
import { useGame, useTick } from './ctx';
import { n0, roman, secs } from './format';
import { Glyph } from './Glyph';

const RISK_TEXT = {
  baixo: 'Risco baixo',
  medio: 'Risco médio',
  alto: 'Risco alto',
} as const;

export function DisputePlanner() {
  useTick();
  const { game, ui, act, toast, view } = useGame();
  const s = game.state;
  const me = s.human;
  const t = useStore(ui, (u) => u.disputeTarget);
  const sectorId = useStore(ui, (u) => u.sectorId);
  const commit = useStore(ui, (u) => u.commit);
  if (t < 0) return null;
  const info = game.map.territories[t];
  const pl = s.players[me];
  const sectors = frontSectors(game, me, t);
  const maxCommit = Math.max(0, Math.floor(pl.reserve));
  const c = Math.min(commit, maxCommit);
  const pv = previewDispute(game, me, t, sectorId, c);
  const owner = s.terr[t].owner;
  const close = () => ui.set({ mode: 'normal', disputeTarget: -1, sectorId: '' });
  const launch = () => {
    const r = act({ type: 'dispute', target: t, sectorId, commit: c });
    if (r.ok) {
      toast(`Disputa por ${info.name} em preparação.`, 'info', { territory: t });
      ui.set({ mode: 'normal', disputeTarget: -1, sectorId: '', selected: t });
    }
  };
  const need = pv.attackMult > 0 ? Math.ceil((pv.defense * RULES.dispute.riskLowRatio) / pv.attackMult) : 0;

  return (
    <div className="planejador" aria-label={`Planejar disputa por ${info.name}`}>
      <div className="titulo-linha">
        <h2>Disputa por {info.name}</h2>
        <button className="btn icon fechar" onClick={close} aria-label="Cancelar (Esc)" title="Cancelar (Esc)"><Glyph id="fechar" size={12} /></button>
      </div>
      <p className="sub">{owner >= 0 ? `Contra ${s.players[owner].name}. Ela será avisada assim que você iniciar.` : 'Território neutro: a resistência é a da população local.'}</p>

      <fieldset className="setores">
        <legend>Setor da fronteira</legend>
        {sectors.map((sec, i) => {
          const why = sectorUsable(game, me, sec, t);
          const ter = TERRAIN[sec.terrain];
          const from = game.map.territories[otherSide(sec, t)];
          return (
            <label key={sec.id} className={`setor ${sec.id === sectorId ? 'on' : ''} ${why ? 'off' : ''}`}>
              <input type="radio" name="setor" checked={sec.id === sectorId} disabled={!!why} onChange={() => ui.set({ sectorId: sec.id })} />
              <span className="num">{roman(i + 1)}</span>
              <span className="setor-txt">
                <strong>{sectorName(game.map, sec, t)}</strong>
                <span className="sub">a partir de {from.name}. {ter.label}, {n0(sec.km)} km. {why || ter.hint}</span>
              </span>
            </label>
          );
        })}
      </fieldset>

      <div className="compromisso">
        <label htmlFor="commit">Reserva comprometida</label>
        <div className="quantia">
          <input id="commit" type="range" min={0} max={maxCommit} value={c} onChange={(e) => ui.set({ commit: Number(e.target.value) })} />
          <input type="number" min={0} max={maxCommit} value={c} onChange={(e) => ui.set({ commit: Math.max(0, Math.min(maxCommit, Number(e.target.value) || 0)) })} aria-label="Reserva comprometida, valor exato" />
        </div>
        <div className="linha">
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <button key={f} className="btn mini" onClick={() => ui.set({ commit: Math.floor(maxCommit * f) })}>{f === 1 ? 'Tudo' : `${f * 100}%`}</button>
          ))}
          {need > 0 && need <= maxCommit ? <button className="btn mini" onClick={() => ui.set({ commit: need })} title="Menor força com risco baixo pela estimativa atual">Risco baixo ({n0(need)})</button> : null}
        </div>
      </div>

      <div className={`previa risco-${pv.risk}`}>
        <div className="risco">
          <Glyph id={pv.risk === 'baixo' ? 'estabilidade' : 'aviso'} size={18} />
          <strong>{RISK_TEXT[pv.risk]}</strong>
          <span className="sub">razão {pv.ratio >= 99 ? '—' : pv.ratio.toFixed(2)} {pv.estimated ? '(resistência estimada: sem visão)' : ''}</span>
        </div>
        <dl className="dados">
          <div><dt>Força</dt><dd>{n0(pv.attack)} <small>= {n0(c)} × {pv.attackMult.toFixed(2)}</small></dd></div>
          <div><dt>Resistência {pv.estimated ? 'estimada' : ''}</dt><dd>{n0(pv.defense)} <small>× {pv.defenseMult.toFixed(2)} de terreno e defesa</small></dd></div>
          <div><dt>Custo em tesouro</dt><dd>{n0(pv.launchCost)}</dd></div>
          <div><dt>Preparação</dt><dd>{pv.prepS ? secs(pv.prepS) : '—'} <small>{pv.plan?.mode === 'air' ? 'via base aérea' : 'deslocamento até o setor'}</small></dd></div>
          <div><dt>Duração estimada</dt><dd>{pv.durationS ? secs(pv.durationS) : '—'}</dd></div>
          <div><dt>Reserva livre depois</dt><dd>{n0(Math.max(0, pl.reserve - c))}</dd></div>
        </dl>
        {pv.modifiers.length ? (
          <ul className="mods">
            {pv.modifiers.map((m, i) => (
              <li key={i} className={m.good ? 'bom' : 'ruim'}>{m.label}: {m.value}</li>
            ))}
          </ul>
        ) : null}
        <p className="consequencia">
          Se vencer: {info.name} passa a ser seu com estabilidade {RULES.stability.afterConquest}, construções perdem um nível e parte da força restante fica como reserva local.
          {' '}Se perder: a força comprometida se gasta e há {RULES.dispute.failCooldownS} s de espera para tentar de novo aqui.
          {owner >= 0 ? ' O defensor pode responder durante a preparação.' : ''}
        </p>
      </div>
      {!pv.ok ? <p className="sub aviso" role="status">{pv.reason}</p> : null}
      <div className="linha fim">
        <button className="btn" onClick={() => { const sec = game.map.sectorById.get(sectorId); if (sec) view.current?.centerOn(sec.mx, sec.my); }}>Ver setor</button>
        <button className="btn primario grande" disabled={!pv.ok} onClick={launch}>
          <Glyph id="disputa" size={14} /> Iniciar disputa
        </button>
      </div>
    </div>
  );
}
