// Pictogramas de mosaico: cada ícone é uma grade 7×7 de tesselas. Os mesmos
// desenhos servem ao mapa (canvas) e à interface (SVG), para que tudo pareça
// feito do mesmo material.

export type GlyphId =
  | 'tesouro' | 'reserva' | 'populacao' | 'estabilidade' | 'infra' | 'territorio' | 'tempo'
  | 'urban_center' | 'land_base' | 'air_base' | 'naval_base' | 'city_defense' | 'commercial_hub'
  | 'capital' | 'disputa' | 'alianca' | 'diplomacia' | 'rota' | 'busca' | 'casa' | 'pausa' | 'play'
  | 'cronica' | 'ajustes' | 'fechar' | 'aviso' | 'olho' | 'tregua' | 'seta';

// "#" = tessela cheia, "+" = tessela de realce (segunda cor), "." = vazio
const G: Record<GlyphId, string[]> = {
  tesouro: ['..###..', '.#+++#.', '#+#+#+#', '#++#++#', '#+#+#+#', '.#+++#.', '..###..'],
  reserva: ['.......', '.#####.', '.......', '#######', '.......', '.#####.', '.......'],
  populacao: ['.#...#.', '###.###', '.#...#.', '###.###', '###.###', '.#...#.', '.#...#.'],
  estabilidade: ['#######', '.#####.', '..#.#..', '..#.#..', '..#.#..', '.#####.', '#######'],
  infra: ['#######', '#.#.#.#', '#######', '##.#.##', '#..#..#', '#..#..#', '#..#..#'],
  territorio: ['#######', '#+++++#', '#+...+#', '#+...+#', '#+...+#', '#+++++#', '#######'],
  tempo: ['#######', '.#+++#.', '..#+#..', '...#...', '..#.#..', '.#+++#.', '#######'],
  urban_center: ['...#...', '..###..', '.#####.', '#######', '#+#+#+#', '#######', '#+#.#+#'],
  land_base: ['#.#.#.#', '#######', '#+++++#', '#+###+#', '#+#.#+#', '#+#.#+#', '#######'],
  air_base: ['...#...', '...#...', '..###..', '.#####.', '#.###.#', '...#...', '..###..'],
  naval_base: ['...#...', '...#+..', '...#++.', '...#+++', '#######', '.#####.', '..+++..'],
  city_defense: ['#.#.#.#', '#######', '.#####.', '.##+##.', '.#+++#.', '.#+++#.', '.#####.'],
  commercial_hub: ['..###..', '.#...#.', '..###..', '.#####.', '#######', '.#####.', '..###..'],
  capital: ['#.#.#.#', '#######', '#+#+#+#', '#######', '.......', '.......', '.......'],
  disputa: ['#.....#', '##...##', '.##.##.', '..#+#..', '.##.##.', '##...##', '#.....#'],
  alianca: ['.......', '.##.##.', '#..#..#', '#..#..#', '#..#..#', '.##.##.', '.......'],
  diplomacia: ['..#.#..', '.#...#.', '#.....#', '#.....#', '.#...#.', '..#.#..', '...#...'],
  rota: ['#......', '.#.....', '..#....', '...#...', '....#..', '.....#.', '......#'],
  busca: ['.###...', '#...#..', '#...#..', '#...#..', '.###...', '....#..', '.....##'],
  casa: ['...#...', '..###..', '.#####.', '#######', '.#####.', '.##.##.', '.##.##.'],
  pausa: ['.......', '.##.##.', '.##.##.', '.##.##.', '.##.##.', '.##.##.', '.......'],
  play: ['.#.....', '.##....', '.###...', '.####..', '.###...', '.##....', '.#.....'],
  cronica: ['#######', '#.....#', '#.###.#', '#.....#', '#.###.#', '#.....#', '#######'],
  ajustes: ['...#...', '.#.#.#.', '..###..', '###+###', '..###..', '.#.#.#.', '...#...'],
  fechar: ['#.....#', '.#...#.', '..#.#..', '...#...', '..#.#..', '.#...#.', '#.....#'],
  aviso: ['...#...', '..#+#..', '..#+#..', '.#.+.#.', '.#...#.', '#..+..#', '#######'],
  olho: ['.......', '..###..', '.#...#.', '#..+..#', '.#...#.', '..###..', '.......'],
  tregua: ['#......', '###....', '#####..', '#######', '#......', '#......', '#......'],
  seta: ['...#...', '...##..', '#######', '#######', '...##..', '...#...', '.......'],
};

export function glyphCells(id: GlyphId): Array<[number, number, 0 | 1]> {
  const rows = G[id];
  const out: Array<[number, number, 0 | 1]> = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '#') out.push([x, y, 0]);
      else if (ch === '+') out.push([x, y, 1]);
    }
  });
  return out;
}

/** Desenha um pictograma no canvas, centrado em (x, y), com tesselas de `t` px. */
export function drawGlyph(
  g: CanvasRenderingContext2D,
  id: GlyphId,
  x: number,
  y: number,
  t: number,
  main: string,
  accent: string,
  backing: string | null = 'rgba(20,14,10,0.78)',
): void {
  const ox = x - (7 * t) / 2;
  const oy = y - (7 * t) / 2;
  if (backing) {
    g.fillStyle = backing;
    g.fillRect(ox - t * 0.6, oy - t * 0.6, t * 8.2, t * 8.2);
  }
  const gap = Math.max(0.5, t * 0.14);
  for (const [cx, cy, k] of glyphCells(id)) {
    g.fillStyle = k ? accent : main;
    g.fillRect(ox + cx * t + gap / 2, oy + cy * t + gap / 2, t - gap, t - gap);
  }
}
