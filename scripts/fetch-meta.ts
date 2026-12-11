import fs from 'fs';
import path from 'path';
import 'dotenv/config';
import { EquipmentMap, HeroMap } from '../src/data/equipmentMap.js';
import { TroopMap, SpellMap, PetMap, ALL_SIEGE_MACHINES, ALL_SUPER_TROOPS, ALL_SQUADS } from '../src/data/UnitMap.js';
import { resolveTroopHousingSpace, expandSquadTroops } from '../src/utils/squadUtils.js';
import { buildMetaSummary, isValidTrendBaseline, type MetaSummary } from '../src/utils/trendUtils.js';
import {
  addDaysToIsoDate,
  buildMetaViews,
  createEmptyDailySnapshot,
  detectCurrentSeasonId,
  getLegendDayFromMs,
  mergeFinalSeasonRankings,
  mergeSnapshotsToSeasonArchive,
  parseCocTimestampMs,
  pruneOldDailySnapshots,
  resolveDaySeasonId,
  resolveSeasonFromOfficialList,
  shouldUpdateDailySnapshot,
  type ArchivedSeasonBundle,
  type ArmySampleComp,
  type DailySnapshot,
  type HistoryIndex,
  type LatestTop200Cache,
  type SeasonArchiveStats,
  type SeasonTop200Archive,
} from '../src/utils/historyUtils.js';
import type { BattleEntry, MetaData, PlayerData } from '../src/types.js';

// Dynamically build housing space lookup from static_data.json
const staticDataPath = path.join(process.cwd(), 'data', 'static_data.json');
let staticData: any = {};
if (fs.existsSync(staticDataPath)) {
  try {
    staticData = JSON.parse(fs.readFileSync(staticDataPath, 'utf8'));
  } catch (err) {
    console.warn("Could not read static_data.json, using fallback housing spaces", err);
  }
}

const TROOP_HOUSING_SPACES: Record<string, number> = {};
for (const troop of staticData.troops || []) {
  if (troop.name) {
    TROOP_HOUSING_SPACES[troop.name] = resolveTroopHousingSpace(troop);
  }
}

const SPELL_HOUSING_SPACES: Record<string, number> = {};
for (const spell of staticData.spells || []) {
  if (spell.name) {
    SPELL_HOUSING_SPACES[spell.name] = spell.housing_space ?? 1;
  }
}

const API_KEY = process.env.COC_API_KEY;
const BASE_URL = 'https://cocproxy.royaleapi.dev/v1';

// Ensure the data directory exists
const dir = path.join(process.cwd(), 'data');
if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

if (!API_KEY) {
  console.error("Missing COC_API_KEY in .env file. Please add it to fetch real data.");
  process.exit(1);
}

async function fetchWithRetry(url: string, retries = 7) {

  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${API_KEY}` } });
      
      if (res.status === 429) {
        const delay = Math.min(30000, (i + 1) * 3000 + Math.floor(Math.random() * 1000));
        console.log(`Rate limited (429). Waiting ${(delay / 1000).toFixed(1)}s before retry (${i + 1}/${retries})...`);
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      
      if (!res.ok) {
        // If it's a 403 (Forbidden) or 404 (Not Found), it's a hard fail
        if (res.status === 403 || res.status === 404) {
          throw new Error(`API Error: ${res.status} ${await res.text()}`);
        }
        
        // For 500, 502, 503, 504, 520 or any other server error, use exponential backoff
        const delay = Math.min(30000, Math.pow(2, i) * 2000 + Math.floor(Math.random() * 1000));
        console.log(`Received ${res.status}. Retrying in ${(delay / 1000).toFixed(1)}s (${i + 1}/${retries})...`);
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      
      const data = await res.json();
      return data;
    } catch (e: any) {
      if (i === retries - 1) throw e;
      const delay = Math.min(30000, Math.pow(2, i) * 2000 + Math.floor(Math.random() * 1000));
      console.log(`Network error: ${e.message}. Retrying in ${(delay / 1000).toFixed(1)}s (${i + 1}/${retries})...`);
      await new Promise(r => setTimeout(r, delay));
    }
  }
  throw new Error(`Failed to fetch ${url} after ${retries} retries`);
}

function mergeCounts(
  attacks: any[],
  key: "troopCounts" | "mainTroopCounts" | "ccTroopCounts" | "mainSpellCounts" | "ccSpellCounts",
  spaceMap: Record<string, number>,
  bestSourceAttack: any,
  baselineMax: number
): Record<string, number> {
  let capacityLimit = 0;
  for (const attack of attacks) {
    let space = 0;
    const counts = attack[key] || {};
    for (const [name, count] of Object.entries(counts)) {
      space += (count as number) * (spaceMap[name] ?? 1);
    }
    if (space > capacityLimit) {
      capacityLimit = space;
    }
  }

  // Dynamic update ceiling:
  // If an in-game update increases building capacity (e.g. CC level 14 = 60 space, or Army Camps = 360 space),
  // capacityLimit can expand up to a generous sanity ceiling to accommodate upgraded players.
  // Meanwhile, if a player only deployed 50 or 55 space (un-upgraded CC or holding units back),
  // capacityLimit stays at their actual deployed space without artificial inflation.
  const safetyBuffer = key === 'mainTroopCounts' ? 80 : key === 'ccTroopCounts' ? 25 : key === 'troopCounts' ? 105 : 6;
  const maxAllowedCeiling = baselineMax + safetyBuffer;
  if (capacityLimit > maxAllowedCeiling) {
    capacityLimit = baselineMax;
  }

  const merged: Record<string, number> = { ...(bestSourceAttack[key] || {}) };

  const getMergedSpace = () => {
    let space = 0;
    for (const [name, count] of Object.entries(merged)) {
      space += count * (spaceMap[name] ?? 1);
    }
    return space;
  };

  for (const attack of attacks) {
    const counts = attack[key] || {};
    for (const [name, count] of Object.entries(counts)) {
      const currentCount = merged[name] || 0;
      const targetCount = count as number;
      if (targetCount > currentCount) {
        const spaceDiff = (targetCount - currentCount) * (spaceMap[name] ?? 1);
        if (getMergedSpace() + spaceDiff <= capacityLimit) {
          merged[name] = targetCount;
        }
      }
    }
  }

  return merged;
}

async function autoDiscoverEquipment(
  unmapped: Map<number, { tag: string; heroName: string }>,
  equipmentMap: Record<number, string>,
  heroMap: Record<number, string>,
  knownEquipment: Record<string, string[]>,
  stats: any
) {
  let discoveredAny = false;
  const iconsDir = path.join(process.cwd(), 'public', 'icons');
  const placeholderPath = path.join(iconsDir, 'placeholder.webp');
  const equipmentMapPath = path.join(process.cwd(), 'src', 'data', 'equipmentMap.ts');
  const staticDataPath = path.join(process.cwd(), 'data', 'static_data.json');

  for (const [eqId, { tag, heroName }] of unmapped.entries()) {
    try {
      console.log(`🔍 Attempting auto-discovery for unmapped Equipment ID ${eqId} (${heroName}) via player ${tag}...`);
      const encodedTag = encodeURIComponent(tag);
      const profile = await fetchWithRetry(`${BASE_URL}/players/${encodedTag}`);
      if (!profile || !profile.heroEquipment) {
        console.warn(`Could not retrieve heroEquipment from player ${tag}`);
        continue;
      }

      const knownNames = new Set(Object.values(equipmentMap));
      const unknownEquipments = profile.heroEquipment.filter((e: any) => !knownNames.has(e.name));

      let matchedName: string | null = null;

      // 1. Check if hero has equipped an unknown piece in this player's active profile
      const heroProfile = (profile.heroes || []).find((h: any) => h.name === heroName);
      if (heroProfile && heroProfile.equipment) {
        const heroUnknown = heroProfile.equipment.find((e: any) => !knownNames.has(e.name));
        if (heroUnknown) matchedName = heroUnknown.name;
      }

      // 2. Fallback: match from unknown equipment unlocked in heroEquipment list
      if (!matchedName && unknownEquipments.length === 1) {
        matchedName = unknownEquipments[0].name;
      } else if (!matchedName && unknownEquipments.length > 1) {
        console.warn(`Ambiguous unknown equipment for ID ${eqId} on ${heroName}: [${unknownEquipments.map((e: any) => e.name).join(', ')}]`);
      }

      if (matchedName) {
        console.log(`🎉 Auto-discovered Equipment ID ${eqId}: "${matchedName}" on ${heroName}!`);
        equipmentMap[eqId] = matchedName;
        discoveredAny = true;

        if (!knownEquipment[heroName]) knownEquipment[heroName] = [];
        if (!knownEquipment[heroName].includes(matchedName)) {
          knownEquipment[heroName].push(matchedName);
        }

        // Initialize hero stats for this equipment
        if (stats.equipments) {
          if (!stats.equipments[heroName]) stats.equipments[heroName] = {};
          if (stats.equipments[heroName][matchedName] === undefined) {
            stats.equipments[heroName][matchedName] = 0;
          }
        }

        // Ensure placeholder icon is created if real icon does not exist
        const cleanName = matchedName.replace(/\s+/g, '');
        const iconPath = path.join(iconsDir, `Icon_HV_Equipment_${cleanName}.webp`);
        if (!fs.existsSync(iconPath) && fs.existsSync(placeholderPath)) {
          fs.copyFileSync(placeholderPath, iconPath);
          console.log(`📦 [Placeholder] Pre-provisioned placeholder icon for ${matchedName} -> ${path.basename(iconPath)}`);
        }

        // Add to static_data.json
        if (fs.existsSync(staticDataPath)) {
          try {
            const staticJson = JSON.parse(fs.readFileSync(staticDataPath, 'utf8'));
            if (!staticJson.equipment) staticJson.equipment = [];
            const exists = staticJson.equipment.some((e: any) => e.name === matchedName);
            if (!exists) {
              staticJson.equipment.push({
                _id: 90000000 + eqId,
                name: matchedName,
                hero: heroName
              });
              fs.writeFileSync(staticDataPath, JSON.stringify(staticJson, null, 2), 'utf8');
              console.log(`💾 Added ${matchedName} to data/static_data.json`);
            }
          } catch (e) {
            console.warn(`Could not update static_data.json with ${matchedName}:`, e);
          }
        }
      } else {
        console.warn(`Could not deduce equipment name for ID ${eqId} on ${heroName}`);
      }
    } catch (err) {
      console.warn(`Failed to auto-discover equipment ID ${eqId} from player ${tag}:`, err);
    }
  }

  if (discoveredAny) {
    // Persist to src/data/equipmentMap.ts
    const sortedEqIds = Object.keys(equipmentMap).map(Number).sort((a, b) => a - b);
    const formattedEqEntries = sortedEqIds
      .map(id => `  ${id}: ${JSON.stringify(equipmentMap[id])}`)
      .join(',\n');

    const sortedHeroIds = Object.keys(heroMap).map(Number).sort((a, b) => a - b);
    const formattedHeroEntries = sortedHeroIds
      .map(id => `  ${id}: ${JSON.stringify(heroMap[id])}`)
      .join(',\n');

    const equipmentMapContent = `// Auto-generated mappings from static_data.json
export const EquipmentMap: Record<number, string> = {
${formattedEqEntries}
};

export const HeroMap: Record<number, string> = {
${formattedHeroEntries}
};
`;
    fs.writeFileSync(equipmentMapPath, equipmentMapContent, 'utf-8');
    console.log(`📝 Persisted updated src/data/equipmentMap.ts with new equipment`);
  }
}

const SUPPORT_TROOPS = new Set([
  "Barbarian", "Archer", "Goblin", "Giant", "Wall Breaker", "Balloon",
  "Wizard", "Minion", "Hog Rider", "Valkyrie", "Sneaky Goblin",
  "Super Wall Breaker", "Headhunter", "Ice Golem", "Baby Dragon",
  "Raged Barbarian", "Sneaky Archer", "Beta Minion", "Boxer Giant",
  "Bomber", "Power P.E.K.K.A", "Cannon Cart", "Drop Ship",
  "Wall Wrecker", "Battle Blimp", "Stone Slammer", "Hog Glider",
  "Siege Barracks", "Log Launcher", "Flame Flinger", "Battle Drill",
  "Sky Wagon", "Troop Launcher",
  "Super Barbarian", "Super Archer", "Super Giant", "Rocket Balloon", "Inferno Dragon", "Healer",
  "Furnace", "Ruin Witch", "Druid", "Apprentice Warden",
]);

function parseUnitsFromShareCode(shareCode: string, regex: RegExp, map: Record<number, string>, counts: Record<string, number>) {
  const match = shareCode.match(regex);
  if (!match) return;
  for (const p of match[1].split('-')) {
    const [countStr, idStr] = p.split('x');
    if (countStr && idStr) {
      const count = parseInt(countStr);
      const id = parseInt(idStr);
      const name = map[id];
      if (name) counts[name] = (counts[name] || 0) + count;
    }
  }
}

function parseArmyShareCode(shareCode: string) {
  const equipNames = new Set<string>();
  const attackHeroes: { hero: string; combo: string | null; pet: string | null; eqNames: string[] }[] = [];

  const hMatch = shareCode.match(/h([^\-dsui]+(?:-[^\-dsui]+)*)/);
  if (hMatch) {
    for (const heroStr of hMatch[1].split('-')) {
      const idMatch = heroStr.match(/^(\d+)/);
      const pMatch = heroStr.match(/p(\d+)/);
      const eMatch = heroStr.match(/e(\d+)(?:_(\d+))?/);
      if (!idMatch || !eMatch) continue;

      const heroId = parseInt(idMatch[1]);
      const eq1 = parseInt(eMatch[1]);
      const eq2 = eMatch[2] ? parseInt(eMatch[2]) : null;
      const petId = pMatch ? parseInt(pMatch[1]) : null;

      const heroName = HeroMap[heroId];
      if (!heroName) continue;

      const petName = petId !== null ? PetMap[petId] || null : null;
      const eq1Name = EquipmentMap[eq1] || null;
      const eq2Name = eq2 !== null && eq2 !== undefined ? EquipmentMap[eq2] || null : null;

      const eqNames: string[] = [];
      if (eq1Name) {
        equipNames.add(eq1Name);
        eqNames.push(eq1Name);
      }
      if (eq2Name) {
        equipNames.add(eq2Name);
        eqNames.push(eq2Name);
      }

      const comboName = eqNames.length >= 2 ? [...eqNames].sort().join(' + ') : null;
      attackHeroes.push({ hero: heroName, combo: comboName, pet: petName, eqNames });
    }
  }

  const mainTroopCounts: Record<string, number> = {};
  const ccTroopCounts: Record<string, number> = {};
  const mainSpellCounts: Record<string, number> = {};
  const ccSpellCounts: Record<string, number> = {};

  parseUnitsFromShareCode(shareCode, /u([0-9x\-]+)/, TroopMap, mainTroopCounts);
  parseUnitsFromShareCode(shareCode, /i([0-9x\-]+)/, TroopMap, ccTroopCounts);
  parseUnitsFromShareCode(shareCode, /s([0-9x\-]+)/, SpellMap, mainSpellCounts);
  parseUnitsFromShareCode(shareCode, /d([0-9x\-]+)/, SpellMap, ccSpellCounts);

  const allTroopCounts = { ...mainTroopCounts };
  for (const [k, v] of Object.entries(ccTroopCounts)) allTroopCounts[k] = (allTroopCounts[k] || 0) + v;

  const allSpellCounts = { ...mainSpellCounts };
  for (const [k, v] of Object.entries(ccSpellCounts)) allSpellCounts[k] = (allSpellCounts[k] || 0) + v;

  const expandedMainTroopCounts = expandSquadTroops(mainTroopCounts);
  const expandedAllTroopCounts = expandSquadTroops(allTroopCounts);

  const coreTroops = Object.entries(expandedMainTroopCounts)
    .filter(([name, count]) => {
      if (name === "Rocket Balloon") {
        if (count >= 10) return true;
        if (count >= 5 && (expandedMainTroopCounts["Super Minion"] || 0) >= 3) return true;
        return false;
      }
      if (name === "Electro Titan") {
        return count >= 3;
      }
      return !SUPPORT_TROOPS.has(name);
    })
    .map(([name, count]) => ({
      name,
      count,
      space: count * (TROOP_HOUSING_SPACES[name] ?? 1)
    }))
    .sort((a, b) => b.space - a.space);

  let armyType: string;
  if (coreTroops.length === 0) {
    const topSupport = Object.entries(expandedMainTroopCounts)
      .map(([name, count]) => ({ name, space: count * (TROOP_HOUSING_SPACES[name] || 1) }))
      .sort((a, b) => b.space - a.space)[0];
    armyType = topSupport ? topSupport.name : "Unknown";
  } else if (coreTroops.length === 1 || coreTroops[0].space >= (coreTroops[1]?.space || 0) * 1.5) {
    armyType = coreTroops[0].name;
    if (armyType === "Super Minion" && (expandedMainTroopCounts["Rocket Balloon"] || 0) >= 5) {
      armyType = "Rocket Balloon & Super Minion";
    } else if (armyType === "Rocket Balloon" && (expandedMainTroopCounts["Super Minion"] || 0) >= 3) {
      armyType = "Rocket Balloon & Super Minion";
    }
  } else {
    const top2 = [coreTroops[0].name, coreTroops[1].name].sort();
    armyType = `${top2[0]} & ${top2[1]}`;
  }

  if (armyType === "Dragon & Dragon Rider") {
    armyType = "Hydra";
  } else if (armyType === "Dragon & Ice Hound" || armyType === "Dragon & Lava Hound") {
    armyType = "Dragon";
  } else if (armyType === "Ice Hound" || armyType === "Lava Hound") {
    armyType = "LaLo";
  } else if (armyType === "Miner" && (expandedAllTroopCounts["Hog Rider"] || 0) >= 8) {
    armyType = "Hybrid";
  }

  const prefixes: string[] = [];
  const eqSpells = allSpellCounts["Earthquake Spell"] || 0;
  const invisSpells = allSpellCounts["Invisibility Spell"] || 0;
  const hasFireballOrMonolith = equipNames.has("Fireball") || equipNames.has("Monolith Arrow");
  if (invisSpells >= 4 && !hasFireballOrMonolith) {
    const rcWithFox = attackHeroes.find(h => h.hero === "Royal Champion" && h.pet === "Spirit Fox");
    const dukeWithFox = attackHeroes.find(h => h.hero === "Dragon Duke" && h.pet === "Spirit Fox");
    if (rcWithFox) prefixes.push("Royal Champion Charge");
    else if (dukeWithFox) prefixes.push("Dragon Duke Charge");
  }

  const aqHero = attackHeroes.find(h => h.hero === "Archer Queen");
  if (aqHero && equipNames.has("Monolith Arrow")) {
    prefixes.push("Queen Charge");
  }

  const hasFireball = equipNames.has("Fireball");
  const dukeHero = attackHeroes.find(h => h.hero === "Dragon Duke");
  const hasFlameBlower = dukeHero && equipNames.has("Flame Blower");

  if (hasFlameBlower) {
    const minEqRequired = hasFireball ? 3 : 1;
    if (eqSpells >= minEqRequired) {
      prefixes.push("Flame Blower");
    }
  }

  if (hasFireball) {
    prefixes.push("Fireball");
  }

  if (equipNames.has("Giant Arrow") && equipNames.has("Rocket Backpack") && eqSpells >= 3) {
    prefixes.push("Rocket Backpack");
  }

  if (prefixes.length > 0) {
    armyType = `${prefixes.join(" ")} ${armyType}`;
  }

  return {
    attackHeroes,
    mainTroopCounts,
    ccTroopCounts,
    allTroopCounts,
    mainSpellCounts,
    ccSpellCounts,
    allSpellCounts,
    armyType,
  };
}

async function fetchMeta() {
  try {
    console.log("Fetching Global Rankings (Top Players)...");
    // We use the global rankings to get the top players currently
    const rankingsData = await fetchWithRetry(`${BASE_URL}/locations/global/rankings/players?limit=200`);
    const playerTags = rankingsData.items.map((p: any) => p.tag);
    const topPlayersMap = new Map();
    const topPlayersTrophiesMap = new Map();
    const rankingsPlayersMap = new Map<string, any>();
    rankingsData.items.forEach((p: any) => {
      topPlayersMap.set(p.tag, p.rank);
      topPlayersTrophiesMap.set(p.tag, p.trophies);
      rankingsPlayersMap.set(p.tag, p);
    });

    // Clan Badges Caching
    const cachePath = path.join(process.cwd(), 'data', 'clan_badges_cache.json');
    let clanBadgesCache: Record<string, string> = {};
    if (fs.existsSync(cachePath)) {
      try {
        clanBadgesCache = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      } catch (e) {
        console.warn("Failed to parse clan badges cache, starting fresh:", e);
      }
    }

    const missingClanTags = new Set<string>();
    rankingsData.items.forEach((p: any) => {
      if (p.clan && p.clan.tag) {
        const tag = p.clan.tag;
        if (!clanBadgesCache[tag]) {
          missingClanTags.add(tag);
        }
      }
    });

    if (missingClanTags.size > 0) {
      console.log(`Found ${missingClanTags.size} missing clans in cache. Fetching real badge URLs...`);
      const missingTagsArray = Array.from(missingClanTags);
      let clanIndex = 0;
      let activeClanPromises = 0;
      
      await new Promise<void>((resolve) => {
        const runNextClan = async () => {
          if (clanIndex >= missingTagsArray.length) {
            if (activeClanPromises === 0) resolve();
            return;
          }
          
          const cTag = missingTagsArray[clanIndex++];
          activeClanPromises++;
          
          try {
            const encodedTag = encodeURIComponent(cTag);
            const clanData = await fetchWithRetry(`${BASE_URL}/clans/${encodedTag}`);
            if (clanData && clanData.badgeUrls) {
              clanBadgesCache[cTag] = clanData.badgeUrls.small;
            }
          } catch (err) {
            console.error(`Failed to fetch clan ${cTag}:`, err);
          } finally {
            activeClanPromises--;
            runNextClan();
          }
        };
        
        for (let i = 0; i < 8 && i < missingTagsArray.length; i++) {
          runNextClan();
        }
      });
      
      fs.writeFileSync(cachePath, JSON.stringify(clanBadgesCache, null, 2));
      console.log("Updated clan badges cache saved.");
    }

    console.log(`Found ${playerTags.length} players. Analyzing profiles...`);

    const KNOWN_EQUIPMENT: Record<string, string[]> = {};
    for (const eq of staticData.equipment || []) {
      if (eq.hero && eq.name) {
        if (!KNOWN_EQUIPMENT[eq.hero]) {
          KNOWN_EQUIPMENT[eq.hero] = [];
        }
        if (!KNOWN_EQUIPMENT[eq.hero].includes(eq.name)) {
          KNOWN_EQUIPMENT[eq.hero].push(eq.name);
        }
      }
    }

    type HeroArmyStat = {
      count: number;
      equipments: Record<string, number>;
      pets: Record<string, number>;
    };
    type ArmyStat = {
      count: number;
      battlesCount: number;
      playerTags: Set<string>;
      heroes: Record<string, HeroArmyStat>;
      troopTotals: Record<string, number>;
    };



    type StarCounter = { count: number; threeStars: number };
    const recordStarStat = (map: Record<string, StarCounter>, key: string, isThreeStar: boolean) => {
      if (!map[key]) map[key] = { count: 0, threeStars: 0 };
      map[key].count++;
      if (isThreeStar) map[key].threeStars++;
    };

    const stats = {
      playersAnalyzed: 0,
      attacksAnalyzed: 0,
      armies: {} as Record<string, ArmyStat>,
      heroes: {} as Record<string, { count: number }>,
      equipments: {} as Record<string, Record<string, number>>, // hero -> equipment -> count
      combos: {} as Record<string, Record<string, StarCounter>>, // hero -> combo -> { count, threeStars }
      pets: {} as Record<string, Record<string, StarCounter>>, // hero -> pet -> { count, threeStars }
      superTroops: {} as Record<string, number>,
      siegeMachines: {} as Record<string, StarCounter>,
      squads: {} as Record<string, StarCounter>,
      spells: {} as Record<string, StarCounter>,
      ccTroopCombos: {} as Record<string, { units: { name: string; count: number }[]; count: number; threeStars: number }>,
      ccSpells: {} as Record<string, StarCounter>,
      topPlayersList: [] as any[]
    };

    for (const [heroName, equips] of Object.entries(KNOWN_EQUIPMENT)) {
      stats.heroes[heroName] = { count: 0 };
      stats.equipments[heroName] = {};
      stats.combos[heroName] = {};
      stats.pets[heroName] = {};
      for (const eq of equips) {
        stats.equipments[heroName][eq] = 0;
      }
      for (let i = 0; i < equips.length; i++) {
        for (let j = i + 1; j < equips.length; j++) {
          const combo = [equips[i], equips[j]].sort().join(' + ');
          stats.combos[heroName][combo] = { count: 0, threeStars: 0 };
        }
      }
    }

    // Sliding window concurrency pool
    const CONCURRENCY = 8;
    let activePromises = 0;
    let index = 0;
    let processedCount = 0;
    const results: any[] = [];
    
    console.log(`Fetching profiles and battlelogs for ${playerTags.length} players with concurrency ${CONCURRENCY}...`);

    await new Promise<void>((resolve) => {
      const runNext = async () => {
        if (index >= playerTags.length) {
          if (activePromises === 0) resolve();
          return;
        }

        const tag = playerTags[index++];
        activePromises++;
        
        try {
          const pTag = encodeURIComponent(tag);
          const [battlelog, profile] = await Promise.all([
            fetchWithRetry(`${BASE_URL}/players/${pTag}/battlelog`),
            fetchWithRetry(`${BASE_URL}/players/${pTag}`).catch(() => null),
          ]);
          results.push({ tag, battlelog, profile });
        } catch (err) {
          console.error(`\nFailed to fetch player ${tag}:`, err);
        } finally {
          processedCount++;
          process.stdout.write(`\rProgress: ${processedCount}/${playerTags.length}`);
          activePromises--;
          runNext();
        }
      };

      for (let i = 0; i < CONCURRENCY && i < playerTags.length; i++) {
        runNext();
      }
    });

    if (results.length === 0) {
      console.error("Failed to fetch any battle logs!");
      process.exit(1);
    }

    console.log(`\nSuccessfully fetched ${results.length}/${playerTags.length} players. Processing...`);

    // Pre-scan for any unmapped equipment IDs across all battle logs
    const unmappedEquipment = new Map<number, { tag: string; heroName: string }>();
    for (const { tag, battlelog } of results) {
      if (battlelog && battlelog.items) {
        for (const attack of battlelog.items) {
          if (!attack.armyShareCode) continue;
          const hMatch = attack.armyShareCode.match(/h([^\-dsui]+(?:-[^\-dsui]+)*)/);
          if (hMatch) {
            const heroesList = hMatch[1].split('-');
            for (const heroStr of heroesList) {
              const idMatch = heroStr.match(/^(\d+)/);
              const eMatch = heroStr.match(/e(\d+)(?:_(\d+))?/);
              if (idMatch && eMatch) {
                const heroId = parseInt(idMatch[1]);
                const heroName = HeroMap[heroId];
                if (!heroName) continue;
                const eq1 = parseInt(eMatch[1]);
                const eq2 = eMatch[2] ? parseInt(eMatch[2]) : null;
                if (eq1 !== null && eq1 !== undefined && !EquipmentMap[eq1]) {
                  unmappedEquipment.set(eq1, { tag, heroName });
                }
                if (eq2 !== null && eq2 !== undefined && !EquipmentMap[eq2]) {
                  unmappedEquipment.set(eq2, { tag, heroName });
                }
              }
            }
          }
        }
      }
    }

    if (unmappedEquipment.size > 0) {
      console.log(`\n🔍 Found ${unmappedEquipment.size} unmapped equipment ID(s) in battle logs. Resolving via player profiles...`);
      await autoDiscoverEquipment(unmappedEquipment, EquipmentMap, HeroMap, KNOWN_EQUIPMENT, stats);
    }

    const sortBySpaceDesc = (
      counts: Record<string, number>,
      spaceMap: Record<string, number>,
      excludeSiege = false
    ): { name: string; count: number }[] =>
      Object.entries(counts)
        .filter(([name]) => !excludeSiege || !ALL_SIEGE_MACHINES.has(name))
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => {
          const spaceDiff = b.count * (spaceMap[b.name] ?? 1) - a.count * (spaceMap[a.name] ?? 1);
          return spaceDiff !== 0 ? spaceDiff : b.count - a.count;
        });

    const nowIso = new Date().toISOString();
    const todayLegendDay = getLegendDayFromMs(Date.now());

    const historyDir = path.join(dir, 'history');
    const dailyDir = path.join(historyDir, 'daily');
    const seasonsDir = path.join(historyDir, 'seasons');
    fs.mkdirSync(dailyDir, { recursive: true });
    fs.mkdirSync(seasonsDir, { recursive: true });

    const indexPath = path.join(historyDir, 'index.json');
    const latestTop200Path = path.join(historyDir, 'latest-top200.json');
    let prevIndex: HistoryIndex | null = null;
    if (fs.existsSync(indexPath)) {
      try {
        prevIndex = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as HistoryIndex;
      } catch {}
    }

    const existingArchivedIds = fs.readdirSync(seasonsDir)
      .filter((file) => file.endsWith('.json') && !file.endsWith('-top200.json'))
      .map((file) => file.replace(/\.json$/, ''));

    let officialSeasonIds: string[] = [];
    try {
      const seasonsRes = await fetchWithRetry(`${BASE_URL}/leagues/29000022/seasons`, 3);
      if (seasonsRes && Array.isArray(seasonsRes.items)) {
        officialSeasonIds = seasonsRes.items.map((item: any) => item?.id).filter(Boolean);
      }
    } catch (err) {
      console.warn('Could not fetch official Legend League seasons list, using fallback season detection:', err);
    }

    const resolvedOfficialSeason = resolveSeasonFromOfficialList(
      officialSeasonIds,
      todayLegendDay,
      prevIndex,
      existingArchivedIds
    );

    const prevSeasonIds: (string | undefined)[] = results.map(
      (r) => r.profile?.legendStatistics?.previousSeason?.id
    );
    const currentSeasonId =
      resolvedOfficialSeason?.currentSeasonId ||
      prevIndex?.currentSeasonId ||
      detectCurrentSeasonId(prevSeasonIds, todayLegendDay).currentSeasonId;
    const currentSeasonStartDay =
      resolvedOfficialSeason?.seasonStartDay ||
      prevIndex?.currentSeasonStartDay ||
      todayLegendDay;
    const officialSeasonMap = resolvedOfficialSeason?.officialSeasonMap || {};
    const lastEndedOfficialSeasonId =
      resolvedOfficialSeason?.lastEndedOfficialSeasonId || prevIndex?.lastEndedOfficialSeasonId;

    const dayBuckets: Record<string, DailySnapshot> = {};
    const dayPlayerTags: Record<string, Set<string>> = {};
    const dayArmyPlayerTags: Record<string, Record<string, Set<string>>> = {};
    const daySampleRank: Record<string, Record<string, number>> = {};

    const getDayBucket = (legendDay: string): DailySnapshot => {
      if (!dayBuckets[legendDay]) {
        dayBuckets[legendDay] = createEmptyDailySnapshot(legendDay, currentSeasonId, nowIso);
        dayPlayerTags[legendDay] = new Set<string>();
        dayArmyPlayerTags[legendDay] = {};
        daySampleRank[legendDay] = {};
      }
      return dayBuckets[legendDay];
    };

    const battlelogsByTag: Record<string, BattleEntry[]> = {};

    for (const { tag, battlelog, profile } of results) {
      stats.playersAnalyzed++;
      const rankingPlayer = rankingsPlayersMap.get(tag);
      if (!rankingPlayer) continue;
      const playerRank = rankingPlayer.rank || 9999;

      const playerBattles: BattleEntry[] = [];
      let playerAttackCount = 0;
      let playerThreeStarCount = 0;
      let playerDefenseCount = 0;

      // Parse Battlelog for Equipment & Battles
      if (battlelog && battlelog.items) {
          const rankedEntries = battlelog.items.filter((b: any) => b.battleType === 'legend' || b.battleType === 'ranked');
          const rankedAttacks = rankedEntries
            .filter((b: any) => b.attack === true)
            .sort((a: any, b: any) => (b.battleTimestamp || '').localeCompare(a.battleTimestamp || ''));

          for (const entry of rankedEntries) {
            const parsedEntry = entry.armyShareCode ? parseArmyShareCode(entry.armyShareCode) : null;
            if (entry.attack === true) {
              playerAttackCount++;
              if (entry.stars === 3) playerThreeStarCount++;
            } else {
              playerDefenseCount++;
            }
            playerBattles.push({
              attack: Boolean(entry.attack),
              battleType: entry.battleType,
              stars: entry.stars ?? 0,
              destructionPercentage: entry.destructionPercentage ?? 0,
              opponentName: entry.opponentName || 'Unknown',
              battleTimestamp: entry.battleTimestamp || '',
              battleTime: entry.battleTime,
              armyType: parsedEntry?.armyType,
              armyLink: entry.armyShareCode ? `https://link.clashofclans.com/en?action=CopyArmy&army=${entry.armyShareCode}` : undefined,
            });
          }
          playerBattles.sort((a, b) => b.battleTimestamp.localeCompare(a.battleTimestamp));
          battlelogsByTag[tag] = playerBattles;
          
          const playerArmyRecencyScores: Record<string, number> = {};
          const playerHeroData: Record<string, any[]> = {};
          const playerDaysByArmy: Record<string, Set<string>> = {};

          let rankedAttackIdx = 0;
          for (const attack of rankedAttacks) {
            if (!attack.armyShareCode) continue;

            const recencyWeight = Math.pow(0.9, rankedAttackIdx++);
            stats.attacksAnalyzed++;

            const attackMs = parseCocTimestampMs(attack.battleTimestamp);
            const legendDay = attackMs !== null ? getLegendDayFromMs(attackMs) : todayLegendDay;
            const bucket = getDayBucket(legendDay);
            bucket.attacksAnalyzed++;
            dayPlayerTags[legendDay].add(tag);

            const parsed = parseArmyShareCode(attack.armyShareCode);
            const {
              attackHeroes: parsedHeroes,
              mainTroopCounts,
              ccTroopCounts,
              allTroopCounts,
              mainSpellCounts,
              ccSpellCounts,
              allSpellCounts,
              armyType,
            } = parsed;

            const attackHeroes = parsedHeroes.map(h => ({
              hero: h.hero,
              combo: h.combo,
              pet: h.pet,
            }));

            const isThreeStar = attack.stars === 3;
            for (const h of parsedHeroes) {
              if (!bucket.heroes[h.hero]) {
                bucket.heroes[h.hero] = { count: 0 };
              }
              if (!bucket.equipments[h.hero]) bucket.equipments[h.hero] = {};
              if (!bucket.combos[h.hero]) bucket.combos[h.hero] = {};
              if (!bucket.pets[h.hero]) bucket.pets[h.hero] = {};

              bucket.heroes[h.hero].count++;
              for (const eqName of h.eqNames) {
                bucket.equipments[h.hero][eqName] = (bucket.equipments[h.hero][eqName] || 0) + 1;
              }
              if (h.combo) {
                recordStarStat(bucket.combos[h.hero], h.combo, isThreeStar);
              }
              if (h.pet) {
                recordStarStat(bucket.pets[h.hero], h.pet, isThreeStar);
              }
            }

            // Track global siege machine usage
            const deployedSiegeMachines = Object.entries(allTroopCounts).filter(([name]) => ALL_SIEGE_MACHINES.has(name));
            for (const [smName] of deployedSiegeMachines) {
              recordStarStat(bucket.siegeMachines, smName, isThreeStar);
            }

            // Track global super troop usage per attack
            const attackSuperTroops = new Set(Object.keys(mainTroopCounts).filter(name => ALL_SUPER_TROOPS.has(name)));
            for (const st of attackSuperTroops) {
              bucket.superTroops[st] = (bucket.superTroops[st] || 0) + 1;
            }

            // Track global squad usage per attack
            const deployedSquads = Object.keys(mainTroopCounts).filter(name => ALL_SQUADS.has(name));
            for (const sqName of deployedSquads) {
              recordStarStat(bucket.squads, sqName, isThreeStar);
            }

            // Track global main spell usage per attack
            for (const spName of Object.keys(mainSpellCounts)) {
              recordStarStat(bucket.spells, spName, isThreeStar);
            }

            // Track Clan Castle troop combos (excluding siege machines) & CC spells
            const ccUnits = Object.entries(ccTroopCounts)
              .filter(([name]) => !ALL_SIEGE_MACHINES.has(name))
              .map(([name, count]) => ({ name, count }))
              .sort((a, b) => {
                const spaceDiff = b.count * (TROOP_HOUSING_SPACES[b.name] ?? 1) - a.count * (TROOP_HOUSING_SPACES[a.name] ?? 1);
                return spaceDiff !== 0 ? spaceDiff : a.name.localeCompare(b.name);
              });
            if (ccUnits.length > 0) {
              const ccKey = ccUnits.map(u => `${u.count}x${u.name}`).join(' + ');
              if (!bucket.ccTroopCombos[ccKey]) {
                bucket.ccTroopCombos[ccKey] = { units: ccUnits, count: 0, threeStars: 0 };
              }
              bucket.ccTroopCombos[ccKey].count++;
              if (isThreeStar) bucket.ccTroopCombos[ccKey].threeStars++;
            }
            for (const ccSpName of Object.keys(ccSpellCounts)) {
              recordStarStat(bucket.ccSpells, ccSpName, isThreeStar);
            }

            // Track per-army stats inside this Legend Day bucket
            if (!bucket.armies[armyType]) {
              bucket.armies[armyType] = {
                battlesCount: 0,
                threeStarCount: 0,
                playerTags: [],
                heroes: {},
                troopTotals: {},
              };
              dayArmyPlayerTags[legendDay][armyType] = new Set<string>();
            }
            const dayArmy = bucket.armies[armyType];
            dayArmy.battlesCount++;
            if (isThreeStar) dayArmy.threeStarCount++;
            dayArmyPlayerTags[legendDay][armyType].add(tag);

            for (const h of attackHeroes) {
              if (!dayArmy.heroes[h.hero]) {
                dayArmy.heroes[h.hero] = { count: 0, equipments: {}, pets: {} };
              }
              dayArmy.heroes[h.hero].count++;
              if (h.combo) {
                dayArmy.heroes[h.hero].equipments[h.combo] = (dayArmy.heroes[h.hero].equipments[h.combo] || 0) + 1;
              }
              if (h.pet) {
                dayArmy.heroes[h.hero].pets[h.pet] = (dayArmy.heroes[h.hero].pets[h.pet] || 0) + 1;
              }
            }
            for (const [tName, tCount] of Object.entries(allTroopCounts) as [string, number][]) {
              dayArmy.troopTotals[tName] = (dayArmy.troopTotals[tName] || 0) + tCount;
            }
            if (!dayArmy.sampleComp || playerRank < (daySampleRank[legendDay][armyType] ?? Infinity)) {
              daySampleRank[legendDay][armyType] = playerRank;
              dayArmy.sampleComp = {
                armyLink: `https://link.clashofclans.com/en?action=CopyArmy&army=${attack.armyShareCode}`,
                troops: sortBySpaceDesc(mainTroopCounts, TROOP_HOUSING_SPACES, true),
                spells: sortBySpaceDesc(mainSpellCounts, SPELL_HOUSING_SPACES),
                ccTroops: sortBySpaceDesc(ccTroopCounts, TROOP_HOUSING_SPACES, true),
                ccSpells: sortBySpaceDesc(ccSpellCounts, SPELL_HOUSING_SPACES),
              };
            }

            if (!playerDaysByArmy[armyType]) playerDaysByArmy[armyType] = new Set<string>();
            playerDaysByArmy[armyType].add(legendDay);

            playerArmyRecencyScores[armyType] = (playerArmyRecencyScores[armyType] || 0) + recencyWeight;
            if (!playerHeroData[armyType]) playerHeroData[armyType] = [];
            playerHeroData[armyType].push({
              heroes: attackHeroes,
              troopCounts: allTroopCounts,
              mainTroopCounts,
              ccTroopCounts,
              spellCounts: allSpellCounts,
              mainSpellCounts,
              ccSpellCounts,
              shareCode: attack.armyShareCode
            });
          }

          let mainArmyType = null;
          let maxScore = -1;
          for (const [aType, score] of Object.entries(playerArmyRecencyScores)) {
            if (score > maxScore) {
              maxScore = score;
              mainArmyType = aType;
            }
          }

          let bestAttack = null;
          if (mainArmyType && playerHeroData[mainArmyType].length > 0) {
            const attacks = playerHeroData[mainArmyType];
            
            // 1. Calculate recency-weighted average count for each troop and spell across attacks of this army type
            const unitAverages: Record<string, number> = {};
            const unitNames = new Set<string>();
            for (const attack of attacks) {
              for (const [name] of Object.entries(attack.troopCounts as Record<string, number>)) {
                unitNames.add(name);
              }
              for (const [name] of Object.entries(attack.spellCounts as Record<string, number>)) {
                unitNames.add(name);
              }
            }
            let totalWeight = 0;
            for (let i = 0; i < attacks.length; i++) {
              totalWeight += Math.pow(0.85, i);
            }
            for (const name of unitNames) {
              let weightedTotal = 0;
              for (let i = 0; i < attacks.length; i++) {
                const attack = attacks[i];
                weightedTotal += Math.pow(0.85, i) * (attack.troopCounts[name] || attack.spellCounts[name] || 0);
              }
              unitAverages[name] = weightedTotal / totalWeight;
            }

            // 2. Score each attack based on similarity to the recency-weighted average (lower distance is better)
            // Tie-break by deployed housing space (avoids penalizing Squads) and recency (attacks are newest-first)
            let bestSourceAttack = attacks[0];
            let minDistance = Infinity;
            let maxDeployedSpace = -1;

            for (const attack of attacks) {
              let distance = 0;
              let deployedSpace = 0;
              for (const name of unitNames) {
                const count = (attack.troopCounts[name] || attack.spellCounts[name] || 0);
                distance += Math.abs(count - unitAverages[name]);
                const unitSpace = TROOP_HOUSING_SPACES[name] ?? SPELL_HOUSING_SPACES[name] ?? 1;
                deployedSpace += count * unitSpace;
              }

              if (distance < minDistance - 1e-9 || (Math.abs(distance - minDistance) < 1e-9 && deployedSpace > maxDeployedSpace)) {
                minDistance = distance;
                maxDeployedSpace = deployedSpace;
                bestSourceAttack = attack;
              }
            }

            const hasSquads = (a: any) => Object.keys(a.mainTroopCounts || {}).some(name => ALL_SQUADS.has(name));
            const bestHasSquads = hasSquads(bestSourceAttack);
            const mergeTroopAttacks = attacks.filter(a => hasSquads(a) === bestHasSquads);

            // 3. Reconstruct the full trained army using capacity-constrained greedy merge
            bestAttack = {
              ...bestSourceAttack,
              troopCounts: mergeCounts(mergeTroopAttacks, 'troopCounts', TROOP_HOUSING_SPACES, bestSourceAttack, 412),
              mainTroopCounts: mergeCounts(mergeTroopAttacks, 'mainTroopCounts', TROOP_HOUSING_SPACES, bestSourceAttack, 352),
              ccTroopCounts: mergeCounts(attacks, 'ccTroopCounts', TROOP_HOUSING_SPACES, bestSourceAttack, 60),
              mainSpellCounts: mergeCounts(attacks, 'mainSpellCounts', SPELL_HOUSING_SPACES, bestSourceAttack, 11),
              ccSpellCounts: mergeCounts(attacks, 'ccSpellCounts', SPELL_HOUSING_SPACES, bestSourceAttack, 4),
              shareCode: bestSourceAttack.shareCode
            };
          }

          let bestSiegeMachine: string | null = null;
          let bestSuperTroops: string[] = [];
          if (bestAttack) {
            bestSiegeMachine = Object.entries(bestAttack.troopCounts as Record<string, number>)
              .filter(([name]) => ALL_SIEGE_MACHINES.has(name))
              .sort((a, b) => b[1] - a[1])[0]?.[0] || null;
            const troopCountsSource = (bestAttack.mainTroopCounts || bestAttack.troopCounts) as Record<string, number>;
            bestSuperTroops = Object.keys(troopCountsSource)
              .filter(name => ALL_SUPER_TROOPS.has(name))
              .sort((a, b) => (troopCountsSource[b] || 0) - (troopCountsSource[a] || 0))
              .slice(0, 2);
          }

          let armyLink = "";
          if (bestAttack && bestAttack.shareCode) {
            armyLink = `https://link.clashofclans.com/en?action=CopyArmy&army=${bestAttack.shareCode}`;
          }

          const reconstructedTroops = bestAttack ? sortBySpaceDesc(bestAttack.mainTroopCounts, TROOP_HOUSING_SPACES, true) : [];
          const reconstructedSpells = bestAttack ? sortBySpaceDesc(bestAttack.mainSpellCounts, SPELL_HOUSING_SPACES) : [];
          const reconstructedCcTroops = bestAttack ? sortBySpaceDesc(bestAttack.ccTroopCounts, TROOP_HOUSING_SPACES, true) : [];
          const reconstructedCcSpells = bestAttack ? sortBySpaceDesc(bestAttack.ccSpellCounts, SPELL_HOUSING_SPACES) : [];

          if (mainArmyType && bestAttack) {
            const mergedSample: ArmySampleComp = {
              armyLink: armyLink || undefined,
              troops: reconstructedTroops,
              spells: reconstructedSpells,
              ccTroops: reconstructedCcTroops,
              ccSpells: reconstructedCcSpells,
            };
            for (const day of playerDaysByArmy[mainArmyType] || []) {
              const dayArmy = dayBuckets[day]?.armies[mainArmyType];
              if (dayArmy && playerRank <= (daySampleRank[day][mainArmyType] ?? Infinity)) {
                daySampleRank[day][mainArmyType] = playerRank;
                dayArmy.sampleComp = mergedSample;
              }
            }
          }

          stats.topPlayersList.push({
            rank: rankingPlayer.rank || 0,
            name: rankingPlayer.name,
            tag: tag,
            trophies: rankingPlayer.trophies || 0,
            attackWins: profile?.attackWins,
            defenseWins: profile?.defenseWins,
            prevSeasonRank: profile?.legendStatistics?.previousSeason?.rank,
            prevSeasonTrophies: profile?.legendStatistics?.previousSeason?.trophies,
            clanName: rankingPlayer.clan ? rankingPlayer.clan.name : '',
            clanBadge: rankingPlayer.clan && rankingPlayer.clan.tag && clanBadgesCache[rankingPlayer.clan.tag]
              ? 'https://images.weserv.nl/?url=' + encodeURIComponent(clanBadgesCache[rankingPlayer.clan.tag]) + '&w=32&h=32' 
              : '',
            armyType: mainArmyType || "Unknown",
            attackCount: playerAttackCount,
            threeStarCount: playerThreeStarCount,
            defenseCount: playerDefenseCount,
            heroes: bestAttack ? bestAttack.heroes : [],
            siegeMachine: bestSiegeMachine,
            superTroops: bestSuperTroops,
            armyLink: armyLink,
            troops: reconstructedTroops,
            spells: reconstructedSpells,
            ccTroops: reconstructedCcTroops,
            ccSpells: reconstructedCcSpells,
          });
        }
      }
      
    // Finalize playerTag arrays on dayBuckets
    for (const [day, bucket] of Object.entries(dayBuckets)) {
      bucket.playerTags = Array.from(dayPlayerTags[day] || []);
      bucket.playersAnalyzed = bucket.playerTags.length;
      for (const [aType, dayArmy] of Object.entries(bucket.armies)) {
        dayArmy.playerTags = Array.from(dayArmyPlayerTags[day]?.[aType] || []);
      }
    }

    // Sort top players
    stats.topPlayersList.sort((a, b) => a.rank - b.rank);

    // Persist Legend Day history & season archives under data/history/
    const existingDailyMap = new Map<string, DailySnapshot>();
    for (const file of fs.readdirSync(dailyDir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const snap = JSON.parse(fs.readFileSync(path.join(dailyDir, file), 'utf8')) as DailySnapshot;
        if (snap && snap.legendDay) {
          existingDailyMap.set(snap.legendDay, snap);
        }
      } catch {}
    }

    const yesterdayLegendDay = addDaysToIsoDate(todayLegendDay, -1);
    for (const dayKey of [yesterdayLegendDay, todayLegendDay]) {
      const incoming = dayBuckets[dayKey];
      if (!incoming) continue;
      const existing = existingDailyMap.get(dayKey) || null;
      incoming.seasonId = resolveDaySeasonId(
        dayKey,
        todayLegendDay,
        existing,
        currentSeasonId,
        prevIndex?.currentSeasonId || null,
        currentSeasonStartDay
      );
      if (shouldUpdateDailySnapshot(existing, incoming, todayLegendDay, 50)) {
        fs.writeFileSync(path.join(dailyDir, `${dayKey}.json`), JSON.stringify(incoming));
        existingDailyMap.set(dayKey, incoming);
        console.log(`📅 Saved Legend Day ${dayKey} (${incoming.attacksAnalyzed} attacks, season ${incoming.seasonId})`);
      }
    }

    // Incomplete pre-v2-fix seasons excluded from permanent Past Seasons archives
    const SKIP_ARCHIVE_SEASONS = new Set(['2026-11', '2026-12']);

    for (const skippedSid of SKIP_ARCHIVE_SEASONS) {
      for (const file of [`${skippedSid}.json`, `${skippedSid}-top200.json`]) {
        const p = path.join(seasonsDir, file);
        if (fs.existsSync(p)) {
          fs.unlinkSync(p);
          console.log(`🧹 Removed incomplete season archive ${file}`);
        }
      }
      delete officialSeasonMap[skippedSid];
    }

    // Archive any completed non-current seasons that have unarchived daily snapshots
    const seasonsToArchive = new Set<string>();
    if (prevIndex?.currentSeasonId && prevIndex.currentSeasonId !== currentSeasonId) {
      seasonsToArchive.add(prevIndex.currentSeasonId);
    }
    for (const snap of existingDailyMap.values()) {
      if (snap.seasonId && snap.seasonId !== currentSeasonId) {
        seasonsToArchive.add(snap.seasonId);
      }
    }

    let cachedTop200File: LatestTop200Cache | null = null;
    if (fs.existsSync(latestTop200Path)) {
      try {
        cachedTop200File = JSON.parse(fs.readFileSync(latestTop200Path, 'utf8')) as LatestTop200Cache;
      } catch {}
    }

    for (const sid of seasonsToArchive) {
      if (SKIP_ARCHIVE_SEASONS.has(sid)) {
        delete officialSeasonMap[sid];
        continue;
      }
      const seasonArchivePath = path.join(seasonsDir, `${sid}.json`);
      if (fs.existsSync(seasonArchivePath)) continue;

      const seasonSnaps = Array.from(existingDailyMap.values()).filter((s) => s.seasonId === sid);
      if (seasonSnaps.length === 0) continue;

      const archiveStats = mergeSnapshotsToSeasonArchive(sid, seasonSnaps, nowIso);
      fs.writeFileSync(seasonArchivePath, JSON.stringify(archiveStats));
      console.log(`🏛️ Archived season ${sid} (${archiveStats.daysCount} days, ${archiveStats.attacksAnalyzed} attacks)`);

      const officialSeasonId = officialSeasonMap[sid] || sid;
      let officialItems: any[] | null = null;
      try {
        const officialRes = await fetchWithRetry(
          `${BASE_URL}/leagues/29000022/seasons/${encodeURIComponent(officialSeasonId)}?limit=200`,
          3
        );
        if (officialRes && Array.isArray(officialRes.items) && officialRes.items.length > 0) {
          officialItems = officialRes.items;
        } else {
          console.warn(`Official final rankings returned 0 items for season ${sid} (API id: ${officialSeasonId}), using cached Top 200.`);
        }
      } catch (err) {
        console.warn(`Could not fetch official final rankings for season ${sid} (API id: ${officialSeasonId}), using cached Top 200:`, err);
      }
      delete officialSeasonMap[sid];

      const cachedPlayers: PlayerData[] =
        cachedTop200File && cachedTop200File.seasonId === sid
          ? cachedTop200File.players
          : stats.topPlayersList;
      const finalPlayers = mergeFinalSeasonRankings(officialItems, cachedPlayers);
      if (finalPlayers.length > 0) {
        const top200Archive: SeasonTop200Archive = {
          version: 1,
          seasonId: sid,
          finalizedAt: nowIso,
          players: finalPlayers,
        };
        fs.writeFileSync(path.join(seasonsDir, `${sid}-top200.json`), JSON.stringify(top200Archive));
        console.log(`🏆 Saved final Top 200 archive for season ${sid} (${finalPlayers.length} players)`);
      }
    }

    // Prune daily files older than 37 days (outside current season)
    const { kept: keptDailySnapshots, prunedDays } = pruneOldDailySnapshots(
      Array.from(existingDailyMap.values()),
      todayLegendDay,
      currentSeasonId,
      37
    );
    for (const prunedDay of prunedDays) {
      const prunedPath = path.join(dailyDir, `${prunedDay}.json`);
      if (fs.existsSync(prunedPath)) {
        fs.unlinkSync(prunedPath);
      }
    }
    if (prunedDays.length > 0) {
      console.log(`🧹 Pruned ${prunedDays.length} old daily snapshot(s): ${prunedDays.join(', ')}`);
    }

    // Load all archived seasons
    const archivedSeasons: ArchivedSeasonBundle[] = [];
    for (const file of fs.readdirSync(seasonsDir)) {
      if (!file.endsWith('.json') || file.endsWith('-top200.json')) continue;
      try {
        const seasonStats = JSON.parse(fs.readFileSync(path.join(seasonsDir, file), 'utf8')) as SeasonArchiveStats;
        const top200Path = path.join(seasonsDir, `${seasonStats.seasonId}-top200.json`);
        let top200: SeasonTop200Archive | null = null;
        if (fs.existsSync(top200Path)) {
          top200 = JSON.parse(fs.readFileSync(top200Path, 'utf8')) as SeasonTop200Archive;
        }
        archivedSeasons.push({ stats: seasonStats, top200 });
      } catch {}
    }

    // Save latest-top200 cache & history index
    const latestTop200Cache: LatestTop200Cache = {
      version: 1,
      seasonId: currentSeasonId,
      updatedAt: nowIso,
      players: stats.topPlayersList,
    };
    fs.writeFileSync(latestTop200Path, JSON.stringify(latestTop200Cache));

    const currentSeasonDays = keptDailySnapshots
      .filter((s) => s.seasonId === currentSeasonId)
      .map((s) => s.legendDay)
      .sort();
    const newIndex: HistoryIndex = {
      version: 1,
      currentSeasonId,
      currentSeasonStartDay: currentSeasonDays[0] || currentSeasonStartDay,
      ...(lastEndedOfficialSeasonId ? { lastEndedOfficialSeasonId } : {}),
      ...(Object.keys(officialSeasonMap).length > 0 ? { pendingOfficialSeasonArchives: officialSeasonMap } : {}),
      lastUpdated: nowIso,
      dailyDays: keptDailySnapshots.map((s) => s.legendDay).sort(),
      archivedSeasons: archivedSeasons
        .map(({ stats: s, top200 }) => ({
          seasonId: s.seasonId,
          label: s.seasonId,
          startDay: s.startDay,
          endDay: s.endDay,
          daysCount: s.daysCount,
          attacksAnalyzed: s.attacksAnalyzed,
          hasTop200: Boolean(top200?.players?.length),
        }))
        .sort((a, b) => b.seasonId.localeCompare(a.seasonId)),
    };
    fs.writeFileSync(indexPath, JSON.stringify(newIndex, null, 2));

    // Fallback 24h baseline for Day-1 cold start trends
    const metaPath = path.join(dir, 'meta.json');
    const prevMetaPath = path.join(dir, 'meta-prev.json');
    let prevSummary: MetaSummary | null = null;

    if (fs.existsSync(metaPath)) {
      try {
        const existingMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as MetaData;
        if (isValidTrendBaseline(existingMeta.lastUpdated, nowIso)) {
          prevSummary = buildMetaSummary(existingMeta);
          fs.writeFileSync(prevMetaPath, JSON.stringify(prevSummary));
        }
      } catch {}
    }

    if (!prevSummary && fs.existsSync(prevMetaPath)) {
      try {
        const cachedPrev = JSON.parse(fs.readFileSync(prevMetaPath, 'utf8')) as MetaSummary;
        if (isValidTrendBaseline(cachedPrev.lastUpdated, nowIso)) {
          prevSummary = cachedPrev;
        }
      } catch {}
    }

    if (!prevSummary) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        const res = await fetch('https://sm1rks.github.io/coc-meta-tracker/meta-summary.json', {
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (res.ok) {
          const remoteSummary = (await res.json()) as MetaSummary;
          if (isValidTrendBaseline(remoteSummary.lastUpdated, nowIso)) {
            prevSummary = remoteSummary;
            fs.writeFileSync(prevMetaPath, JSON.stringify(prevSummary));
          }
        }
      } catch {}
    }

    const metaViews = buildMetaViews({
      dailySnapshots: keptDailySnapshots,
      archivedSeasons,
      currentSeasonId,
      liveTopPlayers: stats.topPlayersList,
      lastUpdated: nowIso,
      knownEquipment: KNOWN_EQUIPMENT,
      superTroopSet: ALL_SUPER_TROOPS,
      siegeMachineSet: ALL_SIEGE_MACHINES,
      fallbackPrevSummary: prevSummary,
    });

    const outputData = metaViews.views[metaViews.defaultTimeframeId];
    const viewsPath = path.join(dir, 'meta-views.json');
    fs.writeFileSync(viewsPath, JSON.stringify(metaViews));
    console.log(`Successfully wrote data/meta-views.json (${metaViews.timeframes.length} timeframes)!`);

    fs.writeFileSync(metaPath, JSON.stringify(outputData));
    console.log("Successfully wrote data/meta.json with REAL data!");

    // Write compact meta-summary.json to public/ for future 24h trend comparisons
    const summaryPath = path.join(process.cwd(), 'public', 'meta-summary.json');
    fs.writeFileSync(summaryPath, JSON.stringify(buildMetaSummary(outputData)));
    console.log("Successfully wrote public/meta-summary.json!");

    // Write tiny last-updated.json to public/ for the client-side auto-refresh check
    const lastUpdatedPath = path.join(process.cwd(), 'public', 'last-updated.json');
    fs.writeFileSync(lastUpdatedPath, JSON.stringify({ lastUpdated: outputData.lastUpdated }));
    console.log("Successfully wrote public/last-updated.json!");

    // Write per-player battlelogs to public/ for lazy expansion on the leaderboard
    const battlelogsPath = path.join(process.cwd(), 'public', 'battlelogs.json');
    fs.writeFileSync(battlelogsPath, JSON.stringify(battlelogsByTag));
    console.log(`Successfully wrote public/battlelogs.json for ${Object.keys(battlelogsByTag).length} players!`);

  } catch (err) {
    console.error("Failed to fetch data:", err);
    process.exit(1);
  }
}

fetchMeta();
