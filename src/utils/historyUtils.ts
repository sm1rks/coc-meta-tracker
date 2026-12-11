import type {
  ArmyData,
  ClanCastleComboStat,
  MetaData,
  MetaViewsFile,
  PlayerData,
  TimeframeOption,
  UsageStat,
} from '../types.ts';
import { applyTrends, buildMetaSummary, type MetaSummary } from './trendUtils.ts';

export const LEGEND_RESET_UTC_HOUR = 5;

export interface StarCounter {
  count: number;
  threeStars: number;
}

export interface DailyArmyHeroStat {
  count: number;
  equipments: Record<string, number>;
  pets: Record<string, number>;
}

export interface ArmySampleComp {
  armyLink?: string;
  troops: { name: string; count: number }[];
  spells: { name: string; count: number }[];
  ccTroops: { name: string; count: number }[];
  ccSpells: { name: string; count: number }[];
}

export interface DailyArmyStat {
  battlesCount: number;
  threeStarCount: number;
  playerTags: string[];
  heroes: Record<string, DailyArmyHeroStat>;
  troopTotals: Record<string, number>;
  sampleComp?: ArmySampleComp;
}

export interface CCComboDailyStat {
  units: { name: string; count: number }[];
  count: number;
  threeStars: number;
}

export interface DailySnapshot {
  version: 1;
  legendDay: string;
  seasonId: string;
  updatedAt: string;
  playersAnalyzed: number;
  playerTags: string[];
  attacksAnalyzed: number;
  armies: Record<string, DailyArmyStat>;
  heroes: Record<string, { count: number }>;
  equipments: Record<string, Record<string, number>>;
  combos: Record<string, Record<string, StarCounter>>;
  pets: Record<string, Record<string, StarCounter>>;
  superTroops: Record<string, number>;
  siegeMachines: Record<string, StarCounter>;
  squads: Record<string, StarCounter>;
  spells: Record<string, StarCounter>;
  ccTroopCombos: Record<string, CCComboDailyStat>;
  ccSpells: Record<string, StarCounter>;
}

export interface SeasonArchiveStats extends DailySnapshot {
  startDay: string;
  endDay: string;
  daysCount: number;
}

export interface SeasonTop200Archive {
  version: 1;
  seasonId: string;
  finalizedAt: string;
  players: PlayerData[];
}

export interface LatestTop200Cache {
  version: 1;
  seasonId: string;
  updatedAt: string;
  players: PlayerData[];
}

export interface ArchivedSeasonMeta {
  seasonId: string;
  label: string;
  startDay: string;
  endDay: string;
  daysCount: number;
  attacksAnalyzed: number;
  hasTop200: boolean;
}

export interface HistoryIndex {
  version: 1;
  currentSeasonId: string;
  currentSeasonStartDay: string;
  lastEndedOfficialSeasonId?: string;
  pendingOfficialSeasonArchives?: Record<string, string>;
  lastUpdated: string;
  dailyDays: string[];
  archivedSeasons: ArchivedSeasonMeta[];
}

export interface OfficialSeasonEntry {
  id: string;
  resetLegendDay: string;
}

export interface ResolvedSeasonState {
  currentSeasonId: string;
  seasonStartDay: string;
  lastEndedOfficialSeasonId: string | null;
  officialSeasonMap: Record<string, string>;
  rolledOverFromSeasonId: string | null;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Parse a Clash of Clans battleTimestamp ("20261117T032347.000Z") or ISO timestamp into UTC milliseconds.
 */
export function parseCocTimestampMs(ts: string | undefined | null): number | null {
  if (!ts || typeof ts !== 'string') return null;
  const m = ts.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  if (m) {
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  }
  const parsed = Date.parse(ts);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Convert UTC milliseconds into a Legend Day key (YYYY-MM-DD), where Legend Day resets at 05:00 UTC.
 */
export function getLegendDayFromMs(ms: number): string {
  const shiftedMs = ms - LEGEND_RESET_UTC_HOUR * 60 * 60 * 1000;
  return new Date(shiftedMs).toISOString().slice(0, 10);
}

/**
 * Add signed days to an ISO date string (YYYY-MM-DD) in UTC.
 */
export function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utcMs = Date.UTC(y, m - 1, d) + deltaDays * 24 * 60 * 60 * 1000;
  return new Date(utcMs).toISOString().slice(0, 10);
}

/**
 * Advance a season ID ("YYYY-MM") by one calendar month.
 */
export function getNextSeasonId(seasonId: string): string {
  const match = seasonId.match(/^(\d{4})-(\d{2})$/);
  if (!match) return seasonId;
  let year = parseInt(match[1], 10);
  let month = parseInt(match[2], 10) + 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Format "YYYY-MM" as "Nov 2026" (or "YYYY-MM-DD" as "Mar 15 '27").
 */
export function formatSeasonLabel(seasonId: string): string {
  const monthMatch = seasonId.match(/^(\d{4})-(\d{2})$/);
  if (monthMatch) {
    const monthIdx = parseInt(monthMatch[2], 10) - 1;
    const monthName = MONTH_NAMES[monthIdx] || monthMatch[2];
    return `${monthName} ${monthMatch[1]}`;
  }
  const dayMatch = seasonId.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dayMatch) {
    const monthIdx = parseInt(dayMatch[2], 10) - 1;
    const monthName = MONTH_NAMES[monthIdx] || dayMatch[2];
    const dayNum = parseInt(dayMatch[3], 10);
    return `${monthName} ${dayNum} '${dayMatch[1].slice(2)}`;
  }
  return seasonId;
}

/**
 * Parse a CoC official season ID ("v2-2026-11-23T05:00:00Z", "2026-04-20", or "2026-01").
 */
export function parseOfficialSeasonId(id: string | undefined | null): OfficialSeasonEntry | null {
  if (!id || typeof id !== 'string') return null;
  const v2Match = id.match(/^v2-(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)$/);
  if (v2Match) {
    const ms = Date.parse(v2Match[1]);
    if (!Number.isNaN(ms)) {
      return { id, resetLegendDay: getLegendDayFromMs(ms) };
    }
  }
  const dayMatch = id.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (dayMatch) {
    return { id, resetLegendDay: dayMatch[1] };
  }
  const monthMatch = id.match(/^(\d{4}-\d{2})$/);
  if (monthMatch) {
    return { id, resetLegendDay: `${monthMatch[1]}-01` };
  }
  return null;
}

/**
 * Derive a clean, unique seasonId ("YYYY-MM", or "YYYY-MM-DD" on collision) from a cycle start Legend Day.
 */
export function deriveSeasonIdFromResetDay(resetLegendDay: string, existingSeasonIds: Set<string>): string {
  const midpointMonth = addDaysToIsoDate(resetLegendDay, 14).slice(0, 7);
  if (!existingSeasonIds.has(midpointMonth)) {
    return midpointMonth;
  }
  return resetLegendDay;
}

/**
 * Resolve current season and any newly completed season using CoC's /leagues/29000022/seasons list.
 */
export function resolveSeasonFromOfficialList(
  officialSeasonIds: string[],
  todayLegendDay: string,
  prevIndex: HistoryIndex | null,
  existingArchivedIds: string[] = []
): ResolvedSeasonState | null {
  const parsed = officialSeasonIds
    .map((id) => parseOfficialSeasonId(id))
    .filter((entry): entry is OfficialSeasonEntry => entry !== null && entry.resetLegendDay <= todayLegendDay)
    .sort((a, b) => a.resetLegendDay.localeCompare(b.resetLegendDay) || a.id.localeCompare(b.id));

  if (parsed.length === 0) return null;

  const latestOfficial = parsed[parsed.length - 1];
  const officialSeasonMap: Record<string, string> = {
    ...(prevIndex?.pendingOfficialSeasonArchives || {}),
  };

  const hadOfficialBaseline = Boolean(prevIndex?.lastEndedOfficialSeasonId);
  const isNewOfficialEnd = Boolean(prevIndex && latestOfficial.id !== prevIndex.lastEndedOfficialSeasonId);
  const rolloverOccurred = Boolean(
    prevIndex &&
      isNewOfficialEnd &&
      (hadOfficialBaseline || latestOfficial.resetLegendDay > (prevIndex.currentSeasonStartDay || todayLegendDay))
  );

  if (rolloverOccurred && prevIndex) {
    officialSeasonMap[prevIndex.currentSeasonId] = latestOfficial.id;
    const usedIds = new Set<string>([...existingArchivedIds, prevIndex.currentSeasonId]);
    const nextSeasonId = deriveSeasonIdFromResetDay(latestOfficial.resetLegendDay, usedIds);
    return {
      currentSeasonId: nextSeasonId,
      seasonStartDay: latestOfficial.resetLegendDay,
      lastEndedOfficialSeasonId: latestOfficial.id,
      officialSeasonMap,
      rolledOverFromSeasonId: prevIndex.currentSeasonId,
    };
  }

  if (prevIndex?.currentSeasonId) {
    return {
      currentSeasonId: prevIndex.currentSeasonId,
      seasonStartDay: prevIndex.currentSeasonStartDay || latestOfficial.resetLegendDay,
      lastEndedOfficialSeasonId: latestOfficial.id,
      officialSeasonMap,
      rolledOverFromSeasonId: null,
    };
  }

  return {
    currentSeasonId: deriveSeasonIdFromResetDay(latestOfficial.resetLegendDay, new Set(existingArchivedIds)),
    seasonStartDay: latestOfficial.resetLegendDay,
    lastEndedOfficialSeasonId: latestOfficial.id,
    officialSeasonMap,
    rolledOverFromSeasonId: null,
  };
}

/**
 * Determine current season ID from player profiles' legendStatistics.previousSeason.id.
 */
export function detectCurrentSeasonId(
  prevSeasonIds: (string | undefined | null)[],
  fallbackLegendDay: string
): { currentSeasonId: string; previousSeasonId: string | null } {
  const counts = new Map<string, number>();
  for (const id of prevSeasonIds) {
    if (typeof id === 'string' && /^\d{4}-\d{2}$/.test(id)) {
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  if (counts.size === 0) {
    return {
      currentSeasonId: fallbackLegendDay.slice(0, 7),
      previousSeasonId: null,
    };
  }
  let topPrevId = '';
  let topCount = -1;
  for (const [id, count] of counts.entries()) {
    if (count > topCount || (count === topCount && id > topPrevId)) {
      topPrevId = id;
      topCount = count;
    }
  }
  return {
    currentSeasonId: getNextSeasonId(topPrevId),
    previousSeasonId: topPrevId,
  };
}

/**
 * Create an empty DailySnapshot container for a Legend Day.
 */
export function createEmptyDailySnapshot(legendDay: string, seasonId: string, updatedAt: string): DailySnapshot {
  return {
    version: 1,
    legendDay,
    seasonId,
    updatedAt,
    playersAnalyzed: 0,
    playerTags: [],
    attacksAnalyzed: 0,
    armies: {},
    heroes: {},
    equipments: {},
    combos: {},
    pets: {},
    superTroops: {},
    siegeMachines: {},
    squads: {},
    spells: {},
    ccTroopCombos: {},
    ccSpells: {},
  };
}

/**
 * Decide whether a newly fetched day bucket should overwrite an existing daily snapshot on disk.
 * Allows backfilling late-day (11:55-11:58 PM) attacks into yesterday's file when attack count grows.
 */
export function shouldUpdateDailySnapshot(
  existing: DailySnapshot | null,
  incoming: DailySnapshot,
  todayLegendDay: string,
  minNewDayAttacks = 50
): boolean {
  const yesterdayLegendDay = addDaysToIsoDate(todayLegendDay, -1);
  if (incoming.legendDay !== todayLegendDay && incoming.legendDay !== yesterdayLegendDay) {
    return false;
  }

  if (!existing) {
    if (incoming.legendDay === todayLegendDay) {
      return incoming.attacksAnalyzed > 0;
    }
    return incoming.attacksAnalyzed >= minNewDayAttacks;
  }

  if (incoming.legendDay === todayLegendDay) {
    if (incoming.attacksAnalyzed >= existing.attacksAnalyzed) return true;
    return incoming.updatedAt > existing.updatedAt && incoming.attacksAnalyzed >= existing.attacksAnalyzed * 0.8;
  }

  return incoming.attacksAnalyzed > existing.attacksAnalyzed;
}

/**
 * Preserve the previous season ID when backfilling yesterday's snapshot right after a season reset.
 */
export function resolveDaySeasonId(
  legendDay: string,
  todayLegendDay: string,
  existingSnapshot: DailySnapshot | null,
  currentSeasonId: string,
  prevIndexSeasonId: string | null,
  currentSeasonStartDay?: string
): string {
  if (existingSnapshot?.seasonId) {
    return existingSnapshot.seasonId;
  }
  if (prevIndexSeasonId && prevIndexSeasonId !== currentSeasonId) {
    const boundaryDay = currentSeasonStartDay || todayLegendDay;
    if (legendDay < boundaryDay) {
      return prevIndexSeasonId;
    }
  }
  return currentSeasonId;
}

function mergeStarCounterMap(target: Record<string, StarCounter>, source: Record<string, StarCounter> = {}): void {
  for (const [key, val] of Object.entries(source)) {
    if (!target[key]) target[key] = { count: 0, threeStars: 0 };
    target[key].count += val.count || 0;
    target[key].threeStars += val.threeStars || 0;
  }
}

interface MergedBucketState {
  playerTags: Set<string>;
  attacksAnalyzed: number;
  armies: Record<
    string,
    {
      battlesCount: number;
      threeStarCount: number;
      playerTags: Set<string>;
      heroes: Record<string, DailyArmyHeroStat>;
      troopTotals: Record<string, number>;
      sampleComp?: ArmySampleComp;
    }
  >;
  heroes: Record<string, { count: number }>;
  equipments: Record<string, Record<string, number>>;
  combos: Record<string, Record<string, StarCounter>>;
  pets: Record<string, Record<string, StarCounter>>;
  superTroops: Record<string, number>;
  siegeMachines: Record<string, StarCounter>;
  squads: Record<string, StarCounter>;
  spells: Record<string, StarCounter>;
  ccTroopCombos: Record<string, CCComboDailyStat>;
  ccSpells: Record<string, StarCounter>;
}

function mergeSnapshotsRaw(snapshots: DailySnapshot[]): MergedBucketState {
  const sorted = [...snapshots].sort((a, b) => a.legendDay.localeCompare(b.legendDay));
  const state: MergedBucketState = {
    playerTags: new Set<string>(),
    attacksAnalyzed: 0,
    armies: {},
    heroes: {},
    equipments: {},
    combos: {},
    pets: {},
    superTroops: {},
    siegeMachines: {},
    squads: {},
    spells: {},
    ccTroopCombos: {},
    ccSpells: {},
  };

  for (const snap of sorted) {
    state.attacksAnalyzed += snap.attacksAnalyzed || 0;
    for (const tag of snap.playerTags || []) {
      state.playerTags.add(tag);
    }

    for (const [armyName, a] of Object.entries(snap.armies || {})) {
      if (!state.armies[armyName]) {
        state.armies[armyName] = {
          battlesCount: 0,
          threeStarCount: 0,
          playerTags: new Set<string>(),
          heroes: {},
          troopTotals: {},
        };
      }
      const dst = state.armies[armyName];
      dst.battlesCount += a.battlesCount || 0;
      dst.threeStarCount += a.threeStarCount || 0;
      for (const tag of a.playerTags || []) {
        dst.playerTags.add(tag);
      }
      for (const [hName, hStat] of Object.entries(a.heroes || {})) {
        if (!dst.heroes[hName]) {
          dst.heroes[hName] = { count: 0, equipments: {}, pets: {} };
        }
        dst.heroes[hName].count += hStat.count || 0;
        for (const [eqKey, eqCount] of Object.entries(hStat.equipments || {})) {
          dst.heroes[hName].equipments[eqKey] = (dst.heroes[hName].equipments[eqKey] || 0) + eqCount;
        }
        for (const [petKey, petCount] of Object.entries(hStat.pets || {})) {
          dst.heroes[hName].pets[petKey] = (dst.heroes[hName].pets[petKey] || 0) + petCount;
        }
      }
      for (const [tName, tCount] of Object.entries(a.troopTotals || {})) {
        dst.troopTotals[tName] = (dst.troopTotals[tName] || 0) + tCount;
      }
      if (a.sampleComp) {
        dst.sampleComp = a.sampleComp;
      }
    }

    for (const [hName, hStat] of Object.entries(snap.heroes || {})) {
      if (!state.heroes[hName]) state.heroes[hName] = { count: 0 };
      state.heroes[hName].count += hStat.count || 0;
    }

    for (const [hName, eqMap] of Object.entries(snap.equipments || {})) {
      if (!state.equipments[hName]) state.equipments[hName] = {};
      for (const [eqName, count] of Object.entries(eqMap)) {
        state.equipments[hName][eqName] = (state.equipments[hName][eqName] || 0) + count;
      }
    }

    for (const [hName, comboMap] of Object.entries(snap.combos || {})) {
      if (!state.combos[hName]) state.combos[hName] = {};
      mergeStarCounterMap(state.combos[hName], comboMap);
    }

    for (const [hName, petMap] of Object.entries(snap.pets || {})) {
      if (!state.pets[hName]) state.pets[hName] = {};
      mergeStarCounterMap(state.pets[hName], petMap);
    }

    for (const [stName, count] of Object.entries(snap.superTroops || {})) {
      state.superTroops[stName] = (state.superTroops[stName] || 0) + count;
    }

    mergeStarCounterMap(state.siegeMachines, snap.siegeMachines);
    mergeStarCounterMap(state.squads, snap.squads);
    mergeStarCounterMap(state.spells, snap.spells);
    mergeStarCounterMap(state.ccSpells, snap.ccSpells);

    for (const [ccKey, ccStat] of Object.entries(snap.ccTroopCombos || {})) {
      if (!state.ccTroopCombos[ccKey]) {
        state.ccTroopCombos[ccKey] = {
          units: ccStat.units,
          count: 0,
          threeStars: 0,
        };
      }
      state.ccTroopCombos[ccKey].count += ccStat.count || 0;
      state.ccTroopCombos[ccKey].threeStars += ccStat.threeStars || 0;
    }
  }

  return state;
}

/**
 * Collapse all daily snapshots belonging to a finished season into one compact SeasonArchiveStats object.
 */
export function mergeSnapshotsToSeasonArchive(
  seasonId: string,
  snapshots: DailySnapshot[],
  updatedAt: string
): SeasonArchiveStats {
  const sorted = [...snapshots].sort((a, b) => a.legendDay.localeCompare(b.legendDay));
  const merged = mergeSnapshotsRaw(sorted);
  const startDay = sorted[0]?.legendDay || `${seasonId}-01`;
  const endDay = sorted[sorted.length - 1]?.legendDay || startDay;

  const armies: Record<string, DailyArmyStat> = {};
  for (const [name, a] of Object.entries(merged.armies)) {
    armies[name] = {
      battlesCount: a.battlesCount,
      threeStarCount: a.threeStarCount,
      playerTags: Array.from(a.playerTags),
      heroes: a.heroes,
      troopTotals: a.troopTotals,
      sampleComp: a.sampleComp,
    };
  }

  return {
    version: 1,
    legendDay: endDay,
    seasonId,
    updatedAt,
    startDay,
    endDay,
    daysCount: sorted.length,
    playersAnalyzed: merged.playerTags.size,
    playerTags: Array.from(merged.playerTags),
    attacksAnalyzed: merged.attacksAnalyzed,
    armies,
    heroes: merged.heroes,
    equipments: merged.equipments,
    combos: merged.combos,
    pets: merged.pets,
    superTroops: merged.superTroops,
    siegeMachines: merged.siegeMachines,
    squads: merged.squads,
    spells: merged.spells,
    ccTroopCombos: merged.ccTroopCombos,
    ccSpells: merged.ccSpells,
  };
}

/**
 * Combine official end-of-season rankings API items with the latest cached Top 200 player armies.
 */
export function mergeFinalSeasonRankings(officialItems: any[] | null | undefined, cachedTop200: PlayerData[]): PlayerData[] {
  if (!officialItems || officialItems.length === 0) {
    return [...cachedTop200].sort((a, b) => a.rank - b.rank);
  }

  const cachedByTag = new Map<string, PlayerData>();
  for (const p of cachedTop200) {
    cachedByTag.set(p.tag, p);
  }

  const merged: PlayerData[] = [];
  for (let i = 0; i < officialItems.length; i++) {
    const item = officialItems[i];
    const cached = cachedByTag.get(item.tag);
    const rank = item.rank ?? (cached?.rank || i + 1);
    const trophies = item.trophies ?? (cached?.trophies || 0);
    if (cached) {
      merged.push({
        ...cached,
        rank,
        trophies,
        name: item.name || cached.name,
        clanName: item.clan?.name ?? cached.clanName,
      });
    } else {
      const badgeSmall = item.clan?.badgeUrls?.small;
      merged.push({
        rank,
        name: item.name || item.tag,
        tag: item.tag,
        trophies,
        clanName: item.clan?.name || '',
        clanBadge: badgeSmall ? 'https://images.weserv.nl/?url=' + encodeURIComponent(badgeSmall) + '&w=32&h=32' : '',
        armyType: 'Unknown',
      });
    }
  }

  return merged.sort((a, b) => a.rank - b.rank).slice(0, 200);
}

/**
 * Prune daily snapshots older than `keepDays` unless they belong to `currentSeasonId`.
 */
export function pruneOldDailySnapshots(
  allSnapshots: DailySnapshot[],
  todayLegendDay: string,
  currentSeasonId: string,
  keepDays = 37
): { kept: DailySnapshot[]; prunedDays: string[] } {
  const cutoffDate = addDaysToIsoDate(todayLegendDay, -(keepDays - 1));
  const kept: DailySnapshot[] = [];
  const prunedDays: string[] = [];

  for (const snap of allSnapshots) {
    if (snap.seasonId === currentSeasonId || snap.legendDay >= cutoffDate) {
      kept.push(snap);
    } else {
      prunedDays.push(snap.legendDay);
    }
  }

  return { kept, prunedDays };
}

function formatStarStats(counterMap: Record<string, StarCounter>, denominator: number): UsageStat[] {
  const list: UsageStat[] = [];
  for (const [name, stat] of Object.entries(counterMap)) {
    const usagePct = denominator ? (stat.count / denominator) * 100 : 0;
    if (usagePct > 0) {
      list.push({
        name,
        usage: parseFloat(usagePct.toFixed(1)),
        threeStarCount: stat.threeStars,
        threeStarRate: stat.count > 0 ? parseFloat(((stat.threeStars / stat.count) * 100).toFixed(1)) : 0,
      });
    }
  }
  return list.sort((a, b) => b.usage - a.usage);
}

export interface AggregateOptions {
  topPlayers: PlayerData[];
  lastUpdated: string;
  knownEquipment: Record<string, string[]>;
  superTroopSet: Set<string>;
  siegeMachineSet: Set<string>;
  timeframeId: string;
  timeframeLabel: string;
  seasonId?: string;
  isArchived?: boolean;
  daysIncludedOverride?: number;
  baselineSummary?: MetaSummary | null;
}

/**
 * Aggregate one or more DailySnapshots (or a SeasonArchiveStats) into a render-ready MetaData object.
 * Armies and Super Troops use attack-based percentages so multi-day windows remain cleanly additive.
 */
export function aggregateSnapshotsToMetaData(snapshots: DailySnapshot[], opts: AggregateOptions): MetaData {
  const merged = mergeSnapshotsRaw(snapshots);
  const attacksAnalyzed = merged.attacksAnalyzed;
  const playersAnalyzed = merged.playerTags.size > 0 ? merged.playerTags.size : opts.topPlayers.length;

  const formattedArmies: ArmyData[] = [];
  for (const [armyName, armyStat] of Object.entries(merged.armies)) {
    if (armyStat.battlesCount <= 0) continue;

    const topHeroes = Object.entries(armyStat.heroes)
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 4)
      .map(([hName, hStat]) => {
        const topEq = Object.entries(hStat.equipments).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
        const topPet = Object.entries(hStat.pets).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
        return { name: hName, equipment: topEq, pet: topPet };
      });

    const topSecondaryTroops = Object.entries(armyStat.troopTotals)
      .filter(([name]) => opts.superTroopSet.has(name))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([name]) => name);

    const topSiegeMachine =
      Object.entries(armyStat.troopTotals)
        .filter(([name]) => opts.siegeMachineSet.has(name))
        .sort((a, b) => b[1] - a[1])[0]?.[0] || null;

    const representativePlayer = opts.topPlayers.find((p) => p.armyType === armyName);
    const sample = armyStat.sampleComp;
    const battlesCount = armyStat.battlesCount;
    const threeStarCount = armyStat.threeStarCount;
    const threeStarRate = battlesCount > 0 ? parseFloat(((threeStarCount / battlesCount) * 100).toFixed(1)) : 0;
    const playerCount = armyStat.playerTags.size;

    formattedArmies.push({
      name: armyName,
      usage: attacksAnalyzed > 0 ? (battlesCount / attacksAnalyzed) * 100 : 0,
      count: playerCount,
      battlesCount,
      threeStarCount,
      threeStarRate,
      playerCount,
      armyLink: representativePlayer?.armyLink || sample?.armyLink,
      topHeroes,
      topSecondaryTroops,
      topSiegeMachine,
      troops: representativePlayer?.troops?.length ? representativePlayer.troops : sample?.troops || [],
      spells: representativePlayer?.spells?.length ? representativePlayer.spells : sample?.spells || [],
      ccTroops: representativePlayer?.ccTroops?.length ? representativePlayer.ccTroops : sample?.ccTroops || [],
      ccSpells: representativePlayer?.ccSpells?.length ? representativePlayer.ccSpells : sample?.ccSpells || [],
    });
  }
  formattedArmies.sort((a, b) => b.usage - a.usage);

  const outputData: MetaData = {
    lastUpdated: opts.lastUpdated,
    seasonId: opts.seasonId,
    timeframeId: opts.timeframeId,
    timeframeLabel: opts.timeframeLabel,
    daysIncluded: opts.daysIncludedOverride ?? snapshots.length,
    isArchived: opts.isArchived,
    playersAnalyzed,
    attacksAnalyzed,
    armies: formattedArmies,
    heroes: [],
    equipments: [],
    combos: [],
    pets: [],
    superTroops: [],
    siegeMachines: [],
    squads: [],
    spells: [],
    ccTroopCombos: [],
    ccSpells: [],
    topPlayers: opts.topPlayers,
  };

  for (const [stName, count] of Object.entries(merged.superTroops)) {
    const usagePct = attacksAnalyzed > 0 ? (count / attacksAnalyzed) * 100 : 0;
    if (usagePct > 0) {
      outputData.superTroops.push({
        name: stName,
        usage: parseFloat(usagePct.toFixed(1)),
      });
    }
  }
  outputData.superTroops.sort((a, b) => b.usage - a.usage);

  outputData.siegeMachines = formatStarStats(merged.siegeMachines, attacksAnalyzed);
  outputData.squads = formatStarStats(merged.squads, attacksAnalyzed);
  outputData.spells = formatStarStats(merged.spells, attacksAnalyzed);
  outputData.ccSpells = formatStarStats(merged.ccSpells, attacksAnalyzed);

  outputData.ccTroopCombos = Object.entries(merged.ccTroopCombos)
    .map(([key, stat]): ClanCastleComboStat => ({
      key,
      units: stat.units,
      count: stat.count,
      usage: parseFloat((attacksAnalyzed > 0 ? (stat.count / attacksAnalyzed) * 100 : 0).toFixed(1)),
      threeStarCount: stat.threeStars,
      threeStarRate: stat.count > 0 ? parseFloat(((stat.threeStars / stat.count) * 100).toFixed(1)) : 0,
    }))
    .filter((c) => c.usage > 0)
    .sort((a, b) => b.usage - a.usage)
    .slice(0, 10);

  // Ensure every known hero & equipment has an entry (even 0%), preserving HeroCard consistency
  const allHeroNames = new Set<string>([...Object.keys(opts.knownEquipment), ...Object.keys(merged.heroes)]);
  for (const heroName of allHeroNames) {
    const heroCount = merged.heroes[heroName]?.count || 0;
    const usagePct = attacksAnalyzed > 0 ? (heroCount / attacksAnalyzed) * 100 : 0;
    outputData.heroes.push({ name: heroName, usage: parseFloat(usagePct.toFixed(1)) });

    const eqNames = new Set<string>([
      ...(opts.knownEquipment[heroName] || []),
      ...Object.keys(merged.equipments[heroName] || {}),
    ]);
    for (const eqName of eqNames) {
      const count = merged.equipments[heroName]?.[eqName] || 0;
      const eqUsage = heroCount > 0 ? (count / heroCount) * 100 : 0;
      outputData.equipments.push({
        hero: heroName,
        name: eqName,
        usage: parseFloat(eqUsage.toFixed(1)),
      });
    }

    const heroCombos = merged.combos[heroName] || {};
    for (const [comboName, stat] of Object.entries(heroCombos)) {
      if (stat.count > 0) {
        const comboUsage = heroCount > 0 ? (stat.count / heroCount) * 100 : 0;
        outputData.combos.push({
          hero: heroName,
          name: comboName,
          usage: parseFloat(comboUsage.toFixed(1)),
          threeStarCount: stat.threeStars,
          threeStarRate: parseFloat(((stat.threeStars / stat.count) * 100).toFixed(1)),
        });
      }
    }

    const heroPets = merged.pets[heroName] || {};
    for (const [petName, stat] of Object.entries(heroPets)) {
      if (stat.count > 0) {
        const petUsage = heroCount > 0 ? (stat.count / heroCount) * 100 : 0;
        outputData.pets.push({
          hero: heroName,
          name: petName,
          usage: parseFloat(petUsage.toFixed(1)),
          threeStarCount: stat.threeStars,
          threeStarRate: parseFloat(((stat.threeStars / stat.count) * 100).toFixed(1)),
        });
      }
    }
  }

  if (opts.baselineSummary) {
    applyTrends(outputData, opts.baselineSummary);
  }

  return outputData;
}

export interface ArchivedSeasonBundle {
  stats: SeasonArchiveStats;
  top200?: SeasonTop200Archive | null;
}

export interface BuildMetaViewsInput {
  dailySnapshots: DailySnapshot[];
  archivedSeasons: ArchivedSeasonBundle[];
  currentSeasonId: string;
  liveTopPlayers: PlayerData[];
  lastUpdated: string;
  knownEquipment: Record<string, string[]>;
  superTroopSet: Set<string>;
  siegeMachineSet: Set<string>;
  fallbackPrevSummary?: MetaSummary | null;
}

/**
 * Build the full MetaViewsFile containing Current Season (default), 1D, 7D, 14D, 30D, and Past Seasons.
 */
export function buildMetaViews(input: BuildMetaViewsInput): MetaViewsFile {
  const sortedDaily = [...input.dailySnapshots].sort((a, b) => a.legendDay.localeCompare(b.legendDay));
  const latestDay = sortedDaily[sortedDaily.length - 1]?.legendDay || getLegendDayFromMs(Date.now());
  const sharedOpts = {
    lastUpdated: input.lastUpdated,
    knownEquipment: input.knownEquipment,
    superTroopSet: input.superTroopSet,
    siegeMachineSet: input.siegeMachineSet,
  };

  const views: Record<string, MetaData> = {};
  const rollingOptions: TimeframeOption[] = [];

  for (const days of [1, 7, 14, 30]) {
    const id = `${days}d`;
    const label = days === 1 ? '1 Day' : `${days} Days`;
    const startDay = addDaysToIsoDate(latestDay, -(days - 1));
    const windowSnaps = sortedDaily.filter((s) => s.legendDay >= startDay && s.legendDay <= latestDay);

    const prevEnd = addDaysToIsoDate(startDay, -1);
    const prevStart = addDaysToIsoDate(startDay, -days);
    const prevWindowSnaps = sortedDaily.filter((s) => s.legendDay >= prevStart && s.legendDay <= prevEnd);

    let baselineSummary: MetaSummary | null = input.fallbackPrevSummary ?? null;
    if (prevWindowSnaps.length > 0) {
      baselineSummary = buildMetaSummary(
        aggregateSnapshotsToMetaData(prevWindowSnaps, {
          ...sharedOpts,
          topPlayers: [],
          timeframeId: `${id}-prev`,
          timeframeLabel: label,
        })
      );
    } else if (windowSnaps.length >= 2) {
      baselineSummary = buildMetaSummary(
        aggregateSnapshotsToMetaData(windowSnaps.slice(0, -1), {
          ...sharedOpts,
          topPlayers: [],
          timeframeId: `${id}-prev`,
          timeframeLabel: label,
        })
      );
    }

    const meta = aggregateSnapshotsToMetaData(windowSnaps, {
      ...sharedOpts,
      topPlayers: input.liveTopPlayers,
      timeframeId: id,
      timeframeLabel: label,
      seasonId: input.currentSeasonId,
      isArchived: false,
      baselineSummary,
    });
    views[id] = meta;
    rollingOptions.push({
      id,
      slug: id,
      kind: 'rolling',
      label,
      topLine: String(days),
      bottomLine: days === 1 ? 'Day' : 'Days',
      daysIncluded: windowSnaps.length,
      requiredDays: days,
      isAvailable: windowSnaps.length >= days,
      attacksAnalyzed: meta.attacksAnalyzed,
      hasTop200: false,
    });
  }

  // Current Season (Default)
  const seasonSnaps = sortedDaily.filter((s) => s.seasonId === input.currentSeasonId);
  const activeSeasonSnaps =
    seasonSnaps.length > 0 ? seasonSnaps : sortedDaily.length > 0 ? [sortedDaily[sortedDaily.length - 1]] : [];

  let seasonBaseline: MetaSummary | null = input.fallbackPrevSummary ?? null;
  if (activeSeasonSnaps.length >= 2) {
    seasonBaseline = buildMetaSummary(
      aggregateSnapshotsToMetaData(activeSeasonSnaps.slice(0, -1), {
        ...sharedOpts,
        topPlayers: [],
        timeframeId: 'season-prev',
        timeframeLabel: formatSeasonLabel(input.currentSeasonId),
      })
    );
  }

  const currentSeasonLabel = formatSeasonLabel(input.currentSeasonId);
  const currentSeasonMeta = aggregateSnapshotsToMetaData(activeSeasonSnaps, {
    ...sharedOpts,
    topPlayers: input.liveTopPlayers,
    timeframeId: 'season',
    timeframeLabel: currentSeasonLabel,
    seasonId: input.currentSeasonId,
    isArchived: false,
    baselineSummary: seasonBaseline,
  });
  views['season'] = currentSeasonMeta;

  const currentSeasonOption: TimeframeOption = {
    id: 'season',
    slug: '',
    kind: 'current-season',
    label: currentSeasonLabel,
    topLine: 'Season',
    bottomLine: currentSeasonLabel,
    seasonId: input.currentSeasonId,
    daysIncluded: activeSeasonSnaps.length,
    isAvailable: true,
    attacksAnalyzed: currentSeasonMeta.attacksAnalyzed,
    hasTop200: true,
  };

  // Archived Past Seasons (newest first)
  const sortedArchived = [...input.archivedSeasons]
    .filter((a) => a.stats.seasonId !== input.currentSeasonId)
    .sort((a, b) => b.stats.seasonId.localeCompare(a.stats.seasonId));

  const archivedOptions: TimeframeOption[] = [];
  for (let i = 0; i < sortedArchived.length; i++) {
    const { stats, top200 } = sortedArchived[i];
    const seasonId = stats.seasonId;
    const id = `season-${seasonId}`;
    const label = formatSeasonLabel(seasonId);
    const prevArchived = sortedArchived[i + 1];

    let archivedBaseline: MetaSummary | null = null;
    if (prevArchived) {
      archivedBaseline = buildMetaSummary(
        aggregateSnapshotsToMetaData([prevArchived.stats], {
          ...sharedOpts,
          lastUpdated: prevArchived.stats.updatedAt,
          topPlayers: [],
          timeframeId: `${id}-prev`,
          timeframeLabel: formatSeasonLabel(prevArchived.stats.seasonId),
          seasonId: prevArchived.stats.seasonId,
          isArchived: true,
          daysIncludedOverride: prevArchived.stats.daysCount,
        })
      );
    }

    const topPlayers = top200?.players || [];
    const archivedMeta = aggregateSnapshotsToMetaData([stats], {
      ...sharedOpts,
      lastUpdated: stats.updatedAt,
      topPlayers,
      timeframeId: id,
      timeframeLabel: label,
      seasonId,
      isArchived: true,
      daysIncludedOverride: stats.daysCount,
      baselineSummary: archivedBaseline,
    });
    views[id] = archivedMeta;
    archivedOptions.push({
      id,
      slug: id,
      kind: 'past-season',
      label,
      topLine: 'Season',
      bottomLine: label,
      seasonId,
      daysIncluded: stats.daysCount,
      isAvailable: true,
      attacksAnalyzed: archivedMeta.attacksAnalyzed,
      hasTop200: topPlayers.length > 0,
    });
  }

  return {
    version: 1,
    lastUpdated: input.lastUpdated,
    currentSeasonId: input.currentSeasonId,
    defaultTimeframeId: 'season',
    timeframes: [...rollingOptions, currentSeasonOption, ...archivedOptions],
    views,
  };
}
