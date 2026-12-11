import type { PlayerData } from '../types';
import {
  basePath,
  getEqIcon,
  getHeroIcon,
  getPetIcon,
  getSiegeMachineIcon,
  getSpellIcon,
  getTroopIcon,
} from '../utils/iconUtils';
import { formatSquadTooltip } from '../utils/squadUtils';
import {
  getCcBoxClasses,
  getHeroImageClass,
  getRankBadgeClasses,
  getRankTextClass,
  sortHeroesByOrder,
} from '../utils/armyDisplay';
import {
  buildPlayerSearchIndex,
  deserializePlayer,
  getCoreArmyName,
  sanitizeBattlelogTag,
  type ArmyCompInput,
  type CompactPlayer,
} from '../utils/compactData';
import { initBattlelogHandler } from './battlelogClient';

initBattlelogHandler();

const playersCache = new Map<string, Promise<PlayerData[]>>();

export function loadPlayersData(url: string): Promise<PlayerData[]> {
  const existing = playersCache.get(url);
  if (existing) return existing;

  const promise = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<CompactPlayer[]>;
    })
    .then((rows) => rows.map(deserializePlayer))
    .catch((err) => {
      playersCache.delete(url);
      throw err;
    });

  playersCache.set(url, promise);
  return promise;
}

export function prefetchPlayersData(url: string): void {
  if (!url || playersCache.has(url)) return;
  loadPlayersData(url).catch(() => {});
}

function createIconImg(
  src: string,
  alt: string,
  width: number,
  height: number,
  className: string,
  eager = false
): HTMLImageElement {
  const img = document.createElement('img');
  img.src = src;
  img.alt = alt;
  img.width = width;
  img.height = height;
  img.loading = eager ? 'eager' : 'lazy';
  img.decoding = 'async';
  img.className = className;
  return img;
}

function createDashedPlaceholder(boxClass: string): HTMLDivElement {
  const div = document.createElement('div');
  div.className = boxClass;
  div.setAttribute('aria-hidden', 'true');
  div.textContent = '-';
  return div;
}

export function renderArmyComposition(comp: ArmyCompInput, eager = false): HTMLElement {
  const heroes = comp.heroes || [];
  const troops = comp.troops || [];
  const spells = comp.spells || [];
  const siegeMachine = comp.siegeMachine ?? null;
  const ccTroops = comp.ccTroops || [];
  const ccSpells = comp.ccSpells || [];

  const sortedHeroes = sortHeroesByOrder(heroes);

  const ccUnitsCount = ccTroops.length + ccSpells.length;
  const hasSpellsOrSiege = spells.length > 0 || Boolean(siegeMachine);
  const hasCc = ccTroops.length > 0 || ccSpells.length > 0;

  const root = document.createElement('div');
  root.className =
    '@container flex-1 min-w-0 w-full md:w-auto rounded-lg p-2 md:px-3 md:py-2 border bg-[#f4e4c1]/55 border-[#c4a481]/60 relative group/army';

  const rowWrap = document.createElement('div');
  rowWrap.className = 'flex flex-col @[600px]:flex-row gap-2 @[600px]:gap-3 items-center';

  if (sortedHeroes.length > 0) {
    const heroesCol = document.createElement('div');
    heroesCol.className =
      'w-full @[600px]:w-auto flex justify-center gap-1.5 @[600px]:gap-1 shrink-0 self-center pb-2 border-b border-[#c4a481]/40 @[600px]:pb-0 @[600px]:border-b-0';

    for (const h of sortedHeroes) {
      const equips = h.equipment ? h.equipment.split(' + ') : [];
      const card = document.createElement('div');
      card.className =
        'flex flex-col items-center justify-start rounded-lg border border-[#c4a481]/80 bg-white/75 p-1 flex-1 max-w-[66px] @[600px]:flex-none @[600px]:w-[52px] shrink-0 gap-1 h-fit shadow-sm';

      const heroBox = document.createElement('div');
      heroBox.className =
        'cursor-help w-7.5 h-7.5 rounded bg-gradient-to-b from-[#f4e4c1]/60 to-[#e3cba0]/80 overflow-hidden shrink-0 border border-[#c4a481]';
      heroBox.setAttribute('data-tooltip', h.name);
      heroBox.appendChild(
        createIconImg(getHeroIcon(h.name), h.name, 30, 30, `w-full h-full object-cover ${getHeroImageClass(h.name)}`, eager)
      );
      card.appendChild(heroBox);

      if (h.pet) {
        const petBox = document.createElement('div');
        petBox.className =
          'cursor-help w-7 h-7 rounded bg-white/80 overflow-hidden shrink-0 border border-[#c4a481]/80';
        petBox.setAttribute('data-tooltip', h.pet);
        petBox.appendChild(createIconImg(getPetIcon(h.pet), h.pet, 28, 28, 'unit-img', eager));
        card.appendChild(petBox);
      } else {
        card.appendChild(
          createDashedPlaceholder(
            'w-7 h-7 rounded border border-dashed border-[#c4a481]/60 shrink-0 bg-[#603813]/5 flex items-center justify-center text-[10px] text-[#603813]/30 select-none'
          )
        );
      }

      const eqRow = document.createElement('div');
      eqRow.className = 'flex gap-0.5 justify-center w-full';
      for (let index = 0; index < 2; index++) {
        const eq = equips[index];
        if (eq) {
          const eqBox = document.createElement('div');
          eqBox.className =
            'cursor-help w-5 h-5 rounded bg-amber-50/90 overflow-hidden shrink-0 border border-[#c4a481]/80';
          eqBox.setAttribute('data-tooltip', eq);
          eqBox.appendChild(createIconImg(getEqIcon(eq), eq, 20, 20, 'unit-img', eager));
          eqRow.appendChild(eqBox);
        } else {
          eqRow.appendChild(
            createDashedPlaceholder(
              'w-5 h-5 rounded border border-dashed border-[#c4a481]/60 shrink-0 bg-[#603813]/5 flex items-center justify-center text-[8px] text-[#603813]/30 select-none'
            )
          );
        }
      }
      card.appendChild(eqRow);
      heroesCol.appendChild(card);
    }

    rowWrap.appendChild(heroesCol);
  }

  const unitsArea = document.createElement('div');
  unitsArea.className =
    'flex-1 min-w-0 w-full flex flex-wrap items-center justify-center @[600px]:justify-start content-center gap-x-1.5 gap-y-1.5 self-center';

  for (const t of troops) {
    const item = document.createElement('div');
    item.className = 'flex flex-col items-center shrink-0';

    const tile = document.createElement('div');
    tile.className = 'unit-tile';
    tile.setAttribute('data-tooltip', formatSquadTooltip(t.name));
    tile.appendChild(createIconImg(getTroopIcon(t.name), t.name, 30, 30, 'unit-img', eager));
    item.appendChild(tile);

    const cnt = document.createElement('span');
    cnt.className = 'unit-count';
    cnt.textContent = `x${t.count}`;
    item.appendChild(cnt);

    unitsArea.appendChild(item);
  }

  if (troops.length > 0 && hasSpellsOrSiege) {
    const br = document.createElement('div');
    br.className = `basis-full ${troops.length <= 10 ? 'h-0' : 'h-0 @[600px]:hidden'}`;
    unitsArea.appendChild(br);
  }

  if (hasSpellsOrSiege) {
    const spellsGroup = document.createElement('div');
    spellsGroup.className =
      'flex flex-wrap items-center justify-center @[600px]:justify-start gap-1.5 w-full @[600px]:w-auto pt-2 border-t border-[#c4a481]/35 @[600px]:pt-0 @[600px]:border-t-0';

    for (const s of spells) {
      const item = document.createElement('div');
      item.className = 'flex flex-col items-center shrink-0';

      const tile = document.createElement('div');
      tile.className = 'unit-tile';
      tile.setAttribute('data-tooltip', s.name);
      tile.appendChild(createIconImg(getSpellIcon(s.name), s.name, 30, 30, 'unit-img', eager));
      item.appendChild(tile);

      const cnt = document.createElement('span');
      cnt.className = 'unit-count';
      cnt.textContent = `x${s.count}`;
      item.appendChild(cnt);

      spellsGroup.appendChild(item);
    }

    if (siegeMachine) {
      const item = document.createElement('div');
      item.className = 'flex flex-col items-center shrink-0';

      const tile = document.createElement('div');
      tile.className =
        'cursor-help w-7.5 h-7.5 rounded border shadow-sm overflow-hidden bg-orange-50 border-orange-300/80';
      tile.setAttribute('data-tooltip', siegeMachine);
      tile.appendChild(
        createIconImg(getSiegeMachineIcon(siegeMachine), siegeMachine, 30, 30, 'unit-img', eager)
      );
      item.appendChild(tile);

      const cnt = document.createElement('span');
      cnt.className = 'unit-count';
      cnt.textContent = 'x1';
      item.appendChild(cnt);

      spellsGroup.appendChild(item);
    }

    unitsArea.appendChild(spellsGroup);
  }

  rowWrap.appendChild(unitsArea);

  if (hasCc) {
    const ccBox = document.createElement('div');
    ccBox.className = getCcBoxClasses(ccUnitsCount);
    ccBox.title = 'Clan Castle Reinforcements';

    const ccHeading = document.createElement('div');
    ccHeading.className =
      '@[600px]:hidden w-full text-center text-[9px] font-black uppercase tracking-widest text-[#603813]/70 leading-none pb-0.5';
    ccHeading.textContent = 'Clan Castle';
    ccBox.appendChild(ccHeading);

    for (const t of ccTroops) {
      const item = document.createElement('div');
      item.className = 'flex flex-col items-center shrink-0';

      const tile = document.createElement('div');
      tile.className = 'cc-unit-tile';
      tile.setAttribute('data-tooltip', `${t.name} (CC)`);
      tile.appendChild(createIconImg(getTroopIcon(t.name), t.name, 28, 28, 'unit-img', eager));
      item.appendChild(tile);

      const cnt = document.createElement('span');
      cnt.className = 'cc-unit-count';
      cnt.textContent = `x${t.count}`;
      item.appendChild(cnt);

      ccBox.appendChild(item);
    }

    for (const s of ccSpells) {
      const item = document.createElement('div');
      item.className = 'flex flex-col items-center shrink-0';

      const tile = document.createElement('div');
      tile.className = 'cc-unit-tile';
      tile.setAttribute('data-tooltip', `${s.name} (CC)`);
      tile.appendChild(createIconImg(getSpellIcon(s.name), s.name, 28, 28, 'unit-img', eager));
      item.appendChild(tile);

      const cnt = document.createElement('span');
      cnt.className = 'cc-unit-count';
      cnt.textContent = `x${s.count}`;
      item.appendChild(cnt);

      ccBox.appendChild(item);
    }

    rowWrap.appendChild(ccBox);
  }

  root.appendChild(rowWrap);
  return root;
}

export function renderPlayerRow(
  player: PlayerData,
  opts: { hideArmyTitle?: boolean; hideBattlelog?: boolean; eager?: boolean } = {}
): HTMLElement {
  const { hideArmyTitle = false, hideBattlelog = false, eager = false } = opts;
  const coreArmyName = player.armyType ? getCoreArmyName(player.armyType) : '';
  const atkHitRate =
    player.attackCount && player.attackCount > 0 ? ((player.threeStarCount || 0) / player.attackCount) * 100 : -1;
  const totalRankedBattles = (player.attackCount || 0) + (player.defenseCount || 0);
  const showBattlelog = !hideBattlelog && totalRankedBattles > 0;
  const safeTag = sanitizeBattlelogTag(player.tag);
  const battlelogsUrl = safeTag
    ? `${basePath}data/battlelogs/${safeTag}.json`
    : `${basePath}battlelogs.json`;

  const row = document.createElement('div');
  row.className =
    'player-row flex flex-col bg-[#fbf6ea] hover:bg-white p-2 sm:p-3 rounded-xl border border-[#c4a481]/70 hover:border-[#603813]/40 shadow-sm hover:shadow-md transition-colors';
  row.setAttribute('data-core-army', coreArmyName.toLowerCase());
  row.setAttribute('data-search', buildPlayerSearchIndex(player, coreArmyName));
  row.setAttribute('data-rank', String(player.rank));
  row.setAttribute('data-atk-rate', atkHitRate.toFixed(2));
  row.setAttribute('data-prev-rank', String(player.prevSeasonRank ?? 999999));

  const mainFlex = document.createElement('div');
  mainFlex.className = 'flex flex-col md:flex-row items-center justify-between group/player gap-2 md:gap-4 w-full';

  const infoCol = document.createElement('div');
  infoCol.className = 'flex flex-col justify-center w-full md:w-[195px] shrink-0 min-w-0';

  const topBar = document.createElement('div');
  topBar.className = 'flex items-center justify-between md:justify-start flex-wrap gap-1.5 mb-1';

  const rankTrophyGroup = document.createElement('div');
  rankTrophyGroup.className = 'flex items-center gap-1.5';

  const rankTextClass = getRankTextClass(player.rank);
  const rankBadge = document.createElement('div');
  rankBadge.className = `w-7 h-7 shrink-0 flex items-center justify-center rounded-lg font-black tabular-nums ${rankTextClass} border ${getRankBadgeClasses(player.rank)}`;
  rankBadge.textContent = String(player.rank);
  rankTrophyGroup.appendChild(rankBadge);

  const trophyPill = document.createElement('div');
  trophyPill.className =
    'inline-flex items-center gap-1 text-xs font-black text-[#603813] bg-[#f4e4c1] px-2 py-0.5 rounded border border-[#c4a481]/70 w-fit tabular-nums';
  const trophyVal = document.createElement('span');
  trophyVal.textContent = String(player.trophies);
  const trophyEmoji = document.createElement('span');
  trophyEmoji.className = 'text-[10px]';
  trophyEmoji.setAttribute('aria-hidden', 'true');
  trophyEmoji.textContent = '🏆';
  trophyPill.appendChild(trophyVal);
  trophyPill.appendChild(trophyEmoji);
  rankTrophyGroup.appendChild(trophyPill);

  topBar.appendChild(rankTrophyGroup);

  if (player.armyLink) {
    const copyLink = document.createElement('a');
    copyLink.href = player.armyLink;
    copyLink.target = '_blank';
    copyLink.rel = 'noopener noreferrer';
    copyLink.setAttribute('data-copy-army', player.armyLink);
    copyLink.className =
      'bg-amber-100 hover:bg-amber-200 active:bg-amber-300 text-[#603813] text-[10px] font-black px-2.5 py-1 md:px-2 md:py-0.5 rounded cursor-pointer border border-[#c4a481] shadow-2xs transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#603813]';
    copyLink.title = 'Open & Copy Army Link';
    copyLink.textContent = 'COPY';
    topBar.appendChild(copyLink);
  }

  infoCol.appendChild(topBar);

  const nameEl = document.createElement('div');
  nameEl.className = 'font-black text-sm sm:text-base text-[#4a2e0f] truncate leading-snug';
  nameEl.title = player.name;
  nameEl.textContent = player.name;
  infoCol.appendChild(nameEl);

  if (player.clanName) {
    const clanEl = document.createElement('div');
    clanEl.className = 'flex items-center gap-1 text-xs font-bold text-[#603813]/80 truncate mt-0.5';
    clanEl.title = player.clanName;

    if (player.clanBadge) {
      const badgeImg = createIconImg(
        player.clanBadge,
        '',
        16,
        16,
        'w-4 h-4 object-contain shrink-0',
        eager
      );
      badgeImg.setAttribute('data-hide-on-error', 'true');
      clanEl.appendChild(badgeImg);
    }

    const clanNameSpan = document.createElement('span');
    clanNameSpan.className = 'truncate';
    clanNameSpan.textContent = player.clanName;
    clanEl.appendChild(clanNameSpan);
    infoCol.appendChild(clanEl);
  }

  if (player.prevSeasonRank || player.attackWins !== undefined) {
    const metaEl = document.createElement('div');
    metaEl.className = 'flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-[#603813]/75 mt-0.5 tabular-nums';

    if (player.prevSeasonRank) {
      const prevEl = document.createElement('span');
      prevEl.className = 'cursor-help';
      prevEl.setAttribute(
        'data-tooltip',
        player.prevSeasonTrophies
          ? `Previous Season: #${player.prevSeasonRank} (${player.prevSeasonTrophies} 🏆)`
          : `Previous Season Rank: #${player.prevSeasonRank}`
      );
      prevEl.textContent = `Prev #${player.prevSeasonRank}`;
      metaEl.appendChild(prevEl);
    }

    if (player.prevSeasonRank && player.attackWins !== undefined) {
      const dot = document.createElement('span');
      dot.setAttribute('aria-hidden', 'true');
      dot.textContent = '•';
      metaEl.appendChild(dot);
    }

    if (player.attackWins !== undefined) {
      const wdEl = document.createElement('span');
      wdEl.textContent = `${player.attackWins}W / ${player.defenseWins ?? 0}D`;
      metaEl.appendChild(wdEl);
    }

    infoCol.appendChild(metaEl);
  }

  if (!hideArmyTitle && player.armyType) {
    const armyBadge = document.createElement('div');
    armyBadge.className =
      'mt-1.5 inline-flex items-center px-2 py-0.5 rounded-md bg-[#603813]/10 border border-[#c4a481]/80 text-[#4a2e0f] text-[10px] font-black uppercase tracking-tight leading-snug w-fit max-w-full';
    const armyText = document.createElement('span');
    armyText.className = 'wrap-break-word';
    armyText.textContent = player.armyType;
    armyBadge.appendChild(armyText);
    infoCol.appendChild(armyBadge);
  }

  if (showBattlelog) {
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('data-battlelog-toggle', player.tag);
    toggleBtn.setAttribute('data-battlelogs-url', battlelogsUrl);
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.className =
      'mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/80 hover:bg-amber-100 border border-[#c4a481] text-[#603813] text-[10px] font-black uppercase tracking-tight cursor-pointer transition-colors w-fit shadow-2xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#603813]';

    const labelSpan = document.createElement('span');
    labelSpan.textContent = 'Battle Log';
    toggleBtn.appendChild(labelSpan);

    if ((player.attackCount || 0) > 0) {
      const rateSpan = document.createElement('span');
      rateSpan.className = 'text-amber-800 tabular-nums';
      rateSpan.textContent = `${player.threeStarCount ?? 0}/${player.attackCount} ★`;
      toggleBtn.appendChild(rateSpan);
    }

    const chevronSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chevronSvg.setAttribute('data-chevron', '');
    chevronSvg.setAttribute('viewBox', '0 0 20 20');
    chevronSvg.setAttribute('fill', 'currentColor');
    chevronSvg.setAttribute('aria-hidden', 'true');
    chevronSvg.setAttribute('class', 'h-3.5 w-3.5 text-[#603813]/70 transition-transform duration-200 motion-reduce:transition-none');
    const useEl = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    useEl.setAttribute('href', '#icon-chevron');
    chevronSvg.appendChild(useEl);
    toggleBtn.appendChild(chevronSvg);

    infoCol.appendChild(toggleBtn);
  }

  mainFlex.appendChild(infoCol);

  const normalizedHeroes = (player.heroes || []).map((h) => ({
    name: h.hero,
    equipment: h.combo,
    pet: h.pet,
  }));

  mainFlex.appendChild(
    renderArmyComposition(
      {
        heroes: normalizedHeroes,
        troops: player.troops,
        spells: player.spells,
        siegeMachine: player.siegeMachine,
        ccTroops: player.ccTroops,
        ccSpells: player.ccSpells,
      },
      eager
    )
  );

  row.appendChild(mainFlex);

  if (showBattlelog) {
    const panel = document.createElement('div');
    panel.setAttribute('data-battlelog-panel', player.tag);
    panel.className = 'hidden mt-2.5 pt-2.5 border-t border-[#c4a481]/60 w-full';
    row.appendChild(panel);
  }

  return row;
}
