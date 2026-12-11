import type { BattleEntry, HeroStat, PlayerData } from '../types';

export const ARMY_LINK_PREFIX = 'https://link.clashofclans.com/en?action=CopyArmy&army=';
export const CLAN_BADGE_PREFIX = 'https://api-assets.clashofclans.com/badges/';

export type CompactHeroTuple = [hero: string, combo: string | null, pet: string | null];
export type CompactUnitTuple = [name: string, count: number];

export interface CompactPlayer {
  r: number; // rank
  n: string; // name
  g: string; // tag
  t: number; // trophies
  aw?: number; // attackWins
  dw?: number; // defenseWins
  pr?: number; // prevSeasonRank
  pt?: number; // prevSeasonTrophies
  cn?: string; // clanName
  cb?: string; // clanBadge (prefix stripped)
  at?: string; // armyType
  ac?: number; // attackCount
  ts?: number; // threeStarCount
  dc?: number; // defenseCount
  h?: CompactHeroTuple[]; // heroes
  sm?: string | null; // siegeMachine
  st?: string[]; // superTroops
  al?: string; // armyLink (prefix stripped)
  tr?: CompactUnitTuple[]; // troops
  sp?: CompactUnitTuple[]; // spells
  ct?: CompactUnitTuple[]; // ccTroops
  cs?: CompactUnitTuple[]; // ccSpells
}

export interface CompactArmyComp {
  h?: CompactHeroTuple[];
  tr?: CompactUnitTuple[];
  sp?: CompactUnitTuple[];
  sm?: string | null;
  ct?: CompactUnitTuple[];
  cs?: CompactUnitTuple[];
}

export interface ArmyCompInput {
  heroes?: HeroStat[];
  troops?: { name: string; count: number }[];
  spells?: { name: string; count: number }[];
  siegeMachine?: string | null;
  ccTroops?: { name: string; count: number }[];
  ccSpells?: { name: string; count: number }[];
}

export type CompactBattleTuple = [
  attackFlag: 0 | 1,
  stars: number,
  destructionPercentage: number,
  opponentName: string,
  battleTimestamp: string,
  battleTime: number,
  armyType: string,
  armyLinkSuffix: string,
];

function stripPrefix(value: string | undefined, prefix: string): string | undefined {
  if (!value) return undefined;
  return value.startsWith(prefix) ? value.slice(prefix.length) : value;
}

function restorePrefix(value: string | undefined, prefix: string): string {
  if (!value) return '';
  if (value.startsWith('http://') || value.startsWith('https://')) return value;
  return `${prefix}${value}`;
}

export function sanitizeBattlelogTag(tag: string): string {
  return tag.replace(/^#/, '').replace(/[^A-Za-z0-9_-]/g, '');
}

const FIREBALL_VALUE_TROOPS = new Set([
  'Ruin Witch',
  'Rocket Balloon',
  'Super Minion',
  'Rocket Balloon & Super Minion',
  'Furnace',
  'Healer',
]);

export function getCoreArmyName(fullName: string): string {
  const hasFireball = fullName.includes('Fireball');
  let name = fullName;
  const prefixes = [
    'Royal Champion Charge',
    'Dragon Duke Charge',
    'Queen Charge',
    'Flame Blower',
    'Fireball',
    'Rocket Backpack',
  ];
  let changed = true;
  while (changed) {
    changed = false;
    for (const prefix of prefixes) {
      if (name.startsWith(prefix + ' ')) {
        name = name.slice(prefix.length + 1).trim();
        changed = true;
      } else if (name === prefix) {
        name = '';
        changed = true;
      }
    }
  }
  const baseTroop = name || 'Unknown';
  if (hasFireball && (FIREBALL_VALUE_TROOPS.has(baseTroop) || baseTroop === 'Unknown')) {
    return 'Fireball Value';
  }
  return baseTroop;
}

export function buildPlayerSearchIndex(player: PlayerData, coreArmyName?: string): string {
  const resolvedCore = coreArmyName ?? (player.armyType ? getCoreArmyName(player.armyType) : '');
  return [
    player.name,
    player.clanName,
    player.tag,
    player.armyType,
    resolvedCore,
    player.siegeMachine,
    ...(player.superTroops || []),
    ...(player.heroes || []).flatMap((h) => [h.hero, h.combo, h.pet]),
    ...(player.troops || []).map((t) => t.name),
    ...(player.spells || []).map((s) => s.name),
    ...(player.ccTroops || []).map((t) => t.name),
    ...(player.ccSpells || []).map((s) => s.name),
  ]
    .filter(Boolean)
    .join(' | ')
    .toLowerCase();
}

export function serializePlayer(p: PlayerData): CompactPlayer {
  const out: CompactPlayer = {
    r: p.rank,
    n: p.name,
    g: p.tag,
    t: p.trophies,
  };

  if (p.attackWins !== undefined) out.aw = p.attackWins;
  if (p.defenseWins !== undefined) out.dw = p.defenseWins;
  if (p.prevSeasonRank !== undefined) out.pr = p.prevSeasonRank;
  if (p.prevSeasonTrophies !== undefined) out.pt = p.prevSeasonTrophies;
  if (p.clanName) out.cn = p.clanName;

  const badge = stripPrefix(p.clanBadge, CLAN_BADGE_PREFIX);
  if (badge) out.cb = badge;

  if (p.armyType) out.at = p.armyType;
  if (p.attackCount !== undefined) out.ac = p.attackCount;
  if (p.threeStarCount !== undefined) out.ts = p.threeStarCount;
  if (p.defenseCount !== undefined) out.dc = p.defenseCount;

  if (p.heroes && p.heroes.length > 0) {
    out.h = p.heroes.map((h) => [h.hero, h.combo ?? null, h.pet ?? null]);
  }
  if (p.siegeMachine) out.sm = p.siegeMachine;
  if (p.superTroops && p.superTroops.length > 0) out.st = p.superTroops;

  const armyLink = stripPrefix(p.armyLink, ARMY_LINK_PREFIX);
  if (armyLink) out.al = armyLink;

  if (p.troops && p.troops.length > 0) out.tr = p.troops.map((u) => [u.name, u.count]);
  if (p.spells && p.spells.length > 0) out.sp = p.spells.map((u) => [u.name, u.count]);
  if (p.ccTroops && p.ccTroops.length > 0) out.ct = p.ccTroops.map((u) => [u.name, u.count]);
  if (p.ccSpells && p.ccSpells.length > 0) out.cs = p.ccSpells.map((u) => [u.name, u.count]);

  return out;
}

export function deserializePlayer(c: CompactPlayer): PlayerData {
  const p: PlayerData = {
    rank: c.r,
    name: c.n,
    tag: c.g,
    trophies: c.t,
    clanName: c.cn || '',
    clanBadge: restorePrefix(c.cb, CLAN_BADGE_PREFIX),
    armyType: c.at || '',
  };

  if (c.aw !== undefined) p.attackWins = c.aw;
  if (c.dw !== undefined) p.defenseWins = c.dw;
  if (c.pr !== undefined) p.prevSeasonRank = c.pr;
  if (c.pt !== undefined) p.prevSeasonTrophies = c.pt;
  if (c.ac !== undefined) p.attackCount = c.ac;
  if (c.ts !== undefined) p.threeStarCount = c.ts;
  if (c.dc !== undefined) p.defenseCount = c.dc;

  if (c.h) {
    p.heroes = c.h.map(([hero, combo, pet]) => ({ hero, combo, pet }));
  }
  if (c.sm) p.siegeMachine = c.sm;
  if (c.st) p.superTroops = c.st;
  if (c.al) p.armyLink = restorePrefix(c.al, ARMY_LINK_PREFIX);
  if (c.tr) p.troops = c.tr.map(([name, count]) => ({ name, count }));
  if (c.sp) p.spells = c.sp.map(([name, count]) => ({ name, count }));
  if (c.ct) p.ccTroops = c.ct.map(([name, count]) => ({ name, count }));
  if (c.cs) p.ccSpells = c.cs.map(([name, count]) => ({ name, count }));

  return p;
}

export function serializeArmyComp(comp: ArmyCompInput): CompactArmyComp {
  const out: CompactArmyComp = {};
  if (comp.heroes && comp.heroes.length > 0) {
    out.h = comp.heroes.map((h) => [h.name, h.equipment ?? null, h.pet ?? null]);
  }
  if (comp.troops && comp.troops.length > 0) {
    out.tr = comp.troops.map((u) => [u.name, u.count]);
  }
  if (comp.spells && comp.spells.length > 0) {
    out.sp = comp.spells.map((u) => [u.name, u.count]);
  }
  if (comp.siegeMachine) {
    out.sm = comp.siegeMachine;
  }
  if (comp.ccTroops && comp.ccTroops.length > 0) {
    out.ct = comp.ccTroops.map((u) => [u.name, u.count]);
  }
  if (comp.ccSpells && comp.ccSpells.length > 0) {
    out.cs = comp.ccSpells.map((u) => [u.name, u.count]);
  }
  return out;
}

export function deserializeArmyComp(c: CompactArmyComp): ArmyCompInput {
  return {
    heroes: (c.h || []).map(([name, equipment, pet]) => ({ name, equipment, pet })),
    troops: (c.tr || []).map(([name, count]) => ({ name, count })),
    spells: (c.sp || []).map(([name, count]) => ({ name, count })),
    siegeMachine: c.sm ?? null,
    ccTroops: (c.ct || []).map(([name, count]) => ({ name, count })),
    ccSpells: (c.cs || []).map(([name, count]) => ({ name, count })),
  };
}

export function serializeBattleEntry(b: BattleEntry): CompactBattleTuple {
  return [
    b.attack ? 1 : 0,
    b.stars,
    b.destructionPercentage,
    b.opponentName,
    b.battleTimestamp,
    b.battleTime || 0,
    b.armyType || '',
    stripPrefix(b.armyLink, ARMY_LINK_PREFIX) || '',
  ];
}

export function deserializeBattleEntry(row: CompactBattleTuple): BattleEntry {
  const entry: BattleEntry = {
    attack: row[0] === 1,
    battleType: 'legend',
    stars: row[1],
    destructionPercentage: row[2],
    opponentName: row[3],
    battleTimestamp: row[4],
  };
  if (row[5]) entry.battleTime = row[5];
  if (row[6]) entry.armyType = row[6];
  if (row[7]) entry.armyLink = restorePrefix(row[7], ARMY_LINK_PREFIX);
  return entry;
}
