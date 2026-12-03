// Escolha da qualidade gráfica, nos ajustes das duas telas de partida.
import { graphicsMode, PERF, type Graphics } from '../app/perf';
import { useStore, type Prefs, type Store } from '../app/store';

const LABEL: Record<Graphics, string> = {
  auto: 'Automático',
  leve: 'Leve (PC fraco)',
  alta: 'Completo',
};

export function GraphicsField({ prefs }: { prefs: Store<Prefs> }) {
  const g = useStore(prefs, (p) => p.graphics);
  const now = graphicsMode() === 'auto' ? (PERF.lite ? ' (agora leve)' : ' (agora completo)') : '';
  return (
    <label className="faixa">
      Gráficos{' '}
      <select value={g} onChange={(e) => prefs.set({ graphics: e.target.value as Graphics })}>
        {(Object.keys(LABEL) as Graphics[]).map((k) => (
          <option key={k} value={k}>{LABEL[k]}{k === 'auto' ? now : ''}</option>
        ))}
      </select>
    </label>
  );
}
