import type { BattleEntry } from '../types';
import { basePath } from '../utils/iconUtils';
import {
  deserializeBattleEntry,
  sanitizeBattlelogTag,
  type CompactBattleTuple,
} from '../utils/compactData';

const playerBattlelogCache = new Map<string, Promise<BattleEntry[]>>();
let monolithicBattlelogsPromise: Promise<Record<string, BattleEntry[]>> | null = null;

function fetchMonolithicBattlelogs(): Promise<Record<string, BattleEntry[]>> {
  if (!monolithicBattlelogsPromise) {
    monolithicBattlelogsPromise = fetch(`${basePath}battlelogs.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<Record<string, BattleEntry[]>>;
      })
      .catch((err) => {
        monolithicBattlelogsPromise = null;
        throw err;
      });
  }
  return monolithicBattlelogsPromise;
}

export function fetchBattlelogsForPlayer(tag: string, explicitUrl?: string): Promise<BattleEntry[]> {
  const cacheKey = tag || sanitizeBattlelogTag(tag);
  const existing = playerBattlelogCache.get(cacheKey);
  if (existing) return existing;

  const safeTag = sanitizeBattlelogTag(tag);
  const shardedUrl =
    explicitUrl && !explicitUrl.endsWith('/battlelogs.json')
      ? explicitUrl
      : safeTag
        ? `${basePath}data/battlelogs/${safeTag}.json`
        : '';

  const promise = (async (): Promise<BattleEntry[]> => {
    if (shardedUrl) {
      try {
        const res = await fetch(shardedUrl);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            if (data.length === 0) return [];
            if (Array.isArray(data[0])) {
              return (data as CompactBattleTuple[]).map(deserializeBattleEntry);
            }
            return data as BattleEntry[];
          }
        }
      } catch {
        // Fall through to monolithic fallback
      }
    }
    const allLogs = await fetchMonolithicBattlelogs();
    return allLogs[tag] || [];
  })().catch((err) => {
    playerBattlelogCache.delete(cacheKey);
    throw err;
  });

  playerBattlelogCache.set(cacheKey, promise);
  return promise;
}

function parseCocTimestamp(ts: string): number | null {
  const m = ts.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

function formatRelativeTime(ts: string): string {
  const ms = parseCocTimestamp(ts);
  if (!ms) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return '';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

function createStarSvg(filled: boolean): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `w-3.5 h-3.5 ${filled ? 'text-amber-500' : 'text-[#603813]/20'}`);
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#icon-star');
  svg.appendChild(use);
  return svg;
}

export function renderBattlelogPanel(panel: HTMLElement, battles: BattleEntry[]): void {
  panel.replaceChildren();

  if (battles.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'text-xs font-bold text-[#603813]/70 italic py-2 px-1';
    empty.textContent = 'No ranked battle log entries available.';
    panel.appendChild(empty);
    return;
  }

  const attacks = battles.filter((b) => b.attack);
  const defenses = battles.filter((b) => !b.attack);
  const atkThreeStars = attacks.filter((b) => b.stars === 3).length;
  const atkAvgPct =
    attacks.length > 0
      ? (attacks.reduce((sum, b) => sum + b.destructionPercentage, 0) / attacks.length).toFixed(1)
      : '0.0';
  const defThreeStars = defenses.filter((b) => b.stars === 3).length;
  const defAvgPct =
    defenses.length > 0
      ? (defenses.reduce((sum, b) => sum + b.destructionPercentage, 0) / defenses.length).toFixed(1)
      : '0.0';

  const header = document.createElement('div');
  header.className = 'flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2 px-1';

  const summary = document.createElement('div');
  summary.className = 'flex flex-wrap items-center gap-2 text-[11px] font-black text-[#603813] tabular-nums';

  const atkStat = document.createElement('span');
  atkStat.className = 'px-2 py-0.5 rounded bg-emerald-100/90 text-emerald-900 border border-emerald-300/80';
  atkStat.textContent = `Attacks: ${atkThreeStars}/${attacks.length} 3★ (${atkAvgPct}% avg)`;
  summary.appendChild(atkStat);

  const defStat = document.createElement('span');
  defStat.className = 'px-2 py-0.5 rounded bg-rose-100/80 text-rose-900 border border-rose-300/80';
  defStat.textContent = `Defenses: ${defThreeStars}/${defenses.length} 3★ (${defAvgPct}% avg)`;
  summary.appendChild(defStat);

  const filterGroup = document.createElement('div');
  filterGroup.className = 'flex items-center gap-1';

  const list = document.createElement('div');
  list.className = 'space-y-1.5 max-h-[320px] overflow-y-auto pr-1 custom-scrollbar';

  const renderList = (mode: 'all' | 'atk' | 'def') => {
    const visible = mode === 'all' ? battles : mode === 'atk' ? attacks : defenses;
    if (visible.length === 0) {
      const none = document.createElement('div');
      none.className = 'text-xs font-bold text-[#603813]/65 italic py-2 px-1';
      none.textContent = 'No battles in this category.';
      list.replaceChildren(none);
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const b of visible) {
      const row = document.createElement('div');
      row.className =
        'flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#f4e4c1]/55 border border-[#c4a481]/70 text-xs';

      const left = document.createElement('div');
      left.className = 'flex flex-wrap items-center gap-2 min-w-0';

      const typeBadge = document.createElement('span');
      typeBadge.className = b.attack
        ? 'px-1.5 py-0.5 rounded text-[10px] font-black uppercase bg-emerald-600 text-white shrink-0'
        : 'px-1.5 py-0.5 rounded text-[10px] font-black uppercase bg-rose-700 text-white shrink-0';
      typeBadge.textContent = b.attack ? 'ATK' : 'DEF';
      left.appendChild(typeBadge);

      const starsWrap = document.createElement('span');
      starsWrap.className = 'inline-flex items-center gap-0.5 shrink-0';
      starsWrap.setAttribute('aria-label', `${b.stars} stars`);
      for (let s = 1; s <= 3; s++) {
        starsWrap.appendChild(createStarSvg(s <= b.stars));
      }
      left.appendChild(starsWrap);

      const pctEl = document.createElement('span');
      pctEl.className = `font-black tabular-nums shrink-0 ${
        b.stars === 3 ? 'text-emerald-800' : b.stars === 2 ? 'text-[#603813]' : 'text-rose-800'
      }`;
      pctEl.textContent = `${b.destructionPercentage}%`;
      left.appendChild(pctEl);

      const oppEl = document.createElement('span');
      oppEl.className = 'font-bold text-[#4a2e0f] truncate max-w-[160px] sm:max-w-[220px]';
      oppEl.textContent = b.opponentName;
      oppEl.title = b.opponentName;
      left.appendChild(oppEl);

      if (b.armyType) {
        const armyEl = document.createElement('span');
        armyEl.className =
          'px-1.5 py-0.5 rounded bg-white/80 border border-[#c4a481]/80 text-[10px] font-black uppercase text-[#603813] truncate max-w-[220px]';
        armyEl.textContent = b.armyType;
        armyEl.title = b.armyType;
        left.appendChild(armyEl);
      }

      const right = document.createElement('div');
      right.className = 'flex items-center gap-2 shrink-0 ml-auto';

      const metaParts = [formatDuration(b.battleTime), formatRelativeTime(b.battleTimestamp)].filter(Boolean);
      if (metaParts.length > 0) {
        const metaEl = document.createElement('span');
        metaEl.className = 'text-[10px] font-bold text-[#603813]/75 tabular-nums';
        metaEl.textContent = metaParts.join(' • ');
        right.appendChild(metaEl);
      }

      if (b.armyLink) {
        const copyLink = document.createElement('a');
        copyLink.href = b.armyLink;
        copyLink.target = '_blank';
        copyLink.rel = 'noopener noreferrer';
        copyLink.setAttribute('data-copy-army', b.armyLink);
        copyLink.className =
          'bg-amber-100 hover:bg-amber-200 active:bg-amber-300 text-[#603813] text-[10px] font-black px-2 py-0.5 rounded cursor-pointer border border-[#c4a481] shadow-2xs transition-colors shrink-0';
        copyLink.textContent = 'COPY';
        right.appendChild(copyLink);
      }

      row.appendChild(left);
      row.appendChild(right);
      fragment.appendChild(row);
    }

    list.replaceChildren(fragment);
  };

  const tabs: { mode: 'all' | 'atk' | 'def'; label: string }[] = [
    { mode: 'all', label: `All (${battles.length})` },
    { mode: 'atk', label: `Attacks (${attacks.length})` },
    { mode: 'def', label: `Defenses (${defenses.length})` },
  ];
  let activeMode: 'all' | 'atk' | 'def' = 'all';

  const updateTabStyles = () => {
    for (const btn of Array.from(filterGroup.children) as HTMLButtonElement[]) {
      const isActive = btn.dataset.mode === activeMode;
      btn.className = isActive
        ? 'px-2 py-0.5 rounded text-[10px] font-black uppercase bg-[#603813] text-white cursor-pointer'
        : 'px-2 py-0.5 rounded text-[10px] font-black uppercase bg-white/80 hover:bg-white text-[#603813] border border-[#c4a481] cursor-pointer';
    }
  };

  for (const tab of tabs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.mode = tab.mode;
    btn.textContent = tab.label;
    btn.addEventListener('click', () => {
      activeMode = tab.mode;
      updateTabStyles();
      renderList(activeMode);
    });
    filterGroup.appendChild(btn);
  }

  updateTabStyles();
  renderList('all');

  header.appendChild(summary);
  header.appendChild(filterGroup);
  panel.appendChild(header);
  panel.appendChild(list);
}

export function initBattlelogHandler(): void {
  if ((window as any).__cocBattlelogInit) return;
  (window as any).__cocBattlelogInit = true;

  document.addEventListener('click', async (e) => {
    const toggleBtn = (e.target as HTMLElement | null)?.closest('[data-battlelog-toggle]') as HTMLButtonElement | null;
    if (!toggleBtn) return;

    const row = toggleBtn.closest('.player-row');
    const panel = row?.querySelector('[data-battlelog-panel]') as HTMLElement | null;
    if (!panel) return;

    const isExpanded = toggleBtn.getAttribute('aria-expanded') === 'true';
    const nextExpanded = !isExpanded;
    toggleBtn.setAttribute('aria-expanded', String(nextExpanded));
    panel.classList.toggle('hidden', !nextExpanded);

    const chevron = toggleBtn.querySelector('[data-chevron]') as HTMLElement | null;
    if (chevron) {
      chevron.style.transform = nextExpanded ? 'rotate(180deg)' : '';
    }

    if (nextExpanded && !panel.dataset.loaded) {
      panel.dataset.loaded = '1';
      const loading = document.createElement('div');
      loading.className = 'text-xs font-bold text-[#603813]/75 py-2 px-1';
      loading.textContent = 'Loading battle log...';
      panel.replaceChildren(loading);

      const tag = toggleBtn.getAttribute('data-battlelog-toggle') || '';
      const explicitUrl = toggleBtn.getAttribute('data-battlelogs-url') || undefined;
      try {
        const battles = await fetchBattlelogsForPlayer(tag, explicitUrl);
        renderBattlelogPanel(panel, battles);
      } catch {
        panel.dataset.loaded = '';
        const errEl = document.createElement('div');
        errEl.className = 'text-xs font-bold text-rose-800 py-2 px-1';
        errEl.textContent = 'Could not load battle log.';
        panel.replaceChildren(errEl);
      }
    }
  });
}
