// Placa superior (tabula ansata) com os recursos da facção e o tempo.
import type { Speed } from '../app/host';
import { RULES } from '../game/config/rules';
import { countOwned } from '../game/engine/core';
import { reserveInfo } from '../game/systems/formulas';
import { useGame, useHud, useTick } from './ctx';
import { clock, n0, n1, pct, pop, signed } from './format';
import { Glyph } from './Glyph';

function Stat({ glyph, label, value, sub, tip, tone }: { glyph: Parameters<typeof Glyph>[0]['id']; label: string; value: string; sub?: string; tip: string; tone?: 'bad' | 'good' }) {
  return (
    <div className={`stat ${tone ?? ''}`} tabIndex={0} aria-label={`${label}: ${value}${sub ? `, ${sub}` : ''}. ${tip}`}>
      <Glyph id={glyph} size={18} />
      <div className="stat-txt">
        <span className="stat-label">{label}</span>
        <span className="stat-value">{value}{sub ? <small>{sub}</small> : null}</span>
      </div>
      <div className="tip" role="tooltip">{tip}</div>
    </div>
  );
}

export function TopBar() {
  useTick();
  const { game, host, ui } = useGame();
  const { hud, clean, toggleAll } = useHud();
  const s = game.state;
  const p = s.human;
  const pl = p >= 0 ? s.players[p] : null;
  const e = pl?.econ;
  const ri = p >= 0 ? reserveInfo(game, p) : null;
  let popT = 0, stab = 0, n = 0;
  if (p >= 0) {
    for (const t of game.map.playable) {
      const st = s.terr[t];
      if (st.owner !== p) continue;
      popT += st.pop;
      stab += st.stability;
      n++;
    }
  }
  const share = n / game.map.playable.length;
  const limit = s.settings.timeLimitMin * 60;
  const speeds: Speed[] = [0.5, 1, 2, 3];
  const leader = Math.max(...s.players.map((_, i) => countOwned(game, i)));

  return (
    <header className="topbar" aria-label="Recursos">
      <div className="ansa esq" aria-hidden />
      <div className="topbar-inner">
        {pl && e && ri ? (
          <>
            <Stat
              glyph="tesouro"
              label="Tesouro"
              value={n0(pl.treasury)}
              sub={` ${signed(e.net)}/s`}
              tone={pl.treasury < 0 ? 'bad' : undefined}
              tip={`Renda dos territórios ${signed(e.territories)}/s, comércio ${signed(e.trade)}/s, manutenção das construções ${signed(-e.buildings)}/s, administração ${signed(-e.admin)}/s, rotas ${signed(-e.routes)}/s.${pl.treasury < 0 ? ' Tesouro negativo: obras param e a estabilidade cai.' : ''}`}
            />
            <Stat
              glyph="reserva"
              label="Reserva livre"
              value={n0(pl.reserve)}
              sub={` de ${n0(ri.cap)}`}
              tip={`Reserva livre ${n0(pl.reserve)}, estacionada nos territórios ${n0(ri.stationed)}, limite ${n0(ri.cap)}. Gera ${n1(ri.regen)}/s (mais devagar perto do limite). Prontidão ${pct(pl.readiness)}: cai ao lançar disputas e multiplica a força.`}
            />
            {hud.stats ? <Stat glyph="populacao" label="População" value={pop(popT)} tip="Soma da população dos seus territórios. Gera renda e reserva; cresce até a capacidade de cada território." /> : null}
            {hud.stats ? <Stat
              glyph="estabilidade"
              label="Estabilidade"
              value={n ? n0(stab / n) : '—'}
              tone={n && stab / n < 45 ? 'bad' : undefined}
              tip="Média dos seus territórios. Afeta renda, reserva e resistência. Cai em disputas, após conquistas e com tesouro negativo; o domínio grande demais baixa o teto."
            /> : null}
            <Stat
              glyph="territorio"
              label="Territórios"
              value={n0(n)}
              sub={` ${pct(share)}`}
              tip={`Meta de domínio: ${pct(s.settings.dominationShare)} dos ${game.map.playable.length} territórios, mantida por ${RULES.victory.holdS} s. Maior facção agora: ${leader}.`}
            />
          </>
        ) : null}
        <Stat
          glyph="tempo"
          label="Tempo"
          value={clock(s.timeS)}
          sub={limit ? ` de ${clock(limit)}` : undefined}
          tip={limit ? 'Ao fim do tempo, vence quem tiver mais pontos (territórios, renda, população e estabilidade).' : 'Sem limite de tempo.'}
        />
        {host.online ? (
          <div className="sala-ao-vivo" title="Partida online: o tempo corre igual para todos e não há pausa.">
            <Glyph id="mundo" size={16} />
            <span className="stat-txt">
              <span className="stat-label">{host.online.role === 'host' ? 'Sua sala' : 'Sala'}</span>
              <span className="stat-value">{host.online.code}</span>
            </span>
          </div>
        ) : (
        <div className="speed" role="group" aria-label="Velocidade">
          <button
            className={`btn icon ${host.paused ? 'on' : ''}`}
            onClick={() => host.setPaused(!host.paused)}
            aria-label={host.paused ? 'Continuar (Espaço)' : 'Pausar (Espaço)'}
            title={host.paused ? 'Continuar (Espaço)' : 'Pausar (Espaço)'}
          >
            <Glyph id={host.paused ? 'play' : 'pausa'} size={14} />
          </button>
          {speeds.map((sp) => (
            <button key={sp} className={`btn speed-btn ${host.speed === sp && !host.paused ? 'on' : ''}`} onClick={() => { host.setSpeed(sp); host.setPaused(false); }} aria-pressed={host.speed === sp} title={`Velocidade ${sp}×`}>
              {sp === 0.5 ? '½' : sp}×
            </button>
          ))}
        </div>
        )}
        <div className="top-actions">
          <button className={`btn icon olho-topo ${clean ? 'on' : ''}`} onClick={toggleAll} aria-pressed={clean} aria-label={clean ? 'Mostrar os painéis (I)' : 'Esconder os painéis (I)'} title={clean ? 'Mostrar os painéis (I)' : 'Esconder os painéis e deixar só o mapa (I)'}>
            <Glyph id="olho" size={14} />
          </button>
          <button className="btn" onClick={() => ui.set((u) => ({ panel: u.panel === 'diplomacy' ? 'none' : 'diplomacy' }))} title="Diplomacia (D)">
            <Glyph id="alianca" size={14} /> Diplomacia
          </button>
          <button className="btn icon" onClick={() => ui.set({ panel: 'menu' })} aria-label="Menu e ajustes (Esc)" title="Menu e ajustes (Esc)">
            <Glyph id="ajustes" size={14} />
          </button>
        </div>
      </div>
      <div className="ansa dir" aria-hidden />
    </header>
  );
}
