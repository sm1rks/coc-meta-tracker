import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, '..', 'dist');

const readDistHtml = (...segments) => {
  const filePath = path.join(distDir, ...segments);
  assert.ok(fs.existsSync(filePath), `${path.join(...segments)} must exist in dist/`);
  return fs.readFileSync(filePath, 'utf-8');
};

const getActiveViews = () => {
  const viewsPath = path.join(__dirname, '..', 'data', 'meta-views.json');
  if (fs.existsSync(viewsPath)) {
    return JSON.parse(fs.readFileSync(viewsPath, 'utf-8'));
  }
  return null;
};

function warnBudget(condition, message) {
  if (!condition) {
    console.warn(`::warning::${message}`);
  }
}

test('E2E: Build artifacts & timeframe routing', () => {
  assert.ok(fs.existsSync(distDir), 'dist/ directory exists. Did you run build?');
  const indexHtml = readDistHtml('index.html');
  const playersHtml = readDistHtml('players', 'index.html');
  readDistHtml('armies', 'index.html');
  readDistHtml('404.html');

  assert.ok(indexHtml.includes('href="/"'), 'Stats nav link includes root trailing slash');
  assert.ok(indexHtml.includes('href="/armies/"'), 'Armies nav link includes trailing slash');
  assert.ok(indexHtml.includes('href="/players/"'), 'Top 200 nav link includes trailing slash');
  assert.ok(indexHtml.includes('aria-current="page"'), 'Active navigation link sets aria-current="page"');

  assert.ok(indexHtml.includes('id="timeframe-trigger"'), 'Timeframe trigger button must be rendered');
  assert.ok(indexHtml.includes('id="timeframe-popover"'), 'Timeframe popover panel must be rendered');
  assert.ok(indexHtml.includes('popover="auto"'), 'Timeframe panel must use native popover="auto"');
  assert.ok(indexHtml.includes('popover="manual"'), 'Global tooltip must use popover="manual"');

  const views = getActiveViews();
  const timeframes = views?.timeframes || [
    { id: '1d', slug: '1d', isAvailable: true },
    { id: '7d', slug: '7d', isAvailable: false },
    { id: '14d', slug: '14d', isAvailable: false },
    { id: '30d', slug: '30d', isAvailable: false },
  ];

  for (const tf of timeframes) {
    if (!tf.slug) continue;
    const statsOut = path.join(distDir, tf.slug, 'index.html');
    const armiesOut = path.join(distDir, tf.slug, 'armies', 'index.html');
    if (tf.isAvailable === false) {
      assert.ok(!fs.existsSync(statsOut), `${tf.slug}/index.html must NOT exist while unavailable`);
      assert.ok(!fs.existsSync(armiesOut), `${tf.slug}/armies/index.html must NOT exist while unavailable`);
    } else {
      assert.ok(fs.existsSync(statsOut), `${tf.slug}/index.html exists`);
      assert.ok(fs.existsSync(armiesOut), `${tf.slug}/armies/index.html exists`);
    }
  }

  const rolling1d = views?.timeframes?.find((t) => t.id === '1d');
  if (rolling1d && rolling1d.isAvailable !== false) {
    const oneDayStats = readDistHtml('1d', 'index.html');
    assert.ok(oneDayStats.includes('href="/1d/armies/"'), '1d Stats links Armies tab to /1d/armies/');
    assert.ok(oneDayStats.includes('href="/players/"'), '1d Stats keeps Top 200 tab pointing to live /players/');
  }

  const rolling7d = views?.timeframes?.find((t) => t.id === '7d');
  if (rolling7d && rolling7d.isAvailable !== false) {
    const sevenDayStats = readDistHtml('7d', 'index.html');
    assert.ok(sevenDayStats.includes('href="/7d/armies/"'), '7d Stats links Armies tab to /7d/armies/');
    assert.ok(sevenDayStats.includes('href="/players/"'), '7d Stats keeps Top 200 tab pointing to live /players/');
  }

  assert.ok(playersHtml.includes('LIVE'), 'Live Top 200 header renders LIVE badge');
});

test('E2E: Homepage rendering & image assets', () => {
  const html = readDistHtml('index.html');
  assert.ok(html.includes('META TRACKER'), 'Header is present');

  const metaPath = path.join(__dirname, '..', 'data', 'meta.json');
  if (fs.existsSync(metaPath)) {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
    if ((meta.superTroops || []).length > 0) assert.ok(html.includes('Super Troops'), 'Super Troops section is present');
    if ((meta.siegeMachines || []).length > 0) assert.ok(html.includes('Siege Machines'), 'Siege Machines section is present');
    if ((meta.squads || []).length > 0) assert.ok(html.includes('Squads'), 'Squads section is present');
    if ((meta.spells || []).length > 0) assert.ok(html.includes('Spells'), 'Spells section is present');
    if ((meta.ccTroopCombos || []).length > 0) assert.ok(html.includes('Clan Castle'), 'Clan Castle section is present');
  }

  assert.ok(fs.existsSync(path.join(distDir, 'meta-summary.json')), 'dist/meta-summary.json must exist');
  assert.ok(fs.existsSync(path.join(distDir, 'icons', 'placeholder.webp')), 'dist/icons/placeholder.webp must exist');
  assert.ok(html.includes('placeholder.webp'), 'HTML pages must include fallback to placeholder.webp');
  assert.ok(!/<img[^>]+src="[^"]*\.png"/i.test(html), 'No PNG images should be rendered on the homepage');
  assert.ok(html.includes('.webp'), 'WebP images should be rendered');
});

test('E2E: Leaderboard & Armies contracts', () => {
  const playersHtml = readDistHtml('players', 'index.html');
  assert.ok(playersHtml.includes('id="player-search"'), 'Search input is rendered');
  assert.ok(playersHtml.includes('id="pagination-controls"'), 'Pagination controls are rendered');
  assert.ok(playersHtml.includes('id="results-summary"'), 'Live results summary counter is rendered');
  assert.ok(playersHtml.includes('id="player-sort"'), 'Player sort dropdown is rendered');
  assert.ok(playersHtml.includes('data-core-army='), 'Player rows have data-core-army');
  assert.ok(playersHtml.includes('data-search='), 'Player rows have data-search');
  assert.ok(playersHtml.includes('data-copy-army='), 'Army links use data-copy-army');
  assert.ok(playersHtml.includes('data-battlelog-toggle='), 'Player rows include Battle Log toggle');
  assert.ok(playersHtml.includes('data-battlelog-panel='), 'Player rows include Battle Log panel');
  assert.ok(fs.existsSync(path.join(distDir, 'battlelogs.json')), 'dist/battlelogs.json must exist');
  assert.ok(!playersHtml.includes('onerror="this.onerror'), 'No inline onerror handlers on /players/');

  const playersSsrRows = (playersHtml.match(/class="player-row\b/g) || []).length;
  assert.ok(playersSsrRows <= 20, `dist/players/index.html must SSR at most 20 player rows (got ${playersSsrRows})`);

  const armiesHtml = readDistHtml('armies', 'index.html');
  assert.ok(armiesHtml.includes('3-Star Attacks'), 'Army 3-star rate tooltips are rendered');
  assert.ok(!armiesHtml.includes('onerror="this.onerror'), 'No inline onerror handlers on /armies/');

  const armiesSsrRows = (armiesHtml.match(/class="player-row\b/g) || []).length;
  assert.strictEqual(armiesSsrRows, 0, 'dist/armies/index.html must not SSR player rows');
});

test('E2E: Sharded JSON endpoints & payload warnings', () => {
  const livePlayersPath = path.join(distDir, 'data', 'players', 'live.json');
  assert.ok(fs.existsSync(livePlayersPath), 'dist/data/players/live.json must exist');
  const livePlayers = JSON.parse(fs.readFileSync(livePlayersPath, 'utf-8'));
  assert.ok(Array.isArray(livePlayers) && livePlayers.length > 0, 'dist/data/players/live.json must be non-empty');

  const battlelogsDir = path.join(distDir, 'data', 'battlelogs');
  assert.ok(fs.existsSync(battlelogsDir), 'dist/data/battlelogs/ directory must exist');
  const battlelogFiles = fs.readdirSync(battlelogsDir).filter((f) => f.endsWith('.json'));
  assert.ok(battlelogFiles.length > 0, 'dist/data/battlelogs/ must contain per-player JSON files');
  const sampleBattlelog = JSON.parse(fs.readFileSync(path.join(battlelogsDir, battlelogFiles[0]), 'utf-8'));
  assert.ok(Array.isArray(sampleBattlelog), 'Sharded battlelog file must parse as a JSON array');

  const sitemapXml = fs.readFileSync(path.join(distDir, 'sitemap-0.xml'), 'utf-8');
  assert.ok(!sitemapXml.includes('/data/'), 'dist/sitemap-0.xml must exclude /data/ JSON endpoints');

  // Non-fatal payload size warnings so size drift shows in CI without blocking deploys
  for (const file of battlelogFiles) {
    const size = fs.statSync(path.join(battlelogsDir, file)).size;
    warnBudget(size < 25 * 1024, `Sharded battlelog ${file} exceeded 25 KB (${(size / 1024).toFixed(1)} KB)`);
  }

  const metaPath = path.join(__dirname, '..', 'data', 'meta.json');
  const armyCount = fs.existsSync(metaPath)
    ? (JSON.parse(fs.readFileSync(metaPath, 'utf-8')).armies || []).length
    : 30;
  const maxArmiesBytes = Math.max(300, 60 + armyCount * 8) * 1024;
  const armiesSize = fs.statSync(path.join(distDir, 'armies', 'index.html')).size;
  warnBudget(
    armiesSize < maxArmiesBytes,
    `dist/armies/index.html exceeded soft budget (${(armiesSize / 1024).toFixed(1)} KB vs ${(maxArmiesBytes / 1024).toFixed(0)} KB target for ${armyCount} armies)`
  );

  const playersSize = fs.statSync(path.join(distDir, 'players', 'index.html')).size;
  warnBudget(playersSize < 500 * 1024, `dist/players/index.html exceeded soft budget (${(playersSize / 1024).toFixed(1)} KB vs 500 KB target)`);
});

test('E2E: SEO & Accessibility', () => {
  const indexHtml = readDistHtml('index.html');
  assert.ok(indexHtml.includes('rel="canonical"'), 'Canonical URL link must be present');
  assert.ok(indexHtml.includes('property="og:title"'), 'og:title must be present');
  assert.ok(indexHtml.includes('property="og:description"'), 'og:description must be present');
  assert.ok(indexHtml.includes('name="twitter:card"'), 'Twitter card must be present');
  assert.ok(indexHtml.includes('name="theme-color"'), 'Theme color meta tag must be present');
  assert.ok(indexHtml.includes('name="google-site-verification"'), 'Google Search Console verification tag must be present');
  assert.ok(indexHtml.includes('application/ld+json'), 'JSON-LD WebSite structured data must be present');
  assert.ok(!indexHtml.includes('http-equiv="Cache-Control"'), 'Invalid Cache-Control meta tag should be removed');
  assert.ok(fs.existsSync(path.join(distDir, 'robots.txt')), 'robots.txt must exist in dist');
  assert.ok(fs.existsSync(path.join(distDir, 'sitemap-index.xml')), 'sitemap-index.xml must exist in dist');
  assert.ok(fs.existsSync(path.join(distDir, 'CNAME')), 'CNAME must exist in dist');
  assert.strictEqual(fs.readFileSync(path.join(distDir, 'CNAME'), 'utf-8').trim(), 'clash.joraco.net');

  const robotsTxt = fs.readFileSync(path.join(distDir, 'robots.txt'), 'utf-8');
  assert.ok(robotsTxt.includes('https://clash.joraco.net/sitemap-index.xml'), 'robots.txt must reference custom domain sitemap');

  for (const icon of ['favicon-48x48.png', 'favicon-96x96.png', 'favicon-192x192.png', 'apple-touch-icon.png', 'favicon.ico']) {
    assert.ok(fs.existsSync(path.join(distDir, icon)), `${icon} must exist in dist`);
  }
  const icoHeader = fs.readFileSync(path.join(distDir, 'favicon.ico'));
  assert.strictEqual(icoHeader.readUInt16LE(0), 0, 'favicon.ico reserved header must be 0');
  assert.strictEqual(icoHeader.readUInt16LE(2), 1, 'favicon.ico type must be ICO (1)');

  const playerHtml = readDistHtml('players', 'index.html');
  assert.ok(playerHtml.includes('aria-label="Primary"'), 'Primary navigation landmark has aria-label');
  assert.ok(playerHtml.includes('href="#main-content"'), 'Skip to main content link is present');
  assert.ok(playerHtml.includes('role="tooltip"'), 'Global tooltip has role="tooltip"');
  assert.ok(playerHtml.includes('type="search"'), 'Search input has native search type');
});
