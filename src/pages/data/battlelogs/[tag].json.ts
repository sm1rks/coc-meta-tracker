import fs from 'fs';
import path from 'path';
import type { APIRoute } from 'astro';
import type { BattleEntry } from '../../../types';
import { sanitizeBattlelogTag, serializeBattleEntry } from '../../../utils/compactData';

export function getStaticPaths() {
  const battlelogsPath = path.join(process.cwd(), 'public', 'battlelogs.json');
  if (!fs.existsSync(battlelogsPath)) return [];

  try {
    const raw = JSON.parse(fs.readFileSync(battlelogsPath, 'utf-8')) as Record<string, BattleEntry[]>;
    const paths: { params: { tag: string }; props: { entries: BattleEntry[] } }[] = [];
    for (const [rawTag, entries] of Object.entries(raw)) {
      const safeTag = sanitizeBattlelogTag(rawTag);
      if (!safeTag) continue;
      paths.push({
        params: { tag: safeTag },
        props: { entries: Array.isArray(entries) ? entries : [] },
      });
    }
    return paths;
  } catch (err) {
    console.error('Error reading public/battlelogs.json for static sharding:', err);
    return [];
  }
}

export const GET: APIRoute = ({ props }) => {
  const entries = ((props as { entries?: BattleEntry[] })?.entries || []).map(serializeBattleEntry);
  return new Response(JSON.stringify(entries), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
