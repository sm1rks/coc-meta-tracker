import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

test('Sync Logic: UnitMap & EquipmentMap integrity', async () => {
  const { TroopMap, SpellMap, PetMap, ALL_SIEGE_MACHINES, ALL_SUPER_TROOPS, ALL_SQUADS } = await import('../src/data/UnitMap.ts');
  const { EquipmentMap, HeroMap } = await import('../src/data/equipmentMap.ts');

  assert.ok(Object.keys(TroopMap).length > 0, 'TroopMap must be populated');
  assert.ok(Object.keys(SpellMap).length > 0, 'SpellMap must be populated');
  assert.ok(Object.keys(PetMap).length > 0, 'PetMap must be populated');
  assert.ok(Object.keys(EquipmentMap).length > 0, 'EquipmentMap must be populated');
  assert.ok(Object.keys(HeroMap).length > 0, 'HeroMap must be populated');

  // Equipment ID 0 (Barbarian Puppet) must remain mapped and never be dropped as falsy
  assert.strictEqual(typeof EquipmentMap[0], 'string');
  assert.ok(EquipmentMap[0].length > 0, 'Equipment ID 0 must map to a non-empty name');

  assert.ok(ALL_SIEGE_MACHINES.size > 0, 'ALL_SIEGE_MACHINES must be populated');
  assert.ok(ALL_SUPER_TROOPS.size > 0, 'ALL_SUPER_TROOPS must be populated');
  assert.ok(ALL_SQUADS.size > 0, 'ALL_SQUADS must be populated');
});

test('Sync Logic: Placeholder icon existence and validity', async () => {
  const placeholderPath = path.join(rootDir, 'public', 'icons', 'placeholder.webp');
  assert.ok(fs.existsSync(placeholderPath), 'public/icons/placeholder.webp must exist');

  const buffer = fs.readFileSync(placeholderPath);
  assert.ok(buffer.length > 0, 'placeholder.webp must not be empty');
  assert.strictEqual(buffer.subarray(0, 4).toString('ascii'), 'RIFF', 'placeholder.webp must start with RIFF');
  assert.strictEqual(buffer.subarray(8, 12).toString('ascii'), 'WEBP', 'placeholder.webp format must be WEBP');

  const { placeholderIcon } = await import('../src/utils/iconUtils.ts');
  assert.ok(placeholderIcon.endsWith('icons/placeholder.webp'), 'placeholderIcon must point to placeholder.webp');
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

test('Icon Utils: resolves standard asset paths and target icon sizes', async () => {
  const { getHeroIcon, getEqIcon, getPetIcon, getTroopIcon, getSpellIcon, getSiegeMachineIcon, getTargetIconSize } = await import('../src/utils/iconUtils.ts');

  assert.ok(getHeroIcon('Barbarian King').endsWith('icons/Icon_HV_Hero_BarbarianKing.webp'));
  assert.ok(getEqIcon('Barbarian Puppet').endsWith('icons/Icon_HV_Equipment_BarbarianPuppet.webp'));
  assert.ok(getPetIcon('Spirit Fox').endsWith('icons/Icon_HV_Hero_Pets_Spirit_Fox.webp'));
  assert.ok(getTroopIcon('Root Rider').endsWith('icons/Icon_HV_Root_Rider.webp'));
  assert.ok(getSpellIcon('Rage Spell').endsWith('icons/Icon_HV_Spell_Rage.webp'));
  assert.ok(getSiegeMachineIcon('Troop Launcher').endsWith('icons/Icon_HV_Siege_Machine_Troop_Launcher.webp'));

  assert.strictEqual(getTargetIconSize('Icon_HV_Super_Troops.webp'), 128);
  assert.strictEqual(getTargetIconSize('Icon_HV_Hero_ArcherQueen.webp'), 96);
  assert.strictEqual(getTargetIconSize('Icon_HV_Battle.webp'), 96);
  assert.strictEqual(getTargetIconSize('Icon_HV_Equipment_Fireball.webp'), 80);
  assert.strictEqual(getTargetIconSize('Icon_HV_Dragon.webp'), 80);
  assert.strictEqual(getTargetIconSize('Icon_HV_Equipment_ElectroBoots.webp'), 64);
  assert.strictEqual(getTargetIconSize('Icon_HV_Hero_Pets_Spirit_Fox.webp'), 64);
});

test('Squad Logic: resolveTroopHousingSpace handles Workshop and null Squad entries', async () => {
  const { resolveTroopHousingSpace } = await import('../src/utils/squadUtils.ts');

  assert.strictEqual(resolveTroopHousingSpace({ name: 'P.E.K.K.A Titan Squad', housing_space: null }), 46);
  assert.strictEqual(resolveTroopHousingSpace({ name: 'Baby Dragon Squad', housing_space: null }), 26);
  assert.strictEqual(resolveTroopHousingSpace({ name: 'Dragons Squad', housing_space: 85 }), 85);
  assert.strictEqual(resolveTroopHousingSpace({ name: 'Wall Wrecker', production_building: 'Workshop', housing_space: 1 }), 0);
});

test('Squad Logic: expandSquadTroops unwraps Squads into constituent troops', async () => {
  const { expandSquadTroops } = await import('../src/utils/squadUtils.ts');

  assert.deepStrictEqual(expandSquadTroops({ 'Dragons Squad': 2, Balloon: 4 }), {
    Dragon: 4,
    'Dragon Rider': 4,
    Balloon: 4,
  });
  assert.deepStrictEqual(expandSquadTroops({ 'Healer Squad': 1, 'Miner Squad': 2, 'Hog Rider Squad': 2 }), {
    Balloon: 1,
    Healer: 5,
    Miner: 20,
    'Hog Rider': 24,
  });
  assert.deepStrictEqual(expandSquadTroops({ 'P.E.K.K.A Titan Squad': 2, 'Wall Breaker Squad': 1 }), {
    'P.E.K.K.A': 2,
    'Electro Titan': 2,
    'Wall Breaker': 5,
  });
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

test('Display Utils: sortHeroesByOrder and clampPct', async () => {
  const { sortHeroesByOrder, clampPct } = await import('../src/utils/armyDisplay.ts');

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
