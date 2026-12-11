import fs from 'fs';
import path from 'path';
import type { MetaData, MetaViewsFile, TimeframeOption } from '../types.ts';
import { formatSeasonLabel } from './historyUtils.ts';

let cachedViewsPath: string | null = null;
let cachedViewsMtime = -1;
let cachedViews: MetaViewsFile | null = null;

export function getMetaData(): MetaData | null {
  const dataPath = path.join(process.cwd(), 'data', 'meta.json');
  let metaData: MetaData | null = null;

  try {
    if (fs.existsSync(dataPath)) {
      metaData = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));
    }
  } catch (e) {
    console.error("Error reading meta data:", e);
  }

  return metaData;
}

export function getMetaViews(): MetaViewsFile | null {
  const viewsPath = path.join(process.cwd(), 'data', 'meta-views.json');
  try {
    if (fs.existsSync(viewsPath)) {
      const mtime = fs.statSync(viewsPath).mtimeMs;
      if (cachedViews && cachedViewsPath === viewsPath && cachedViewsMtime === mtime) {
        return cachedViews;
      }
      const parsed = JSON.parse(fs.readFileSync(viewsPath, 'utf-8')) as MetaViewsFile;
      cachedViewsPath = viewsPath;
      cachedViewsMtime = mtime;
      cachedViews = parsed;
      return parsed;
    }
  } catch (e) {
    console.error("Error reading meta views:", e);
  }

  // Fallback for environments that only have legacy data/meta.json
  const fallbackMeta = getMetaData();
  if (!fallbackMeta) return null;

  const seasonId =
    fallbackMeta.seasonId ||
    (fallbackMeta.lastUpdated && /^\d{4}-\d{2}/.test(fallbackMeta.lastUpdated)
      ? fallbackMeta.lastUpdated.slice(0, 7)
      : new Date().toISOString().slice(0, 7));
  const seasonLabel = formatSeasonLabel(seasonId);

  const timeframes: TimeframeOption[] = [
    {
      id: '1d',
      slug: '1d',
      kind: 'rolling',
      label: '1 Day',
      topLine: '1',
      bottomLine: 'Day',
      daysIncluded: 1,
      requiredDays: 1,
      isAvailable: true,
      attacksAnalyzed: fallbackMeta.attacksAnalyzed,
      hasTop200: false,
    },
    {
      id: '7d',
      slug: '7d',
      kind: 'rolling',
      label: '7 Days',
      topLine: '7',
      bottomLine: 'Days',
      daysIncluded: 1,
      requiredDays: 7,
      isAvailable: false,
      attacksAnalyzed: fallbackMeta.attacksAnalyzed,
      hasTop200: false,
    },
    {
      id: '14d',
      slug: '14d',
      kind: 'rolling',
      label: '14 Days',
      topLine: '14',
      bottomLine: 'Days',
      daysIncluded: 1,
      requiredDays: 14,
      isAvailable: false,
      attacksAnalyzed: fallbackMeta.attacksAnalyzed,
      hasTop200: false,
    },
    {
      id: '30d',
      slug: '30d',
      kind: 'rolling',
      label: '30 Days',
      topLine: '30',
      bottomLine: 'Days',
      daysIncluded: 1,
      requiredDays: 30,
      isAvailable: false,
      attacksAnalyzed: fallbackMeta.attacksAnalyzed,
      hasTop200: false,
    },
    {
      id: 'season',
      slug: '',
      kind: 'current-season',
      label: seasonLabel,
      topLine: 'Season',
      bottomLine: seasonLabel,
      seasonId,
      daysIncluded: 1,
      isAvailable: true,
      attacksAnalyzed: fallbackMeta.attacksAnalyzed,
      hasTop200: true,
    },
  ];

  const views: Record<string, MetaData> = {};
  for (const tf of timeframes) {
    views[tf.id] = {
      ...fallbackMeta,
      seasonId,
      timeframeId: tf.id,
      timeframeLabel: tf.label,
      daysIncluded: tf.daysIncluded,
      isArchived: false,
    };
  }

  return {
    version: 1,
    lastUpdated: fallbackMeta.lastUpdated,
    currentSeasonId: seasonId,
    defaultTimeframeId: 'season',
    timeframes,
    views,
  };
}

export function getTimeframeMeta(views: MetaViewsFile, timeframeId: string): MetaData {
  return views.views[timeframeId] || views.views[views.defaultTimeframeId];
}

// Troops that primarily serve as cleanup/follow-up in dedicated Fireball Value attacks
const FIREBALL_VALUE_TROOPS = new Set([
  "Ruin Witch",
  "Rocket Balloon",
  "Super Minion",
  "Rocket Balloon & Super Minion",
  "Furnace",
  "Healer"
]);

// Helper to get overarching archetype name by stripping opener/equipment prefixes
export function getCoreArmyName(fullName: string): string {
  const hasFireball = fullName.includes("Fireball");
  let name = fullName;
  const prefixes = [
    "Royal Champion Charge",
    "Dragon Duke Charge",
    "Queen Charge",
    "Flame Blower",
    "Fireball",
    "Rocket Backpack"
  ];
  let changed = true;
  while (changed) {
    changed = false;
    for (const prefix of prefixes) {
      if (name.startsWith(prefix + " ")) {
        name = name.slice(prefix.length + 1).trim();
        changed = true;
      } else if (name === prefix) {
        name = "";
        changed = true;
      }
    }
  }
  const baseTroop = name || "Unknown";
  if (hasFireball && (FIREBALL_VALUE_TROOPS.has(baseTroop) || baseTroop === "Unknown")) {
    return "Fireball Value";
  }
  return baseTroop;
}

