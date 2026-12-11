import type { APIRoute } from 'astro';
import type { PlayerData } from '../../../types';
import { getMetaViews } from '../../../utils/dataUtils';
import { serializePlayer } from '../../../utils/compactData';

export function getStaticPaths() {
  const views = getMetaViews();
  if (!views) return [];

  const paths: { params: { scope: string }; props: { players: PlayerData[] } }[] = [];
  const defaultMeta = views.views[views.defaultTimeframeId];
  paths.push({
    params: { scope: 'live' },
    props: { players: defaultMeta?.topPlayers || [] },
  });

  for (const tf of views.timeframes) {
    if (tf.kind === 'past-season' && tf.slug) {
      const tfPlayers = views.views[tf.id]?.topPlayers || [];
      if (tfPlayers.length > 0) {
        paths.push({
          params: { scope: tf.slug },
          props: { players: tfPlayers },
        });
      }
    }
  }

  return paths;
}

export const GET: APIRoute = ({ props }) => {
  const players = ((props as { players?: PlayerData[] })?.players || []).map(serializePlayer);
  return new Response(JSON.stringify(players), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
