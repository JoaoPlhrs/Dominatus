// Perfil de desempenho: quanto o jogo gasta desenhando. No modo leve a tela
// usa um pixel por pixel CSS, as animações de ambiente rodam a ~15 quadros
// por segundo, a interface se atualiza 4 vezes por segundo e a tinta do
// PaintWar é refeita com menos frequência. "Automático" começa no completo
// (ou no leve, em aparelhos de poucos núcleos e pouca memória) e passa para
// o leve sozinho se os quadros começarem a demorar.

export type Graphics = 'auto' | 'leve' | 'alta';

export interface PerfProfile {
  lite: boolean;
  /** densidade máxima de pixels do canvas */
  maxDpr: number;
  /** orçamento de pixels do canvas do mapa */
  maxPixels: number;
  /** intervalo entre quadros com animação de ambiente (ms) */
  ambientMs: number;
  /** intervalo entre quadros quando só o relógio anda (ms) */
  idleMs: number;
  /** intervalo entre atualizações dos painéis (ms) */
  uiMs: number;
  /** intervalo para conferir a tinta nova do PaintWar (ms) */
  paintMs: number;
  /** intervalo para reposicionar os nomes das manchas (ms) */
  labelsMs: number;
}

const FULL: PerfProfile = { lite: false, maxDpr: 2, maxPixels: 3_700_000, ambientMs: 32, idleMs: 95, uiMs: 100, paintMs: 70, labelsMs: 600 };
const LITE: PerfProfile = { lite: true, maxDpr: 1, maxPixels: 1_500_000, ambientMs: 66, idleMs: 190, uiMs: 250, paintMs: 160, labelsMs: 1400 };

/** Perfil em uso; lido a cada quadro pelo mapa e pelos hosts. */
export const PERF: PerfProfile = { ...FULL };

let mode: Graphics = 'auto';
let autoLite = false;
const subs = new Set<() => void>();

/** Aparelho com poucos núcleos ou pouca memória: começa no leve. */
export function weakDevice(): boolean {
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const cores = nav.hardwareConcurrency || 4;
    const mem = nav.deviceMemory;
    return cores <= 2 || (mem !== undefined && mem <= 2) || (cores <= 4 && mem !== undefined && mem <= 4);
  } catch {
    return false;
  }
}

function apply(): void {
  const lite = mode === 'leve' || (mode === 'auto' && autoLite);
  Object.assign(PERF, lite ? LITE : FULL);
  try {
    document.documentElement.classList.toggle('leve', lite);
  } catch {
    // fora do navegador (testes)
  }
  for (const f of subs) f();
}

export function setGraphics(g: Graphics): void {
  mode = g;
  if (g === 'auto') autoLite = autoLite || weakDevice();
  apply();
  watchLongTasks();
}

export function graphicsMode(): Graphics {
  return mode;
}

/** Avisa quando o perfil muda (o mapa refaz o tamanho do canvas). */
export function onPerfChange(fn: () => void): () => void {
  subs.add(fn);
  return () => { subs.delete(fn); };
}

// ------------------------------------------------------------ medição

const samples: number[] = [];
let watching = false;
const longAt: number[] = [];

function goLite(): void {
  if (mode !== 'auto' || autoLite) return;
  autoLite = true;
  apply();
}

/**
 * Tarefas longas (mais de 50 ms travando a página) também denunciam um PC
 * fraco: oito delas em dez segundos levam ao leve.
 */
function watchLongTasks(): void {
  if (watching || typeof PerformanceObserver === 'undefined') return;
  watching = true;
  try {
    const po = new PerformanceObserver((list) => {
      if (mode !== 'auto' || autoLite || document.visibilityState !== 'visible') return;
      const now = performance.now();
      for (const e of list.getEntries()) if (e.duration > 50) longAt.push(now);
      while (longAt.length && now - longAt[0] > 10_000) longAt.shift();
      if (longAt.length >= 8) goLite();
    });
    po.observe({ type: 'longtask', buffered: false });
  } catch {
    // navegador sem suporte: fica só a medição dos quadros
  }
}
let slowStreak = 0;

/**
 * O mapa informa quanto cada quadro levou para desenhar. No automático, se
 * a mediana de 40 quadros passar de 14 ms três vezes seguidas, troca para o
 * leve (só uma vez: não volta sozinho para não ficar alternando).
 */
export function reportFrame(ms: number): void {
  if (mode !== 'auto' || autoLite) return;
  samples.push(ms);
  if (samples.length < 40) return;
  const sorted = samples.slice().sort((a, b) => a - b);
  samples.length = 0;
  slowStreak = sorted[20] > 14 ? slowStreak + 1 : 0;
  if (slowStreak >= 3) goLite();
}
