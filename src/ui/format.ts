// Formatação em português do Brasil.

const int = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const two = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const n0 = (x: number) => int.format(Math.round(x));
export const n1 = (x: number) => one.format(x);
export const n2 = (x: number) => two.format(x);
export const signed = (x: number, d = 1) => `${x >= 0 ? '+' : '−'}${d ? one.format(Math.abs(x)) : int.format(Math.abs(Math.round(x)))}`;
export const pct = (x: number) => `${int.format(Math.round(x * 100))}%`;

export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function secs(sec: number): string {
  if (sec < 60) return `${Math.max(0, Math.ceil(sec))} s`;
  const m = Math.floor(sec / 60);
  const r = Math.round(sec % 60);
  return r ? `${m} min ${r} s` : `${m} min`;
}

export function pop(m: number): string {
  if (m >= 10) return `${int.format(m)} mi`;
  if (m >= 1) return `${one.format(m)} mi`;
  return `${int.format(m * 1000)} mil`;
}

const R = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export const roman = (k: number) => R[k] ?? String(k);
