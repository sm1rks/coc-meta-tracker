export const HERO_ORDER: readonly string[] = [
  'Barbarian King',
  'Archer Queen',
  'Grand Warden',
  'Royal Champion',
  'Minion Prince',
  'Dragon Duke',
];

export function clampPct(val: number): number {
  return Math.min(100, Math.max(0, val));
}

export function sortHeroesByOrder<T extends { name: string }>(heroes: T[]): T[] {
  return [...heroes].sort((a, b) => {
    const idxA = HERO_ORDER.indexOf(a.name);
    const idxB = HERO_ORDER.indexOf(b.name);
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
  });
}

export function getHeroImageClass(hero: string): string {
  if (hero === 'Minion Prince') return 'scale-100 object-top';
  if (hero === 'Grand Warden' || hero === 'Barbarian King' || hero === 'Archer Queen') return 'scale-110 object-top';
  return 'scale-110 object-center';
}

export function getCcBoxClasses(ccUnitsCount: number): string {
  const base =
    'shrink-0 flex flex-wrap items-center justify-center content-center gap-1 rounded-lg px-2 py-1.5 @[600px]:p-1.5 border border-[#c4a481] bg-white/65 shadow-sm self-center w-full @[600px]:w-[150px]';
  return ccUnitsCount <= 8 ? `${base} @[600px]:min-h-[86px]` : `${base} @[600px]:min-h-[112px]`;
}

export function getRankBadgeClasses(rank: number): string {
  if (rank === 1) {
    return 'bg-gradient-to-br from-yellow-300 via-amber-400 to-yellow-500 border-yellow-500 text-yellow-950 shadow-md scale-105 ring-2 ring-yellow-400/20';
  }
  if (rank === 2) {
    return 'bg-gradient-to-br from-slate-100 via-slate-300 to-slate-400 border-slate-400 text-slate-900 shadow-md scale-105';
  }
  if (rank === 3) {
    return 'bg-gradient-to-br from-[#d9a05b] via-[#a76f30] to-[#734215] border-[#5e320f] text-white shadow-md scale-105';
  }
  return 'bg-[#f4e4c1] border-[#c4a481] text-[#603813] shadow-sm';
}

export function getRankTextClass(rank: number): string {
  return rank < 10 ? 'text-sm' : rank < 100 ? 'text-xs' : 'text-[10px]';
}
