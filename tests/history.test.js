import test from 'node:test';
import assert from 'node:assert';
import {
  addDaysToIsoDate,
  aggregateSnapshotsToMetaData,
  buildMetaViews,
  createEmptyDailySnapshot,
  detectCurrentSeasonId,
  formatSeasonLabel,
  getLegendDayFromMs,
  mergeFinalSeasonRankings,
  mergeSnapshotsToSeasonArchive,
  parseCocTimestampMs,
  parseOfficialSeasonId,
  pruneOldDailySnapshots,
  resolveDaySeasonId,
  resolveSeasonFromOfficialList,
  shouldUpdateDailySnapshot,
} from '../src/utils/historyUtils.ts';

function makeSampleSnapshot(legendDay, seasonId, opts = {}) {
  const snap = createEmptyDailySnapshot(legendDay, seasonId, `${legendDay}T23:55:00.000Z`);
  const laloBattles = opts.laloBattles ?? 6;
  const laloThreeStars = opts.laloThreeStars ?? 4;
  const hydraBattles = opts.hydraBattles ?? 4;
  const hydraThreeStars = opts.hydraThreeStars ?? 2;
  const total = laloBattles + hydraBattles;

  snap.attacksAnalyzed = total;
  snap.playerTags = opts.playerTags ?? ['#P1', '#P2', '#P3'];
  snap.playersAnalyzed = snap.playerTags.length;

  snap.armies['LaLo'] = {
    battlesCount: laloBattles,
    threeStarCount: laloThreeStars,
    playerTags: ['#P1', '#P2'],
    heroes: {
      'Archer Queen': {
        count: laloBattles,
        equipments: { 'Action Figure + Giant Arrow': laloBattles },
        pets: { Frosty: laloBattles },
      },
    },
    troopTotals: { Balloon: laloBattles * 20, 'Rocket Balloon': laloBattles * 2, 'Sky Wagon': laloBattles },
    sampleComp: {
      armyLink: `https://link.clashofclans.com/en?action=CopyArmy&army=lalo-${legendDay}`,
      troops: [{ name: 'Balloon', count: 20 }],
      spells: [{ name: 'Freeze Spell', count: 4 }],
      ccTroops: [{ name: 'Ice Hound', count: 1 }],
      ccSpells: [{ name: 'Poison Spell', count: 1 }],
    },
  };

  snap.armies['Hydra'] = {
    battlesCount: hydraBattles,
    threeStarCount: hydraThreeStars,
    playerTags: ['#P2', '#P3'],
    heroes: {
      'Archer Queen': {
        count: hydraBattles,
        equipments: { 'Action Figure + Magic Mirror': hydraBattles },
        pets: { Unicorn: hydraBattles },
      },
    },
    troopTotals: { Dragon: hydraBattles * 8, 'Troop Launcher': hydraBattles },
    sampleComp: {
      armyLink: `https://link.clashofclans.com/en?action=CopyArmy&army=hydra-${legendDay}`,
      troops: [{ name: 'Dragon', count: 8 }],
      spells: [{ name: 'Rage Spell', count: 3 }],
      ccTroops: [{ name: 'Balloon', count: 4 }],
      ccSpells: [{ name: 'Overgrowth Spell', count: 1 }],
    },
  };

  snap.heroes['Archer Queen'] = { count: total };
  snap.equipments['Archer Queen'] = {
    'Action Figure': total,
    'Giant Arrow': laloBattles,
    'Magic Mirror': hydraBattles,
  };
  snap.combos['Archer Queen'] = {
    'Action Figure + Giant Arrow': { count: laloBattles, threeStars: laloThreeStars },
    'Action Figure + Magic Mirror': { count: hydraBattles, threeStars: hydraThreeStars },
  };
  snap.pets['Archer Queen'] = {
    Frosty: { count: laloBattles, threeStars: laloThreeStars },
    Unicorn: { count: hydraBattles, threeStars: hydraThreeStars },
  };
  snap.superTroops['Rocket Balloon'] = laloBattles;
  snap.siegeMachines['Sky Wagon'] = { count: laloBattles, threeStars: laloThreeStars };
  snap.siegeMachines['Troop Launcher'] = { count: hydraBattles, threeStars: hydraThreeStars };
  snap.spells['Freeze Spell'] = { count: laloBattles, threeStars: laloThreeStars };
  snap.spells['Rage Spell'] = { count: hydraBattles, threeStars: hydraThreeStars };

  return snap;
}

test('History: Legend Day boundary at 05:00 UTC handles 11:55-11:58 PM EST attacks', () => {
  // 2026-11-30 04:55:00Z = 11:55 PM EST on Nov 29 -> belongs to 2026-11-29 Legend Day
  const ms0455 = parseCocTimestampMs('20261130T045500.000Z');
  const ms0458 = parseCocTimestampMs('20261130T045830.000Z');
  const ms0500 = parseCocTimestampMs('20261130T050000.000Z');

  assert.strictEqual(getLegendDayFromMs(ms0455), '2026-11-29');
  assert.strictEqual(getLegendDayFromMs(ms0458), '2026-11-29');
  assert.strictEqual(getLegendDayFromMs(ms0500), '2026-11-30');
  assert.strictEqual(addDaysToIsoDate('2026-11-30', 1), '2026-12-01');
  assert.strictEqual(addDaysToIsoDate('2026-12-01', -2), '2026-11-29');
});

test('History: detectCurrentSeasonId derives current season and handles Dec->Jan rollover', () => {
  const nov = detectCurrentSeasonId(['2026-10', '2026-10', '2026-09', undefined], '2026-11-15');
  assert.strictEqual(nov.previousSeasonId, '2026-10');
  assert.strictEqual(nov.currentSeasonId, '2026-11');
  assert.strictEqual(formatSeasonLabel('2026-11'), 'Nov 2026');

  const jan = detectCurrentSeasonId(['2026-12', '2026-12'], '2027-01-02');
  assert.strictEqual(jan.previousSeasonId, '2026-12');
  assert.strictEqual(jan.currentSeasonId, '2027-01');
  assert.strictEqual(formatSeasonLabel('2027-01'), 'Jan 2027');

  const fallback = detectCurrentSeasonId([undefined, null], '2026-11-15');
  assert.strictEqual(fallback.currentSeasonId, '2026-11');
  assert.strictEqual(fallback.previousSeasonId, null);
});

test('History: shouldUpdateDailySnapshot backfills late yesterday attacks and blocks stale/partial overwrites', () => {
  const today = '2026-11-30';
  const yesterday = '2026-11-29';
  const twoDaysAgo = '2026-11-28';

  const existingYest = makeSampleSnapshot(yesterday, '2026-11');
  existingYest.attacksAnalyzed = 1590;

  const fullerYest = makeSampleSnapshot(yesterday, '2026-11');
  fullerYest.attacksAnalyzed = 1602;
  assert.strictEqual(shouldUpdateDailySnapshot(existingYest, fullerYest, today), true);

  const smallerYest = makeSampleSnapshot(yesterday, '2026-11');
  smallerYest.attacksAnalyzed = 1500;
  assert.strictEqual(shouldUpdateDailySnapshot(existingYest, smallerYest, today), false);

  const tinyNewYest = makeSampleSnapshot(yesterday, '2026-11');
  tinyNewYest.attacksAnalyzed = 12;
  assert.strictEqual(shouldUpdateDailySnapshot(null, tinyNewYest, today, 50), false);

  const staleSnap = makeSampleSnapshot(twoDaysAgo, '2026-11');
  staleSnap.attacksAnalyzed = 2000;
  assert.strictEqual(shouldUpdateDailySnapshot(null, staleSnap, today), false);

  const todaySnap = makeSampleSnapshot(today, '2026-11');
  todaySnap.attacksAnalyzed = 10;
  assert.strictEqual(shouldUpdateDailySnapshot(null, todaySnap, today), true);
});

test('History: resolveDaySeasonId assigns previous season to yesterday on rollover day', () => {
  assert.strictEqual(
    resolveDaySeasonId('2026-11-29', '2026-11-30', null, '2026-12', '2026-11'),
    '2026-11'
  );
  assert.strictEqual(
    resolveDaySeasonId('2026-11-30', '2026-11-30', null, '2026-12', '2026-11'),
    '2026-12'
  );
  const existing = makeSampleSnapshot('2026-11-29', '2026-11');
  assert.strictEqual(
    resolveDaySeasonId('2026-11-29', '2026-11-30', existing, '2026-12', '2026-12'),
    '2026-11'
  );
});

test('History: season archiving and final Top 200 merge preserve armies and apply official ranks', () => {
  const d1 = makeSampleSnapshot('2026-10-25', '2026-10', {
    laloBattles: 6,
    laloThreeStars: 3,
    hydraBattles: 4,
    hydraThreeStars: 2,
    playerTags: ['#P1', '#P2'],
  });
  const d2 = makeSampleSnapshot('2026-10-26', '2026-10', {
    laloBattles: 4,
    laloThreeStars: 4,
    hydraBattles: 6,
    hydraThreeStars: 3,
    playerTags: ['#P2', '#P3'],
  });

  const archive = mergeSnapshotsToSeasonArchive('2026-10', [d2, d1], '2026-10-27T05:10:00.000Z');
  assert.strictEqual(archive.daysCount, 2);
  assert.strictEqual(archive.startDay, '2026-10-25');
  assert.strictEqual(archive.endDay, '2026-10-26');
  assert.strictEqual(archive.attacksAnalyzed, 20);
  assert.strictEqual(archive.playersAnalyzed, 3);
  assert.strictEqual(archive.armies['LaLo'].battlesCount, 10);
  assert.strictEqual(archive.armies['LaLo'].threeStarCount, 7);

  const cached = [
    { rank: 1, name: 'Alice', tag: '#A', trophies: 6050, clanName: 'C1', clanBadge: '', armyType: 'LaLo', armyLink: 'link-a' },
    { rank: 2, name: 'Bob', tag: '#B', trophies: 6040, clanName: 'C2', clanBadge: '', armyType: 'Hydra', armyLink: 'link-b' },
  ];
  const official = [
    { rank: 1, name: 'Bob', tag: '#B', trophies: 6099, clan: { name: 'C2-New' } },
    { rank: 2, name: 'Alice', tag: '#A', trophies: 6088, clan: { name: 'C1' } },
    { rank: 3, name: 'Charlie', tag: '#C', trophies: 6077, clan: { name: 'C3' } },
  ];

  const finalTop = mergeFinalSeasonRankings(official, cached);
  assert.strictEqual(finalTop.length, 3);
  assert.strictEqual(finalTop[0].tag, '#B');
  assert.strictEqual(finalTop[0].rank, 1);
  assert.strictEqual(finalTop[0].trophies, 6099);
  assert.strictEqual(finalTop[0].armyType, 'Hydra');
  assert.strictEqual(finalTop[2].tag, '#C');
  assert.strictEqual(finalTop[2].armyType, 'Unknown');
});

test('History: pruneOldDailySnapshots keeps current season even beyond 37 days and prunes older finished days', () => {
  const snaps = [
    makeSampleSnapshot('2026-10-10', '2026-10'), // > 37 days & old season -> prune
    makeSampleSnapshot('2026-10-26', '2026-10'), // within 37 days -> keep
    makeSampleSnapshot('2026-10-20', '2026-11'), // hypothetical 42-day current season -> keep
    makeSampleSnapshot('2026-11-30', '2026-11'), // today -> keep
  ];

  const { kept, prunedDays } = pruneOldDailySnapshots(snaps, '2026-11-30', '2026-11', 37);
  assert.deepStrictEqual(prunedDays, ['2026-10-10']);
  assert.deepStrictEqual(
    kept.map((s) => s.legendDay),
    ['2026-10-26', '2026-10-20', '2026-11-30']
  );
});

test('History: attack-based aggregation & buildMetaViews compute exact percentages, trends, and timeframe ordering', () => {
  const d1 = makeSampleSnapshot('2026-11-28', '2026-11', {
    laloBattles: 6,
    laloThreeStars: 3,
    hydraBattles: 4,
    hydraThreeStars: 2,
    playerTags: ['#P1', '#P2'],
  });
  const d2 = makeSampleSnapshot('2026-11-29', '2026-11', {
    laloBattles: 8,
    laloThreeStars: 6,
    hydraBattles: 2,
    hydraThreeStars: 1,
    playerTags: ['#P2', '#P3'],
  });

  const octArchive = mergeSnapshotsToSeasonArchive(
    '2026-10',
    [makeSampleSnapshot('2026-10-25', '2026-10', { laloBattles: 5, laloThreeStars: 2, hydraBattles: 5, hydraThreeStars: 3 })],
    '2026-10-26T05:00:00.000Z'
  );

  const views = buildMetaViews({
    dailySnapshots: [d1, d2],
    archivedSeasons: [
      {
        stats: octArchive,
        top200: {
          version: 1,
          seasonId: '2026-10',
          finalizedAt: '2026-10-26T05:00:00.000Z',
          players: [{ rank: 1, name: 'OctChamp', tag: '#O1', trophies: 6200, clanName: 'C', clanBadge: '', armyType: 'LaLo' }],
        },
      },
    ],
    currentSeasonId: '2026-11',
    liveTopPlayers: [{ rank: 1, name: 'NovChamp', tag: '#N1', trophies: 6100, clanName: 'C', clanBadge: '', armyType: 'LaLo' }],
    lastUpdated: '2026-11-30T04:55:00.000Z',
    knownEquipment: { 'Archer Queen': ['Action Figure', 'Giant Arrow', 'Magic Mirror'] },
    superTroopSet: new Set(['Rocket Balloon']),
    siegeMachineSet: new Set(['Sky Wagon', 'Troop Launcher']),
  });

  assert.strictEqual(views.defaultTimeframeId, 'season');
  assert.deepStrictEqual(
    views.timeframes.map((t) => t.id),
    ['1d', '7d', '14d', '30d', 'season', 'season-2026-10']
  );

  // 1d rolling window uses only the latest day (d2) and compares against d1
  const oneDayOption = views.timeframes.find((t) => t.id === '1d');
  assert.strictEqual(oneDayOption?.isAvailable, true);
  assert.strictEqual(oneDayOption?.bottomLine, 'Day');
  assert.strictEqual(oneDayOption?.hasTop200, false);
  const oneDayMeta = views.views['1d'];
  assert.strictEqual(oneDayMeta.attacksAnalyzed, 10);
  const oneDayLalo = oneDayMeta.armies.find((a) => a.name === 'LaLo');
  assert.strictEqual(oneDayLalo?.usage, 80);
  assert.strictEqual(oneDayLalo?.usageDelta, 20);

  const seasonMeta = views.views['season'];
  assert.strictEqual(seasonMeta.attacksAnalyzed, 20);
  assert.strictEqual(seasonMeta.playersAnalyzed, 3);

  const lalo = seasonMeta.armies.find((a) => a.name === 'LaLo');
  const hydra = seasonMeta.armies.find((a) => a.name === 'Hydra');
  assert.ok(lalo && hydra);
  // 14/20 = 70%, 9/14 = 64.3%, trend vs d1 (6/10 = 60%) => +10.0
  assert.strictEqual(lalo.usage, 70);
  assert.strictEqual(lalo.threeStarRate, 64.3);
  assert.strictEqual(lalo.usageDelta, 10);
  assert.strictEqual(hydra.usage, 30);

  // Attack-based super troop usage: Rocket Balloon used in 14/20 attacks = 70%
  const rocketLoon = seasonMeta.superTroops.find((s) => s.name === 'Rocket Balloon');
  assert.ok(rocketLoon);
  assert.strictEqual(rocketLoon.usage, 70);

  // Archived season has its own Top 200 and sampleComp armyLink
  const octMeta = views.views['season-2026-10'];
  assert.strictEqual(octMeta.isArchived, true);
  assert.strictEqual(octMeta.topPlayers[0].name, 'OctChamp');
  assert.strictEqual(views.timeframes.find((t) => t.id === 'season-2026-10')?.hasTop200, true);
  assert.strictEqual(views.timeframes.find((t) => t.id === '7d')?.hasTop200, false);

  // With only 2 daily snapshots, 7d/14d/30d are marked unavailable while season is available
  assert.strictEqual(views.timeframes.find((t) => t.id === '7d')?.isAvailable, false);
  assert.strictEqual(views.timeframes.find((t) => t.id === '7d')?.requiredDays, 7);
  assert.strictEqual(views.timeframes.find((t) => t.id === '14d')?.isAvailable, false);
  assert.strictEqual(views.timeframes.find((t) => t.id === '30d')?.isAvailable, false);
  assert.strictEqual(views.timeframes.find((t) => t.id === 'season')?.isAvailable, true);

  // With 15 consecutive daily snapshots, 7d and 14d become available while 30d stays unavailable
  const fifteenSnaps = [];
  for (let day = 15; day <= 29; day++) {
    fifteenSnaps.push(makeSampleSnapshot(`2026-11-${String(day).padStart(2, '0')}`, '2026-11'));
  }
  const views15 = buildMetaViews({
    dailySnapshots: fifteenSnaps,
    archivedSeasons: [],
    currentSeasonId: '2026-11',
    liveTopPlayers: [],
    lastUpdated: '2026-11-30T04:55:00.000Z',
    knownEquipment: { 'Archer Queen': ['Action Figure', 'Giant Arrow', 'Magic Mirror'] },
    superTroopSet: new Set(['Rocket Balloon']),
    siegeMachineSet: new Set(['Sky Wagon', 'Troop Launcher']),
  });
  assert.strictEqual(views15.timeframes.find((t) => t.id === '7d')?.isAvailable, true);
  assert.strictEqual(views15.timeframes.find((t) => t.id === '14d')?.isAvailable, true);
  assert.strictEqual(views15.timeframes.find((t) => t.id === '30d')?.isAvailable, false);

  // sampleComp fallback when topPlayers is empty
  const noPlayersMeta = aggregateSnapshotsToMetaData([d1], {
    topPlayers: [],
    lastUpdated: '2026-11-28T23:55:00.000Z',
    knownEquipment: { 'Archer Queen': ['Action Figure', 'Giant Arrow', 'Magic Mirror'] },
    superTroopSet: new Set(['Rocket Balloon']),
    siegeMachineSet: new Set(['Sky Wagon', 'Troop Launcher']),
    timeframeId: '7d',
    timeframeLabel: '7 Days',
  });
  assert.strictEqual(noPlayersMeta.armies[0].armyLink, 'https://link.clashofclans.com/en?action=CopyArmy&army=lalo-2026-11-28');
  assert.strictEqual(noPlayersMeta.armies[0].troops[0].name, 'Balloon');
});

test('History: v2 official season parsing and Dec 21 rollover resolution', () => {
  const parsed = parseOfficialSeasonId('v2-2026-11-23T05:00:00Z');
  assert.deepStrictEqual(parsed, { id: 'v2-2026-11-23T05:00:00Z', resetLegendDay: '2026-11-23' });
  assert.strictEqual(formatSeasonLabel('2027-03-15'), "Mar 15 '27");

  const prevIndex = {
    version: 1,
    currentSeasonId: '2026-12',
    currentSeasonStartDay: '2026-12-01',
    lastUpdated: '2026-12-10T04:55:00.000Z',
    dailyDays: ['2026-12-09', '2026-12-10'],
    archivedSeasons: [],
  };

  // Before Dec 21 reset (no lastEndedOfficialSeasonId yet -> should NOT falsely roll over)
  const midSeason = resolveSeasonFromOfficialList(
    ['v2-2026-10-26T05:00:00Z', 'v2-2026-11-23T05:00:00Z'],
    '2026-12-10',
    prevIndex,
    []
  );
  assert.strictEqual(midSeason.currentSeasonId, '2026-12');
  assert.strictEqual(midSeason.rolledOverFromSeasonId, null);
  assert.strictEqual(midSeason.lastEndedOfficialSeasonId, 'v2-2026-11-23T05:00:00Z');

  // After Dec 21 reset -> detects rollover and maps 2026-12 to v2-2026-12-21T05:00:00Z
  const afterReset = resolveSeasonFromOfficialList(
    ['v2-2026-11-23T05:00:00Z', 'v2-2026-12-21T05:00:00Z'],
    '2026-12-21',
    { ...prevIndex, lastEndedOfficialSeasonId: midSeason.lastEndedOfficialSeasonId },
    []
  );
  assert.strictEqual(afterReset.rolledOverFromSeasonId, '2026-12');
  assert.strictEqual(afterReset.currentSeasonId, '2027-01');
  assert.strictEqual(afterReset.seasonStartDay, '2026-12-21');
  assert.strictEqual(afterReset.officialSeasonMap['2026-12'], 'v2-2026-12-21T05:00:00Z');

  // Day before reset (2026-12-20) stays in 2026-12 even if run happens on 2026-12-22
  assert.strictEqual(
    resolveDaySeasonId('2026-12-20', '2026-12-22', null, '2027-01', '2026-12', '2026-12-21'),
    '2026-12'
  );
  assert.strictEqual(
    resolveDaySeasonId('2026-12-21', '2026-12-22', null, '2027-01', '2026-12', '2026-12-21'),
    '2027-01'
  );
});
