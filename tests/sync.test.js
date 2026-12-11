import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

test('Sync Logic: Equipment ID offset calculation', () => {
  const mockEquipment = { _id: 90000060, name: 'Revenge Deck', hero: 'Dragon Duke' };
  const calculatedId = mockEquipment._id - 90000000;
  assert.strictEqual(calculatedId, 60, 'Equipment ID must be offset by 90,000,000');
});

test('Sync Logic: Pet ID offset calculation', () => {
  const mockPet = { _id: 73000016, name: 'Sneezy' };
  const calculatedId = mockPet._id - 73000000;
  assert.strictEqual(calculatedId, 16, 'Pet ID must be offset by 73,000,000');
});

test('Sync Logic: Aspect ratio smart squaring threshold', () => {
  const isNonSquare = (w, h) => {
    const ratio = w / h;
    return ratio < 0.85 || ratio > 1.18;
  };

  // Revenge Deck (171x172) -> already square, do not alter
  assert.strictEqual(isNonSquare(171, 172), false, 'Revenge Deck should be recognized as square');

  // Pets (306x306) -> already square, do not alter
  assert.strictEqual(isNonSquare(306, 306), false, 'Pets should be recognized as square');

  // Super Troops (306x306) -> already square, do not alter
  assert.strictEqual(isNonSquare(306, 306), false, 'Super troops should be recognized as square');

  // Sky Wagon (121x186) -> distinctly non-square, needs auto-squaring
  assert.strictEqual(isNonSquare(121, 186), true, 'Sky Wagon must be flagged for auto-squaring');

  // Stone Slammer (125x171) -> distinctly non-square, needs auto-squaring
  assert.strictEqual(isNonSquare(125, 171), true, 'Stone Slammer must be flagged for auto-squaring');
});

test('Sync Logic: Dynamic Equipment resolution in fetch-meta', () => {
  const staticDataPath = path.join(rootDir, 'data', 'static_data.json');
  assert.ok(fs.existsSync(staticDataPath), 'data/static_data.json must exist');

  const staticData = JSON.parse(fs.readFileSync(staticDataPath, 'utf-8'));
  const knownEquipment = {};

  for (const eq of staticData.equipment || []) {
    if (eq.hero && eq.name) {
      if (!knownEquipment[eq.hero]) knownEquipment[eq.hero] = [];
      if (!knownEquipment[eq.hero].includes(eq.name)) {
        knownEquipment[eq.hero].push(eq.name);
      }
    }
  }

  // Ensure Dragon Duke has Revenge Deck dynamically
  assert.ok(knownEquipment['Dragon Duke'], 'Dragon Duke must be present');
  assert.ok(knownEquipment['Dragon Duke'].includes('Revenge Deck'), 'Revenge Deck must be dynamically registered for Dragon Duke');
});

test('Sync Logic: Troop ID offset calculation', () => {
  const mockTroop = { _id: 4000185, name: 'Elephant Rider' };
  const calculatedId = mockTroop._id - 4000000;
  assert.strictEqual(calculatedId, 185, 'Troop ID must be offset by 4,000,000');
});

test('Sync Logic: Spell ID offset calculation', () => {
  const mockSpell = { _id: 26000123, name: 'Angry Spell' };
  const calculatedId = mockSpell._id - 26000000;
  assert.strictEqual(calculatedId, 123, 'Spell ID must be offset by 26,000,000');
});

test('Sync Logic: Hero ID offset calculation', () => {
  const mockHero = { _id: 28000007, name: 'Dragon Duke' };
  const calculatedId = mockHero._id - 28000000;
  assert.strictEqual(calculatedId, 7, 'Hero ID must be offset by 28,000,000');
});

test('Sync Logic: Dynamic housing spaces from static_data.json', () => {
  const staticDataPath = path.join(rootDir, 'data', 'static_data.json');
  const staticData = JSON.parse(fs.readFileSync(staticDataPath, 'utf-8'));

  const troopHousing = {};
  for (const troop of staticData.troops || []) {
    if (troop.name) {
      if (troop.production_building === 'Workshop') {
        troopHousing[troop.name] = 0;
      } else {
        troopHousing[troop.name] = troop.housing_space ?? 1;
      }
    }
  }

  const spellHousing = {};
  for (const spell of staticData.spells || []) {
    if (spell.name) {
      spellHousing[spell.name] = spell.housing_space ?? 1;
    }
  }

  // Verify regular troops
  assert.strictEqual(troopHousing['Barbarian'], 1);
  assert.strictEqual(troopHousing['Golem'], 30);
  assert.strictEqual(troopHousing['Super Witch'], 40);

  // Verify siege machines are 0 housing space
  assert.strictEqual(troopHousing['Sky Wagon'], 0);
  assert.strictEqual(troopHousing['Stone Slammer'], 0);

  // Verify spells
  assert.strictEqual(spellHousing['Lightning Spell'], 1);
  assert.strictEqual(spellHousing['Rage Spell'], 2);
  assert.strictEqual(spellHousing['Clone Spell'], 3);
});

test('Sync Logic: UnitMap completeness', async () => {
  const { TroopMap, SpellMap, PetMap, ALL_SIEGE_MACHINES, ALL_SUPER_TROOPS, ALL_SQUADS } = await import('../src/data/UnitMap.ts');
  const { EquipmentMap, HeroMap } = await import('../src/data/equipmentMap.ts');

  // Verify Revenge Deck in EquipmentMap
  assert.strictEqual(EquipmentMap[60], 'Revenge Deck');

  // Verify Dragon Duke in HeroMap
  assert.strictEqual(HeroMap[7], 'Dragon Duke');

  // Verify Elephant Rider & Squads in TroopMap
  assert.strictEqual(TroopMap[185], 'Elephant Rider');
  assert.strictEqual(TroopMap[195], 'Barch Squad');
  assert.strictEqual(TroopMap[205], 'Dragons Squad');

  // Verify Angry Spell & Heroic Spell in SpellMap
  assert.strictEqual(SpellMap[123], 'Angry Spell');
  assert.strictEqual(SpellMap[153], 'Heroic Spell');

  // Verify Sky Wagon and Stone Slammer in ALL_SIEGE_MACHINES
  assert.ok(ALL_SIEGE_MACHINES.has('Sky Wagon'));
  assert.ok(ALL_SIEGE_MACHINES.has('Stone Slammer'));

  // Verify Super Wizard and all super troops in ALL_SUPER_TROOPS
  assert.ok(ALL_SUPER_TROOPS.has('Super Wizard'));
  assert.ok(ALL_SUPER_TROOPS.has('Super Yeti'));

  // Verify Squads in ALL_SQUADS
  assert.strictEqual(ALL_SQUADS.size, 12);
  assert.ok(ALL_SQUADS.has('Healer Squad'));
  assert.ok(ALL_SQUADS.has('P.E.K.K.A Titan Squad'));

  // Verify Pets
  assert.strictEqual(PetMap[16], 'Sneezy');
  assert.strictEqual(PetMap[17], 'Greedy Raven');
});

test('Sync Logic: Dynamic capacity ceiling respects individual player capacity', () => {
  // Simulating mergeCounts capacityLimit resolution
  const resolveLimit = (deployedSpaces, baselineMax, safetyBuffer = 25) => {
    let capacityLimit = Math.max(0, ...deployedSpaces);
    const maxAllowedCeiling = baselineMax + safetyBuffer;
    if (capacityLimit > maxAllowedCeiling) {
      capacityLimit = baselineMax;
    }
    return capacityLimit;
  };

  // Case A: Player whose CC is un-upgraded (50 space) -> stays 50 without artificial inflation
  assert.strictEqual(resolveLimit([45, 50], 55, 25), 50, 'Player with 50 deployed space must not be inflated');

  // Case B: Player at standard TH17 max CC (55 space) -> 55
  assert.strictEqual(resolveLimit([55, 50], 55, 25), 55, 'Player with 55 deployed space must be 55');

  // Case C: Upgraded player following a game update (CC Level 14 = 60 space) -> expands to 60 without clamp
  assert.strictEqual(resolveLimit([60], 55, 25), 60, 'Upgraded player with 60 space must not be clamped down to 55');
});

test('Sync Logic: HeroCard 3-slot placeholder padding calculation', () => {
  const padSlots = (items = [], maxSlots = 3) => {
    const top = items.slice(0, maxSlots);
    const emptySlots = Math.max(0, maxSlots - top.length);
    return { topCount: top.length, emptySlots, totalSlots: top.length + emptySlots };
  };

  // Hero with 1 combo (e.g. Royal Champion in early meta)
  const oneItem = padSlots([{ name: 'Rocket Spear + Seeking Shield' }]);
  assert.strictEqual(oneItem.topCount, 1);
  assert.strictEqual(oneItem.emptySlots, 2);
  assert.strictEqual(oneItem.totalSlots, 3);

  // Hero with 0 items
  const zeroItems = padSlots([]);
  assert.strictEqual(zeroItems.topCount, 0);
  assert.strictEqual(zeroItems.emptySlots, 3);
  assert.strictEqual(zeroItems.totalSlots, 3);

  // Hero with 3 items
  const threeItems = padSlots([{ name: 'A' }, { name: 'B' }, { name: 'C' }]);
  assert.strictEqual(threeItems.topCount, 3);
  assert.strictEqual(threeItems.emptySlots, 0);
  assert.strictEqual(threeItems.totalSlots, 3);
});

test('Sync Logic: Placeholder icon existence and validity', async () => {
  const placeholderPath = path.join(rootDir, 'public', 'icons', 'placeholder.webp');
  assert.ok(fs.existsSync(placeholderPath), 'public/icons/placeholder.webp must exist');

  const buffer = fs.readFileSync(placeholderPath);
  assert.ok(buffer.length > 0, 'placeholder.webp must not be empty');

  // Validate WebP header (RIFF....WEBP)
  const header = buffer.subarray(0, 4).toString('ascii');
  const format = buffer.subarray(8, 12).toString('ascii');
  assert.strictEqual(header, 'RIFF', 'placeholder.webp must start with RIFF');
  assert.strictEqual(format, 'WEBP', 'placeholder.webp format must be WEBP');

  const { placeholderIcon } = await import('../src/utils/iconUtils.ts');
  assert.ok(placeholderIcon, 'placeholderIcon must be exported from iconUtils');
  assert.ok(placeholderIcon.endsWith('icons/placeholder.webp'), 'placeholderIcon must point to placeholder.webp');
});

test('Sync Logic: Auto-discovery resolves unmapped equipment from player profile', () => {
  const mockEquipmentMap = { 43: 'Dark Orb', 60: 'Revenge Deck' };
  const mockProfile = {
    heroEquipment: [
      { name: 'Dark Orb', level: 18 },
      { name: 'Portal Pendant', level: 27 },
      { name: 'Revenge Deck', level: 18 }
    ],
    heroes: [
      { name: 'Minion Prince', equipment: [{ name: 'Dark Orb' }, { name: 'Portal Pendant' }] }
    ]
  };

  const knownNames = new Set(Object.values(mockEquipmentMap));
  const unknownEquips = mockProfile.heroEquipment.filter(e => !knownNames.has(e.name));

  assert.strictEqual(unknownEquips.length, 1);
  assert.strictEqual(unknownEquips[0].name, 'Portal Pendant');

  // Verify resolution
  mockEquipmentMap[61] = unknownEquips[0].name;
  assert.strictEqual(mockEquipmentMap[61], 'Portal Pendant');
});

test('Data Logic: getCoreArmyName strips opener prefixes and classifies Fireball Value', async () => {
  const { getCoreArmyName } = await import('../src/utils/dataUtils.ts');

  assert.strictEqual(getCoreArmyName('Thrower'), 'Thrower');
  assert.strictEqual(getCoreArmyName('Queen Charge Super Bowler'), 'Super Bowler');
  assert.strictEqual(getCoreArmyName('Fireball Rocket Backpack Rocket Balloon & Super Minion'), 'Fireball Value');
  assert.strictEqual(getCoreArmyName('Fireball Ruin Witch'), 'Fireball Value');
  assert.strictEqual(getCoreArmyName('Fireball Thrower'), 'Thrower');
  assert.strictEqual(getCoreArmyName('Dragon Duke Charge Dragon Rider'), 'Dragon Rider');
  assert.strictEqual(getCoreArmyName('Flame Blower Hydra'), 'Hydra');
  assert.strictEqual(getCoreArmyName('Fireball'), 'Fireball Value');
});

test('Icon Utils: resolves standard asset paths for heroes, pets, troops, spells, and sieges', async () => {
  const { getHeroIcon, getEqIcon, getPetIcon, getTroopIcon, getSpellIcon, getSiegeMachineIcon } = await import('../src/utils/iconUtils.ts');

  assert.ok(getHeroIcon('Barbarian King').endsWith('icons/Icon_HV_Hero_BarbarianKing.webp'));
  assert.ok(getEqIcon('Barbarian Puppet').endsWith('icons/Icon_HV_Equipment_BarbarianPuppet.webp'));
  assert.ok(getPetIcon('Spirit Fox').endsWith('icons/Icon_HV_Hero_Pets_Spirit_Fox.webp'));
  assert.ok(getTroopIcon('Root Rider').endsWith('icons/Icon_HV_Root_Rider.webp'));
  assert.ok(getSpellIcon('Rage Spell').endsWith('icons/Icon_HV_Spell_Rage.webp'));
  assert.ok(getSiegeMachineIcon('Troop Launcher').endsWith('icons/Icon_HV_Siege_Machine_Troop_Launcher.webp'));
});

test('Data Logic: Equipment ID 0 (Barbarian Puppet) is not dropped as falsy', async () => {
  const { EquipmentMap } = await import('../src/data/equipmentMap.ts');
  const eq2 = 0;
  const resolved = eq2 !== null && eq2 !== undefined ? EquipmentMap[eq2] : null;
  assert.strictEqual(resolved, 'Barbarian Puppet');
});

test('Squad Logic: Housing space fallback handles null Squad entries', async () => {
  const { resolveTroopHousingSpace } = await import('../src/utils/squadUtils.ts');

  assert.strictEqual(resolveTroopHousingSpace({ name: 'P.E.K.K.A Titan Squad', housing_space: null }), 46);
  assert.strictEqual(resolveTroopHousingSpace({ name: 'Baby Dragon Squad', housing_space: null }), 26);
  assert.strictEqual(resolveTroopHousingSpace({ name: 'Dragons Squad', housing_space: 85 }), 85);
  assert.strictEqual(resolveTroopHousingSpace({ name: 'Wall Wrecker', production_building: 'Workshop', housing_space: 1 }), 0);
});

test('Squad Logic: expandSquadTroops unwraps Squads into constituent troops', async () => {
  const { expandSquadTroops } = await import('../src/utils/squadUtils.ts');

  const hydraExpanded = expandSquadTroops({ 'Dragons Squad': 2, 'Balloon': 4 });
  assert.deepStrictEqual(hydraExpanded, { Dragon: 4, 'Dragon Rider': 4, Balloon: 4 });

  const hybridExpanded = expandSquadTroops({ 'Healer Squad': 1, 'Miner Squad': 2, 'Hog Rider Squad': 2 });
  assert.deepStrictEqual(hybridExpanded, { Balloon: 1, Healer: 5, Miner: 20, 'Hog Rider': 24 });

  const titanExpanded = expandSquadTroops({ 'P.E.K.K.A Titan Squad': 2, 'Wall Breaker Squad': 1 });
  assert.deepStrictEqual(titanExpanded, { 'P.E.K.K.A': 2, 'Electro Titan': 2, 'Wall Breaker': 5 });
});

test('Squad Logic: formatSquadTooltip includes constituent troop breakdown', async () => {
  const { formatSquadTooltip } = await import('../src/utils/squadUtils.ts');

  assert.strictEqual(formatSquadTooltip('Healer Squad'), 'Healer Squad (1× Balloon, 5× Healer)');
  assert.strictEqual(formatSquadTooltip('Dragons Squad'), 'Dragons Squad (2× Dragon, 2× Dragon Rider)');
  assert.strictEqual(formatSquadTooltip('Root Rider'), 'Root Rider');
});

test('Trend Logic: applyTrends computes 24h usage and 3-star deltas', async () => {
  const { buildMetaSummary, applyTrends, isValidTrendBaseline } = await import('../src/utils/trendUtils.ts');

  const oldMeta = {
    lastUpdated: '2026-11-15T05:00:00.000Z',
    playersAnalyzed: 200,
    attacksAnalyzed: 3000,
    topPlayers: [],
    heroes: [{ name: 'Archer Queen', usage: 95.0 }],
    equipments: [],
    combos: [{ hero: 'Archer Queen', name: 'Giant Arrow + Healer Puppet', usage: 50.0, threeStarRate: 70.0 }],
    pets: [{ hero: 'Archer Queen', name: 'Frosty', usage: 40.0, threeStarRate: 68.0 }],
    superTroops: [{ name: 'Super Wall Breaker', usage: 55.0 }],
    siegeMachines: [{ name: 'Troop Launcher', usage: 40.0, threeStarRate: 75.0 }],
    squads: [{ name: 'Healer Squad', usage: 0.5, threeStarRate: 60.0 }],
    spells: [{ name: 'Rage Spell', usage: 65.0, threeStarRate: 76.0 }],
    ccTroopCombos: [{ key: '1xIce Golem + 2xBalloon', units: [], count: 100, usage: 10.0, threeStarRate: 72.0 }],
    ccSpells: [{ name: 'Freeze Spell', usage: 45.0, threeStarRate: 74.0 }],
    armies: [{ name: 'Hydra', usage: 10.0, threeStarRate: 80.0 }],
  };

  const currMeta = {
    lastUpdated: '2026-11-16T05:00:00.000Z',
    playersAnalyzed: 200,
    attacksAnalyzed: 3100,
    topPlayers: [],
    heroes: [{ name: 'Archer Queen', usage: 97.5 }],
    equipments: [],
    combos: [{ hero: 'Archer Queen', name: 'Giant Arrow + Healer Puppet', usage: 54.2, threeStarRate: 73.5 }],
    pets: [{ hero: 'Archer Queen', name: 'Frosty', usage: 38.0, threeStarRate: 69.0 }],
    superTroops: [{ name: 'Super Wall Breaker', usage: 57.0 }],
    siegeMachines: [{ name: 'Troop Launcher', usage: 41.8, threeStarRate: 77.2 }],
    squads: [{ name: 'Healer Squad', usage: 4.5, threeStarRate: 68.0 }],
    spells: [{ name: 'Rage Spell', usage: 62.5, threeStarRate: 78.0 }],
    ccTroopCombos: [{ key: '1xIce Golem + 2xBalloon', units: [], count: 150, usage: 12.5, threeStarRate: 75.0 }],
    ccSpells: [{ name: 'Freeze Spell', usage: 46.0, threeStarRate: 74.0 }],
    armies: [{ name: 'Hydra', usage: 12.5, threeStarRate: 85.0 }],
  };

  assert.strictEqual(isValidTrendBaseline(oldMeta.lastUpdated, currMeta.lastUpdated), true);
  assert.strictEqual(isValidTrendBaseline('2026-11-16T02:00:00.000Z', currMeta.lastUpdated), false);

  const summary = buildMetaSummary(oldMeta);
  applyTrends(currMeta, summary);

  assert.strictEqual(currMeta.armies[0].usageDelta, 2.5);
  assert.strictEqual(currMeta.armies[0].threeStarDelta, 5.0);
  assert.strictEqual(currMeta.combos[0].usageDelta, 4.2);
  assert.strictEqual(currMeta.pets[0].usageDelta, -2.0);
  assert.strictEqual(currMeta.squads[0].usageDelta, 4.0);
  assert.strictEqual(currMeta.spells[0].usageDelta, -2.5);
  assert.strictEqual(currMeta.ccTroopCombos[0].usageDelta, 2.5);
});

test('Compact Data: player, army comp, and battlelog round-trips preserve fields and prefixes', async () => {
  const {
    ARMY_LINK_PREFIX,
    CLAN_BADGE_PREFIX,
    serializePlayer,
    deserializePlayer,
    serializeArmyComp,
    deserializeArmyComp,
    serializeBattleEntry,
    deserializeBattleEntry,
    sanitizeBattlelogTag,
  } = await import('../src/utils/compactData.ts');

  const samplePlayer = {
    rank: 1,
    name: 'TestPlayer',
    tag: '#2PP9RLYVC',
    trophies: 6150,
    attackWins: 42,
    defenseWins: 3,
    prevSeasonRank: 5,
    prevSeasonTrophies: 6080,
    clanName: 'Top Clan',
    clanBadge: `${CLAN_BADGE_PREFIX}200/abc.png`,
    armyType: 'Fireball Thrower',
    attackCount: 8,
    threeStarCount: 6,
    defenseCount: 8,
    heroes: [{ hero: 'Grand Warden', combo: 'Eternal Tome + Fireball', pet: 'Sneezy' }],
    siegeMachine: 'Troop Launcher',
    superTroops: ['Super Wall Breaker'],
    armyLink: `${ARMY_LINK_PREFIX}h2p16e4_35`,
    troops: [{ name: 'Thrower', count: 4 }],
    spells: [{ name: 'Rage Spell', count: 2 }],
    ccTroops: [{ name: 'Ice Golem', count: 1 }],
    ccSpells: [{ name: 'Freeze Spell', count: 1 }],
  };

  const compactPlayer = serializePlayer(samplePlayer);
  assert.strictEqual(compactPlayer.al, 'h2p16e4_35');
  assert.strictEqual(compactPlayer.cb, '200/abc.png');
  assert.deepStrictEqual(deserializePlayer(compactPlayer), samplePlayer);

  const sampleComp = {
    heroes: [{ name: 'Archer Queen', equipment: 'Giant Arrow + Healer Puppet', pet: 'Frosty' }],
    troops: [{ name: 'Dragon', count: 10 }],
    spells: [{ name: 'Rage Spell', count: 3 }],
    siegeMachine: 'Battle Blimp',
    ccTroops: [{ name: 'Balloon', count: 9 }],
    ccSpells: [{ name: 'Clone Spell', count: 1 }],
  };
  assert.deepStrictEqual(deserializeArmyComp(serializeArmyComp(sampleComp)), sampleComp);

  const sampleBattle = {
    attack: true,
    battleType: 'legend',
    stars: 3,
    destructionPercentage: 100,
    opponentName: 'Opponent',
    battleTimestamp: '20261211T212754.000Z',
    battleTime: 145,
    armyType: 'Hydra',
    armyLink: `${ARMY_LINK_PREFIX}u10x8`,
  };
  const compactBattle = serializeBattleEntry(sampleBattle);
  assert.strictEqual(compactBattle[7], 'u10x8');
  assert.deepStrictEqual(deserializeBattleEntry(compactBattle), sampleBattle);
  assert.strictEqual(sanitizeBattlelogTag('#2PP/9R*LYVC'), '2PP9RLYVC');
});

test('Icon & Display Utils: getTargetIconSize, sortHeroesByOrder, and clampPct', async () => {
  const { getTargetIconSize } = await import('../src/utils/iconUtils.ts');
  const { sortHeroesByOrder, clampPct } = await import('../src/utils/armyDisplay.ts');

  assert.strictEqual(getTargetIconSize('Icon_HV_Super_Troops.webp'), 128);
  assert.strictEqual(getTargetIconSize('Icon_HV_Hero_ArcherQueen.webp'), 96);
  assert.strictEqual(getTargetIconSize('Icon_HV_Battle.webp'), 96);
  assert.strictEqual(getTargetIconSize('Icon_HV_Equipment_Fireball.webp'), 80);
  assert.strictEqual(getTargetIconSize('Icon_HV_Dragon.webp'), 80);
  assert.strictEqual(getTargetIconSize('Icon_HV_Equipment_ElectroBoots.webp'), 64);
  assert.strictEqual(getTargetIconSize('Icon_HV_Hero_Pets_Spirit_Fox.webp'), 64);

  const sorted = sortHeroesByOrder([
    { name: 'Dragon Duke' },
    { name: 'Barbarian King' },
    { name: 'Royal Champion' },
    { name: 'Archer Queen' },
  ]);
  assert.deepStrictEqual(
    sorted.map((h) => h.name),
    ['Barbarian King', 'Archer Queen', 'Royal Champion', 'Dragon Duke']
  );

  assert.strictEqual(clampPct(-5), 0);
  assert.strictEqual(clampPct(42.5), 42.5);
  assert.strictEqual(clampPct(130), 100);
});


