// Ícones de tesselas (SVG) e amostras de padrão das facções.
import { FACTION_STYLES } from '../game/config/factions';
import { glyphCells, type GlyphId } from '../render/glyphs';
import { PATTERN_CELLS } from '../render/textures';

export function Glyph({ id, size = 16, accent, title, className }: { id: GlyphId; size?: number; accent?: string; title?: string; className?: string }) {
  const cells = glyphCells(id);
  return (
    <svg className={`glyph ${className ?? ''}`} width={size} height={size} viewBox="0 0 7 7" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      {cells.map(([x, y, k]) => (
        <rect key={`${x}-${y}`} x={x + 0.08} y={y + 0.08} width={0.84} height={0.84} fill={k ? accent ?? 'var(--ouro)' : 'currentColor'} />
      ))}
    </svg>
  );
}

/** Amostra da facção: cor + padrão de tesselas (a posse nunca depende só da cor). */
export function Swatch({ style, size = 18, title }: { style: number; size?: number; title?: string }) {
  const st = FACTION_STYLES[style];
  const cells = PATTERN_CELLS[st.pattern];
  return (
    <svg className="swatch" width={size} height={size} viewBox="0 0 6 6" role="img" aria-label={title ?? `${st.stone}, padrão ${st.pattern}`}>
      <rect width="6" height="6" fill={st.fill} />
      {cells.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x + 0.1} y={y + 0.1} width={0.8} height={0.8} fill={st.ink} opacity={0.6} />
      ))}
      <rect width="6" height="6" fill="none" stroke="#16110D" strokeWidth="0.5" />
    </svg>
  );
}
