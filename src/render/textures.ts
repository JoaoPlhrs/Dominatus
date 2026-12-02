// Texturas do mosaico geradas em tempo de execução (nada de imagens
// externas): tesselas sobre a terra, o mar em fileiras e os padrões de cada
// facção, feitos das mesmas tesselas.
import type { PatternId } from '../game/config/factions';

/** pixels por tessela nas texturas */
export const TESS = 8;

function rng(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** Película de tesselas: rejunte escuro e faces levemente irregulares. */
export function landOverlayTile(): HTMLCanvasElement {
  const N = 32;
  const S = N * TESS;
  const [c, g] = canvas(S, S);
  const r = rng(7);
  g.fillStyle = 'rgba(28, 22, 16, 0.34)';
  g.fillRect(0, 0, S, S);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const jx = (r() - 0.5) * 1.4;
      const jy = (r() - 0.5) * 1.4;
      const w = TESS - 1.1 - r() * 0.8;
      const h = TESS - 1.1 - r() * 0.8;
      const px = x * TESS + (TESS - w) / 2 + jx;
      const py = y * TESS + (TESS - h) / 2 + jy;
      const rot = (r() - 0.5) * 0.12;
      g.save();
      g.translate(px + w / 2, py + h / 2);
      g.rotate(rot);
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = '#000';
      g.fillRect(-w / 2, -h / 2, w, h);
      g.globalCompositeOperation = 'source-over';
      const v = r();
      g.fillStyle = v < 0.5 ? `rgba(255, 250, 240, ${0.02 + v * 0.12})` : `rgba(20, 12, 6, ${0.02 + (v - 0.5) * 0.13})`;
      g.fillRect(-w / 2, -h / 2, w, h);
      // brilho na aresta superior: a pedra tem volume
      g.fillStyle = 'rgba(255, 255, 255, 0.10)';
      g.fillRect(-w / 2, -h / 2, w, 1);
      g.restore();
    }
  }
  return c;
}

/** Mar: fileiras de tesselas em tons de verde-azulado, levemente onduladas. */
export function seaTile(): HTMLCanvasElement {
  const N = 32;
  const S = N * TESS;
  const [c, g] = canvas(S, S);
  const r = rng(11);
  g.fillStyle = '#0E2B31';
  g.fillRect(0, 0, S, S);
  const tones = ['#18454D', '#1B4D55', '#1E555D', '#174049', '#22606A'];
  for (let row = 0; row < N; row++) {
    const crest = row % 8 === 0;
    for (let x = 0; x < N; x++) {
      const wave = Math.sin(((x + 0.5) / N) * Math.PI * 4 + row * 0.7) * 1.6;
      const w = TESS - 1.2 - r() * 0.8;
      const h = TESS - 1.4 - r() * 0.8;
      const px = x * TESS + (TESS - w) / 2 + (r() - 0.5) * 1.2;
      const py = row * TESS + (TESS - h) / 2 + wave;
      let col = tones[Math.floor(r() * tones.length)];
      if (crest && r() < 0.8) col = r() < 0.5 ? '#3E8A88' : '#4F9B95';
      g.fillStyle = col;
      g.save();
      g.translate(px + w / 2, py + h / 2);
      g.rotate((r() - 0.5) * 0.1);
      g.fillRect(-w / 2, -h / 2, w, h);
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.fillRect(-w / 2, -h / 2, w, 1);
      g.restore();
    }
  }
  return c;
}

/**
 * Padrões das facções como posições de tesselas numa grade 6×6. Ficam
 * alinhados à película de tesselas, então o padrão "faz parte" do mosaico.
 */
export const PATTERN_CELLS: Record<PatternId, Array<[number, number]>> = {
  liso: [],
  listras: [0, 1, 2, 3, 4, 5].flatMap((x) => [[x, 0], [x, 3]] as Array<[number, number]>),
  pontos: [[1, 1], [4, 4]],
  diagonal: [0, 1, 2, 3, 4, 5].flatMap((i) => [[i, i], [i, (i + 3) % 6]] as Array<[number, number]>),
  xadrez: [[0, 0], [1, 0], [0, 1], [1, 1], [3, 3], [4, 3], [3, 4], [4, 4]],
  escamas: [[0, 1], [1, 2], [2, 2], [3, 1], [3, 4], [4, 5], [5, 5], [0, 4]],
  losangos: [[3, 0], [2, 1], [4, 1], [1, 2], [5, 2], [0, 3], [1, 4], [5, 4], [2, 5], [4, 5]],
  ondas: [0, 1, 2, 3, 4, 5].flatMap((x) => {
    const y = Math.round(1 + Math.sin((x / 6) * Math.PI * 2) * 1);
    return [[x, y], [x, y + 3]] as Array<[number, number]>;
  }),
  cruzes: [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2], [4, 3], [3, 4], [4, 4], [5, 4], [4, 5]],
  tramas: [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5]],
  anel: [[1, 1], [2, 1], [3, 1], [1, 2], [3, 2], [1, 3], [2, 3], [3, 3]],
  degraus: [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2], [3, 3], [4, 3], [4, 4], [5, 4], [5, 5], [0, 5]],
};

export function patternTile(pattern: PatternId, ink: string, alpha = 0.55): HTMLCanvasElement | null {
  const cells = PATTERN_CELLS[pattern];
  if (!cells.length) return null;
  const S = 6 * TESS;
  const [c, g] = canvas(S, S);
  g.globalAlpha = alpha;
  g.fillStyle = ink;
  for (const [x, y] of cells) g.fillRect(x * TESS + 0.6, y * TESS + 0.6, TESS - 1.2, TESS - 1.2);
  return c;
}
