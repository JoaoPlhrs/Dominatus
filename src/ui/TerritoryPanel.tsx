// Painel esquerdo: detalhes do território selecionado, construções,
// logística e entrada para o planejamento de disputa. Sem seleção, mostra a
// visão geral da facção.
import { useState } from 'react';
import { useStore } from '../app/store';
import { BOT_PROFILES } from '../game/config/bots';
import { BUILDINGS, BUILDING_LIMITS, type BuildingType } from '../game/config/buildings';
import { FACTION_STYLES } from '../game/config/factions';
import { RULES } from '../game/config/rules';
import { TERRAIN } from '../game/config/terrain';
import { sectorName } from '../game/map/graph';
import { plural, relation, treatyBetween, allianceBetween, type Game } from '../game/engine/core';
import { previewBuild } from '../game/systems/construction';
import { disputeOn, frontSectors, previewDispute, previewInvest, sectorUsable } from '../game/systems/disputes';
import { buyReserveCost, previewBuyReserve } from '../game/systems/economy';
import { guardCap, level, localResistance, territoryIncome } from '../game/systems/formulas';
import { previewTransfer } from '../game/systems/mobility';
import { isEntrepot, routesOf, tradeSlots } from '../game/systems/trade';
import { canSee } from '../game/systems/visibility';
import { DisputePlanner } from './DisputePlanner';
import { DisputeCard } from './DisputeCard';
import { useGame, useHud, useTick } from './ctx';
import { n0, n1, n2, pct, pop, roman, secs, signed } from './format';
import { Glyph, Swatch } from './Glyph';

const ORDER: BuildingType[] = ['urban_center', 'commercial_hub', 'land_base', 'city_defense', 'naval_base', 'air_base'];

export function TerritoryPanel() {
  useTick();
  const { ui, game } = useGame();
  const sel = useStore(ui, (u) => u.selected);
  const mode = useStore(ui, (u) => u.mode);
  // no celular o painel vira uma gaveta: dá para baixá-la e ver o mapa
  // (volta aberta ao escolher outro território)
  const [lowFor, setLowFor] = useState(-2);
  const { hud, show } = useHud();
  const low = lowFor === sel && mode !== 'dispute';
  if (game.state.phase === 'spawn') return null;
  const overview = mode !== 'dispute' && !(sel >= 0 && game.map.territories[sel]?.playable);
  if (overview && !hud.overview) {
    if (game.state.human < 0) return null;
    return (
      <button className="btn mini aba-oculta aba-casa" onClick={() => show('overview', true)} title="Mostrar o painel da sua casa (mobilização paga e resposta automática)">
        <Glyph id="coroa" size={12} /> Sua casa
      </button>
    );
  }
  return (
    <aside className={`painel esq placa ${low ? 'baixo' : ''}`} aria-label="Território">
      <button type="button" className="alca" onClick={() => setLowFor(low ? -2 : sel)} aria-expanded={!low} aria-label={low ? 'Abrir o painel' : 'Baixar o painel para ver o mapa'}>
        <span aria-hidden />
      </button>
      {mode === 'dispute' ? <DisputePlanner /> : sel >= 0 && game.map.territories[sel]?.playable ? <TerritoryDetails t={sel} /> : <FactionOverview />}
    </aside>
  );
}

function relLabel(game: Game, owner: number): { text: string; tone: string } {
  const s = game.state;
  const me = s.human;
  if (owner === me) return { text: 'Seu território', tone: 'seu' };
  if (owner < 0) return { text: 'Neutro', tone: 'neutro' };
  const r = relation(s, me, owner);
  if (r === 'ally') return { text: 'Aliado', tone: 'aliado' };
  if (r === 'leaving') {
    const al = allianceBetween(s, me, owner);
    return { text: `Aliança terminando (${secs((al?.endsS ?? 0) - s.timeS)})`, tone: 'aliado' };
  }
  if (r === 'nap' || r === 'truce') {
    const tr = treatyBetween(s, me, owner);
    return { text: `${r === 'nap' ? 'Não agressão' : 'Trégua'} por ${secs((tr?.endS ?? 0) - s.timeS)}`, tone: 'tratado' };
  }
  return { text: 'Rival', tone: 'rival' };
}

function Bar({ value, max = 100, tone }: { value: number; max?: number; tone?: string }) {
  return (
    <span className={`bar ${tone ?? ''}`} role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)}>
      <span style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%` }} />
    </span>
  );
}

function TerritoryDetails({ t }: { t: number }) {
  const { game, ui } = useGame();
  const s = game.state;
  const me = s.human;
  const info = game.map.territories[t];
  const st = s.terr[t];
  const owner = st.owner;
  const rel = relLabel(game, owner);
  const vis = canSee(game, me, t);
  const inc = territoryIncome(game, t);
  const d = disputeOn(game, t);
  const neigh = game.map.links[t];
  const mineNeigh = neigh.filter((l) => s.terr[l.to].owner === me).length;

  return (
    <div className="detalhes">
      <div className="cab">
        <div className="titulo-linha">
          <h2>{info.name}</h2>
          <button className="btn icon fechar" onClick={() => ui.set({ selected: -1 })} aria-label="Fechar (Esc)" title="Fechar (Esc)"><Glyph id="fechar" size={12} /></button>
        </div>
        {info.country && info.country !== info.name ? <p className="sub">{info.country}</p> : null}
        <p className={`dono ${rel.tone}`}>
          {owner >= 0 ? <Swatch style={s.players[owner].style} size={14} /> : null}
          <span>{owner >= 0 ? s.players[owner].name : 'Sem dono'}</span>
          <span className="chip">{rel.text}</span>
          {st.capital ? <span className="chip"><Glyph id="capital" size={11} /> Capital</span> : null}
        </p>
      </div>
      <dl className="dados">
        <div><dt>População</dt><dd>{pop(st.pop)} <small>de {pop(st.popCap)}</small></dd></div>
        <div><dt>Estabilidade</dt><dd><Bar value={st.stability} tone={st.stability < 40 ? 'ruim' : undefined} /> {n0(st.stability)}</dd></div>
        <div><dt>Infraestrutura</dt><dd><Bar value={st.infra} /> {n0(st.infra)}</dd></div>
        <div className="has-tip" tabIndex={0}>
          <dt>Renda</dt>
          <dd>{signed(inc.total)}/s</dd>
          <div className="tip" role="tooltip">
            Base {n1(inc.base)} + população {n1(inc.pop)}, × economia {n2(inc.econ)} × estabilidade {n2(inc.stability)} × infraestrutura {n2(inc.infra)} × construções {n2(inc.buildings)}.
          </div>
        </div>
        <div>
          <dt>{owner < 0 ? 'Resistência' : 'Reserva local'}</dt>
          <dd>{owner < 0 ? n0(st.guard) : vis ? <>{n0(st.guard)} <small>de {n0(guardCap(game, t))}</small></> : <small>sem visão</small>}</dd>
        </div>
        {owner >= 0 ? <div><dt>Resistência própria</dt><dd>{vis ? n0(localResistance(game, t)) : <small>sem visão</small>}</dd></div> : null}
        <div><dt>Vizinhos</dt><dd>{neigh.length} <small>({mineNeigh} {mineNeigh === 1 ? 'seu' : 'seus'})</small></dd></div>
      </dl>
      {d ? <DisputeCard d={d} /> : null}
      {owner === me ? <OwnActions t={t} /> : <ForeignActions t={t} />}
    </div>
  );
}

// ------------------------------------------------------------ território próprio

function OwnActions({ t }: { t: number }) {
  const [tab, setTab] = useState<'obras' | 'logistica'>('obras');
  return (
    <div className="acoes-territorio">
      <div className="abas" role="tablist">
        <button role="tab" aria-selected={tab === 'obras'} className={tab === 'obras' ? 'on' : ''} onClick={() => setTab('obras')}>Construções</button>
        <button role="tab" aria-selected={tab === 'logistica'} className={tab === 'logistica' ? 'on' : ''} onClick={() => setTab('logistica')}>Logística</button>
      </div>
      {tab === 'obras' ? <BuildList t={t} /> : <Logistics t={t} />}
    </div>
  );
}

function BuildList({ t }: { t: number }) {
  const { game, act } = useGame();
  const s = game.state;
  const me = s.human;
  const st = s.terr[t];
  const used = Object.values(st.buildings).filter((b) => b && (b.level > 0 || b.work)).length;
  return (
    <div className="obras">
      <p className="sub">{used} de {BUILDING_LIMITS.perTerritory} tipos neste território. Cada nova construção do mesmo tipo custa {Math.round(BUILDING_LIMITS.repeatCostStep * 100)}% a mais.</p>
      {ORDER.map((type) => {
        const rule = BUILDINGS[type];
        const slot = st.buildings[type];
        const lv = level(st, type);
        const pv = previewBuild(game, me, t, type);
        const max = lv >= rule.levels.length;
        return (
          <div key={type} className={`obra ${slot?.work ? 'andamento' : ''}`}>
            <div className="obra-cab">
              <Glyph id={type} size={22} />
              <div className="obra-nome">
                <strong>{rule.name}</strong>
                <span className="sub">{lv ? `Nível ${roman(lv)}` : 'Não construído'}{rule.coastalOnly ? '. Só no litoral' : ''}</span>
              </div>
              {slot?.work ? (
                <button className="btn mini" onClick={() => act({ type: 'cancel_build', territory: t, building: type })} title={`Devolve ${Math.round(BUILDING_LIMITS.cancelRefund * 100)}% do custo`}>Cancelar obra</button>
              ) : max ? (
                <span className="chip">Máximo</span>
              ) : (
                <button className="btn mini primario" disabled={!pv.ok} onClick={() => act({ type: 'build', territory: t, building: type })} title={pv.ok ? `${pv.effect}` : pv.reason}>
                  {lv ? `Nível ${roman(lv + 1)}` : 'Construir'} <span className="custo"><Glyph id="tesouro" size={11} />{n0(pv.cost)}</span>
                </button>
              )}
            </div>
            {slot?.work ? (
              <div className="progresso">
                <span className="bar"><span style={{ width: `${(slot.work.elapsed / slot.work.duration) * 100}%` }} /></span>
                <span className="sub">Nível {roman(slot.work.toLevel)} pronto em {secs(slot.work.duration - slot.work.elapsed)}{s.players[me].treasury < 0 ? ' (parada: tesouro negativo)' : ''}</span>
              </div>
            ) : !max ? (
              <p className={`obra-info ${pv.ok ? '' : 'bloqueado'}`}>
                {pv.ok || pv.cost > 0 ? (
                  <>
                    {pv.effect || rule.summary} Leva {secs(pv.timeS)}; manutenção {signed(-pv.upkeepDelta, 1)}/s.
                    {pv.paybackS ? ` Paga-se em cerca de ${secs(pv.paybackS)}.` : ''}
                    {!pv.ok ? <em> {pv.reason}</em> : null}
                  </>
                ) : (
                  <em>{pv.reason}</em>
                )}
              </p>
            ) : null}
            {lv > 0 && !slot?.work ? (
              <button className="link mini" onClick={() => act({ type: 'demolish', territory: t, building: type })} title={`Devolve ${Math.round(BUILDING_LIMITS.demolishRefund * 100)}% do custo do nível`}>
                Desmontar um nível
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** Quantidade efetiva: o valor escolhido, limitado ao que cabe agora. */
const clampAmt = (v: number, max: number) => Math.max(0, Math.min(v, Math.floor(max)));

function Amount({ max, value, onChange, step = 1 }: { max: number; value: number; onChange: (v: number) => void; step?: number }) {
  const v = Math.min(value, Math.max(0, Math.floor(max)));
  return (
    <div className="quantia">
      <input type="range" min={0} max={Math.max(0, Math.floor(max))} step={step} value={v} onChange={(e) => onChange(Number(e.target.value))} aria-label="Quantidade" />
      <input type="number" min={0} max={Math.floor(max)} value={v} onChange={(e) => onChange(Math.max(0, Math.min(Math.floor(max), Number(e.target.value) || 0)))} aria-label="Quantidade exata" />
    </div>
  );
}

function Logistics({ t }: { t: number }) {
  const { game, act, ui, toast } = useGame();
  const s = game.state;
  const me = s.human;
  const pl = s.players[me];
  const st = s.terr[t];
  const [resPick, setRes] = useState(30);
  const [fundsPick, setFunds] = useState(100);
  const res = clampAmt(resPick, previewTransfer(game, me, 'reserve', t, 1).max);
  const funds = clampAmt(fundsPick, pl.treasury);
  const tp = previewTransfer(game, me, 'reserve', t, Math.max(1, res));
  const fp = previewTransfer(game, me, 'funds', t, Math.max(1, funds));
  const routes = s.tradeRoutes.filter((r) => r.a === t || r.b === t);
  const net = funds * (1 - RULES.mobility.fundsOverhead);
  return (
    <div className="logistica">
      <section>
        <h3>Enviar reserva para cá</h3>
        <p className="sub">Sai do ponto de mobilização mais próximo (capital ou bases) e fica estacionada aqui, pronta para defender.</p>
        {tp.max >= 1 ? (
          <>
            <Amount max={tp.max} value={res} onChange={setRes} />
            <p className="sub">{tp.plan ? `Chega em ${secs(tp.seconds)}${tp.plan.mode === 'air' ? ' pela base aérea' : tp.plan.mode === 'sea' || tp.plan.mode === 'mixed' ? ' com trecho por mar' : ''}. Custo ${n0(tp.cost)} de tesouro.` : tp.reason}</p>
            <button className="btn" disabled={!tp.ok || res < 1} title={tp.reason} onClick={() => { const r = act({ type: 'transfer', kind: 'reserve', to: t, amount: res }); if (r.ok) toast(`Reforço de ${n0(res)} a caminho.`, 'info'); }}>
              Enviar {n0(res)}
            </button>
          </>
        ) : <p className="sub aviso">{tp.reason}</p>}
        {st.guard >= 1 ? (
          <button className="link" onClick={() => act({ type: 'release_guard', territory: t, amount: Math.floor(st.guard) })}>
            Liberar a reserva local ({n0(st.guard)}) para a reserva livre
          </button>
        ) : null}
      </section>
      <section>
        <h3>Estabilidade</h3>
        <div className="linha">
          {[60, 150, 300].map((v) => {
            const ip = previewInvest(game, me, t, v);
            return (
              <button key={v} className="btn mini" disabled={!ip.ok} title={ip.ok ? `+${n1(ip.stabilityGain)} de estabilidade agora` : ip.reason} onClick={() => act({ type: 'invest_stability', territory: t, amount: v })}>
                Investir {n0(v)}
              </button>
            );
          })}
        </div>
        <p className="sub">Investir é imediato. Enviar fundos viaja pelo mapa, perde {Math.round(RULES.mobility.fundsOverhead * 100)}% e também melhora a infraestrutura.</p>
        {fp.plan ? (
          <>
            <Amount max={Math.max(0, pl.treasury)} value={funds} onChange={setFunds} step={10} />
            <p className="sub">+{n1((0.6 * net) / RULES.mobility.fundsPerStability)} de estabilidade e +{n1((0.4 * net) / RULES.mobility.fundsPerInfra)} de infraestrutura em {secs(fp.seconds)}.</p>
            <button className="btn" disabled={!fp.ok || funds < 1} title={fp.reason} onClick={() => act({ type: 'transfer', kind: 'funds', to: t, amount: funds })}>Enviar fundos</button>
          </>
        ) : <p className="sub aviso">{fp.reason}</p>}
      </section>
      <section>
        <h3>Comércio</h3>
        <p className="sub">Rotas: {routesOf(game, me).length} de {plural(tradeSlots(game, me), 'vaga', 'vagas')}. Ligam entrepostos (capital, centro comercial ou base naval) seus ou de aliados.</p>
        {isEntrepot(game, t) ? (
          <button className="btn" disabled={routesOf(game, me).length >= tradeSlots(game, me)} onClick={() => ui.set({ mode: 'trade', tradeFrom: t })} title={routesOf(game, me).length >= tradeSlots(game, me) ? 'Sem vagas: construa ou melhore um centro comercial.' : 'Depois clique no destino.'}>
            <Glyph id="rota" size={12} /> Abrir rota a partir daqui
          </button>
        ) : <p className="sub aviso">Este território não é entreposto.</p>}
        {routes.map((r) => {
          const other = r.a === t ? r.b : r.a;
          return (
            <div key={r.id} className="rota-item">
              <span>{game.map.territories[other].name}</span>
              <span className={r.status === 'active' ? 'bom' : 'ruim'}>{r.status === 'active' ? `${signed(r.value)}/s` : r.blockedReason}</span>
              {r.ownerA === me || r.ownerB === me ? <button className="link mini" onClick={() => act({ type: 'trade_remove', routeId: r.id })}>Encerrar</button> : null}
            </div>
          );
        })}
      </section>
    </div>
  );
}

// ------------------------------------------------------------ território alheio

function ForeignActions({ t }: { t: number }) {
  const { game, ui } = useGame();
  const s = game.state;
  const me = s.human;
  const owner = s.terr[t].owner;
  const sectors = frontSectors(game, me, t);
  const usable = sectors.filter((sec) => !sectorUsable(game, me, sec, t));
  let reason = '';
  if (!sectors.length) reason = 'Nenhum território seu faz fronteira com este.';
  else if (!usable.length) reason = sectorUsable(game, me, sectors[0], t);
  else {
    const pv = previewDispute(game, me, t, usable[0].id, Math.max(RULES.dispute.minCommit, Math.floor(s.players[me].reserve)));
    if (!pv.ok && !/Tesouro|Reserva|Comprometa/.test(pv.reason)) reason = pv.reason;
  }
  const start = () => {
    // pré-seleciona o setor de menor resistência e uma força de risco baixo
    let best = usable[0];
    let bestDef = Infinity;
    for (const sec of usable) {
      const pv = previewDispute(game, me, t, sec.id, 10);
      if (pv.defense / Math.max(0.01, pv.attackMult) < bestDef) { bestDef = pv.defense / Math.max(0.01, pv.attackMult); best = sec; }
    }
    const pl = s.players[me];
    const want = Math.ceil(bestDef * RULES.dispute.riskLowRatio * 1.05);
    const commit = Math.max(RULES.dispute.minCommit, Math.min(Math.floor(pl.reserve), want));
    ui.set({ mode: 'dispute', disputeTarget: t, sectorId: best.id, commit });
  };
  const prof = owner >= 0 && s.players[owner].profile ? BOT_PROFILES[s.players[owner].profile!].label : null;
  return (
    <div className="acoes-territorio">
      {owner >= 0 && prof ? <p className="sub">Perfil de {s.players[owner].name}: {prof.toLowerCase()}.</p> : null}
      <button className="btn primario grande" disabled={!!reason} onClick={start} title={reason || 'Escolha o setor e quanto comprometer.'}>
        <Glyph id="disputa" size={14} /> Planejar disputa
      </button>
      {reason ? <p className="sub aviso">{reason}</p> : <p className="sub">Você escolhe o setor da fronteira e quanto da reserva comprometer antes de gastar qualquer coisa.</p>}
      {sectors.length ? (
        <ul className="setores-resumo">
          {sectors.map((sec) => (
            <li key={sec.id}>{sectorName(game.map, sec, t)}: {TERRAIN[sec.terrain].label.toLowerCase()}, {n0(sec.km)} km{sectorUsable(game, me, sec, t) ? `. ${sectorUsable(game, me, sec, t)}` : ''}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------ visão geral

function FactionOverview() {
  const { game, act, view, ui } = useGame();
  const { show } = useHud();
  const s = game.state;
  const me = s.human;
  const [buyPick, setBuy] = useState(50);
  if (me < 0) return null;
  const pl = s.players[me];
  const st = FACTION_STYLES[pl.style];
  const buy = Math.max(1, clampAmt(buyPick, previewBuyReserve(game, me, 1).max));
  const bp = previewBuyReserve(game, me, buy);
  return (
    <div className="detalhes visao">
      <button className="btn mini icon recolher" onClick={() => show('overview', false)} aria-label="Esconder o painel da sua casa" title="Esconder"><Glyph id="abaixo" size={10} /></button>
      <div className="cab">
        <h2><Swatch style={pl.style} size={18} /> {pl.name}</h2>
        <p className="sub">{st.stone}{pl.eliminated ? '. Facção eliminada.' : ''}</p>
      </div>
      {pl.capital >= 0 ? (
        <p>
          Capital: <button className="link" onClick={() => { view.current?.focus(pl.capital); ui.set({ selected: pl.capital }); }}>{game.map.territories[pl.capital].name}</button>
        </p>
      ) : null}
      <section>
        <h3>Mobilização paga</h3>
        <p className="sub">Converte tesouro em reserva livre na hora. Fica mais caro perto do limite ({n1(buyReserveCost(game, me, 1))} por ponto agora).</p>
        {bp.max >= 1 ? (
          <>
            <Amount max={bp.max} value={buy} onChange={setBuy} />
            <button className="btn" disabled={!bp.ok} title={bp.reason} onClick={() => act({ type: 'buy_reserve', amount: buy })}>
              Mobilizar {n0(buy)} por {n0(bp.cost)}
            </button>
          </>
        ) : <p className="sub aviso">{bp.reason}</p>}
      </section>
      <section>
        <h3>Resposta automática</h3>
        <p className="sub">Quando alguém iniciar uma disputa contra você, até esta fração da reserva livre parte sozinha para defender.</p>
        <div className="quantia">
          <input type="range" min={0} max={80} step={5} value={Math.round(pl.autoDefense * 100)} onChange={(e) => act({ type: 'auto_defense', share: Number(e.target.value) / 100 })} aria-label="Resposta automática" />
          <span>{pct(pl.autoDefense)}</span>
        </div>
      </section>
      <p className="dica">Clique num território para ver detalhes. Vizinhos seus podem ser disputados; os seus recebem construções e reforços.</p>
    </div>
  );
}
