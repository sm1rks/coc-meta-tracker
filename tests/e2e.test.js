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

test('E2E: Build artifacts exist', () => {
  assert.ok(fs.existsSync(distDir), 'dist/ directory exists. Did you run build?');
  assert.ok(fs.existsSync(path.join(distDir, 'index.html')), 'index.html exists');
  assert.ok(fs.existsSync(path.join(distDir, 'players', 'index.html')), 'players/index.html exists');
  assert.ok(fs.existsSync(path.join(distDir, 'armies', 'index.html')), 'armies/index.html exists');
  assert.ok(fs.existsSync(path.join(distDir, '404.html')), '404.html exists');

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
});

test('E2E: Homepage Feature Coverage', () => {
  const html = readDistHtml('index.html');

  assert.ok(html.includes('META TRACKER'), 'Header is present');
  assert.ok(html.includes('Super Troops'), 'Super Troops section is present');
  assert.ok(html.includes('Siege Machines'), 'Siege Machines section is present');
  const metaPath = path.join(__dirname, '..', 'data', 'meta.json');
  if (fs.existsSync(metaPath)) {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
    if ((meta.squads || []).length > 0) {
      assert.ok(html.includes('Squads'), 'Squads section is present when squad data exists');
    }
    if ((meta.spells || []).length > 0) {
      assert.ok(html.includes('Spells'), 'Spells section is present when spell data exists');
    }
    if ((meta.ccTroopCombos || []).length > 0) {
      assert.ok(html.includes('Clan Castle'), 'Clan Castle section is present when CC data exists');
    }
  }
  assert.ok(fs.existsSync(path.join(distDir, 'meta-summary.json')), 'dist/meta-summary.json must exist');
  assert.ok(!html.includes('.png'), 'No PNG images should be rendered on the homepage');
  assert.ok(html.includes('.webp'), 'WebP images should be rendered instead');
});

test('E2E: Navigation links use trailing slashes', () => {
  const html = readDistHtml('index.html');
  assert.ok(html.includes('href="/coc-meta-tracker/"'), 'Stats nav link includes trailing slash');
  assert.ok(html.includes('href="/coc-meta-tracker/armies/"'), 'Armies nav link includes trailing slash');
  assert.ok(html.includes('href="/coc-meta-tracker/players/"'), 'Top 200 nav link includes trailing slash');
  assert.ok(html.includes('aria-current="page"'), 'Active navigation link sets aria-current="page"');
});

test('E2E: Leaderboard Validation', () => {
  const html = readDistHtml('players', 'index.html');

  assert.ok(html.includes('id="player-search"'), 'Client-side pagination search input is rendered');
  assert.ok(html.includes('Search player, clan, troop, equip, pet, spell...'), 'Search input has multi-field placeholder');
  assert.ok(html.includes('id="pagination-controls"'), 'Pagination controls are rendered');
  assert.ok(html.includes('id="results-summary"'), 'Live results summary counter is rendered');
  assert.ok(html.includes('player-row'), 'Player rows are tagged for JS processing');
  assert.ok(html.includes('data-core-army='), 'Player rows must have data-core-army attribute');
  assert.ok(html.includes('data-search='), 'Player rows must have data-search attribute');
  assert.ok(html.includes('data-copy-army='), 'Army links must use delegated data-copy-army attribute');
  assert.ok(html.includes('data-battlelog-toggle='), 'Player rows must include expandable Battle Log toggle');
  assert.ok(html.includes('data-battlelog-panel='), 'Player rows must include Battle Log panel');
  assert.ok(html.includes('id="player-sort"'), 'Player sort dropdown must be rendered');
  assert.ok(fs.existsSync(path.join(distDir, 'battlelogs.json')), 'dist/battlelogs.json must exist');
  assert.ok(!html.includes('onerror="this.onerror'), 'Inline onerror handlers should be replaced with delegated listener');
});

test('E2E: Armies Routing', () => {
  const html = readDistHtml('armies', 'index.html');
  assert.ok(html.includes('Top Armies'), 'Army types header is present');
  assert.ok(html.includes('3-Star Attacks'), 'Army 3-star rate tooltips are rendered');
  assert.ok(!html.includes('onerror="this.onerror'), 'Inline onerror handlers should be replaced with delegated listener');
});

test('E2E: HeroCard 5-combo / 3-pet placeholder consistency', () => {
  const html = readDistHtml('index.html');

  const metaPath = path.join(__dirname, '..', 'data', 'meta.json');
  if (!fs.existsSync(metaPath)) return;
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));

  const heroWithMissing = (meta.heroes || []).find(hero => {
    const heroCombos = (meta.combos || []).filter(c => c.hero === hero.name);
    const heroPets = (meta.pets || []).filter(p => p.hero === hero.name);
    return heroCombos.length < 5 || heroPets.length < 3;
  });

  if (heroWithMissing) {
    const heroIndex = html.indexOf(`>${heroWithMissing.name}<`);
    assert.ok(heroIndex !== -1, `Hero ${heroWithMissing.name} must be rendered on index.html`);
    const heroSection = html.slice(heroIndex);
    assert.ok(heroSection.includes('border-dashed'), `Placeholder dashed slots must be rendered for missing combos/pets (${heroWithMissing.name})`);
    assert.ok(heroSection.includes('—'), `Placeholder text dash must be rendered for empty slots (${heroWithMissing.name})`);
  }
});

test('E2E: SEO, Canonical & Social Open Graph', () => {
  const html = readDistHtml('index.html');

  assert.ok(html.includes('rel="canonical"'), 'Canonical URL link must be present');
  assert.ok(html.includes('property="og:title"'), 'og:title must be present');
  assert.ok(html.includes('property="og:description"'), 'og:description must be present');
  assert.ok(html.includes('name="twitter:card"'), 'Twitter card must be present');
  assert.ok(html.includes('name="theme-color"'), 'Theme color meta tag must be present');
  assert.ok(html.includes('name="google-site-verification"'), 'Google Search Console verification tag must be present');
  assert.ok(html.includes('application/ld+json'), 'JSON-LD WebSite structured data must be present');
  assert.ok(!html.includes('http-equiv="Cache-Control"'), 'Invalid Cache-Control meta tag should be removed');
  assert.ok(fs.existsSync(path.join(distDir, 'robots.txt')), 'robots.txt must be generated in dist');
  assert.ok(fs.existsSync(path.join(distDir, 'sitemap-index.xml')), 'sitemap-index.xml must be generated in dist');
});

test('E2E: Accessibility & a11y standards', () => {
  const playerHtml = readDistHtml('players', 'index.html');
  assert.ok(playerHtml.includes('aria-label="Search players by name, clan, or tag"'), 'Search input has descriptive aria-label');
  assert.ok(playerHtml.includes('aria-label="Primary"'), 'Primary navigation landmark has aria-label');
  assert.ok(playerHtml.includes('href="#main-content"'), 'Skip to main content link is present');
  assert.ok(playerHtml.includes('role="tooltip"'), 'Global tooltip has role="tooltip"');
  assert.ok(playerHtml.includes('type="search"'), 'Search input has native search type');
});

test('E2E: Placeholder Asset and Fallback Handlers', () => {
  assert.ok(fs.existsSync(distDir), 'dist/ directory must exist');
  assert.ok(fs.existsSync(path.join(distDir, 'icons', 'placeholder.webp')), 'dist/icons/placeholder.webp must exist');

  const html = readDistHtml('index.html');
  assert.ok(html.includes('placeholder.webp'), 'HTML pages must include fallback to placeholder.webp');
});

test('E2E: Lolalytics-style Timeframe Selector & Routing', () => {
  const indexHtml = readDistHtml('index.html');
  assert.ok(indexHtml.includes('id="timeframe-trigger"'), 'Timeframe trigger button must be rendered');
  assert.ok(indexHtml.includes('id="timeframe-popover"'), 'Timeframe popover panel must be rendered');
  assert.ok(indexHtml.includes('popover="auto"'), 'Timeframe panel must use native popover="auto"');
  assert.ok(indexHtml.includes('popover="manual"'), 'Global tooltip must use popover="manual" to stay above top-layer popovers');
  assert.ok(indexHtml.includes('inset-auto'), 'Timeframe popover resets UA inset:0 to avoid top-left flash');
  assert.ok(indexHtml.includes('Past Seasons'), 'Past Seasons section must be rendered in popover');

  const views = getActiveViews();
  const rolling1d = views?.timeframes?.find((t) => t.id === '1d');
  if (rolling1d && rolling1d.isAvailable !== false) {
    const oneDayStats = readDistHtml('1d', 'index.html');
    assert.ok(oneDayStats.includes('href="/coc-meta-tracker/1d/armies/"'), '1d Stats links Armies tab to /1d/armies/');
    assert.ok(oneDayStats.includes('href="/coc-meta-tracker/players/"'), '1d Stats keeps Top 200 tab pointing to live /players/');
  }

  const rolling7d = views?.timeframes?.find((t) => t.id === '7d');
  if (rolling7d && rolling7d.isAvailable !== false) {
    const sevenDayStats = readDistHtml('7d', 'index.html');
    assert.ok(sevenDayStats.includes('href="/coc-meta-tracker/7d/armies/"'), '7d Stats links Armies tab to /7d/armies/');
    assert.ok(sevenDayStats.includes('href="/coc-meta-tracker/players/"'), '7d Stats keeps Top 200 tab pointing to live /players/');
  } else {
    assert.ok(indexHtml.includes('aria-disabled="true"'), 'Unavailable rolling buttons are disabled on homepage');
    assert.ok(indexHtml.includes('days of data'), 'Unavailable rolling buttons expose progress tooltip');
  }

  const playersHtml = readDistHtml('players', 'index.html');
  assert.ok(playersHtml.includes('LIVE'), 'Live Top 200 header renders LIVE badge');
  assert.ok(playersHtml.includes('aria-disabled="true"'), 'Rolling window tiles are disabled on Live Top 200');
});

test('E2E: Performance & Payload Budgets', () => {
  const livePlayersPath = path.join(distDir, 'data', 'players', 'live.json');
  assert.ok(fs.existsSync(livePlayersPath), 'dist/data/players/live.json must exist');
  const livePlayers = JSON.parse(fs.readFileSync(livePlayersPath, 'utf-8'));
  assert.ok(Array.isArray(livePlayers) && livePlayers.length > 0, 'dist/data/players/live.json must be non-empty');

  const battlelogsDir = path.join(distDir, 'data', 'battlelogs');
  assert.ok(fs.existsSync(battlelogsDir), 'dist/data/battlelogs/ directory must exist');
  const battlelogFiles = fs.readdirSync(battlelogsDir).filter((f) => f.endsWith('.json'));
  assert.ok(battlelogFiles.length > 0, 'dist/data/battlelogs/ must contain per-player JSON files');
  for (const file of battlelogFiles) {
    const stat = fs.statSync(path.join(battlelogsDir, file));
    assert.ok(stat.size < 25 * 1024, `${file} must be < 25 KB (got ${stat.size} bytes)`);
  }

  const armiesSize = fs.statSync(path.join(distDir, 'armies', 'index.html')).size;
  assert.ok(armiesSize < 300 * 1024, `dist/armies/index.html must be < 300 KB (got ${(armiesSize / 1024).toFixed(1)} KB)`);

  const playersSize = fs.statSync(path.join(distDir, 'players', 'index.html')).size;
  assert.ok(playersSize < 450 * 1024, `dist/players/index.html must be < 450 KB (got ${(playersSize / 1024).toFixed(1)} KB)`);

  const sitemapXml = fs.readFileSync(path.join(distDir, 'sitemap-0.xml'), 'utf-8');
  assert.ok(!sitemapXml.includes('/data/'), 'dist/sitemap-0.xml must exclude /data/ JSON endpoints');
});
