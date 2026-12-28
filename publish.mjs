import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { boards, escapeHtml as html, renderBoardPage } from './board-page.mjs';

const api = 'https://api.verticeshq.com';
const site = 'https://www.verticeshq.com';
const pageLimit = 50;
const latestReadmeLimit = 50;
const githubReadmeLimitBytes = 500 * 1024;

// The legacy curated feed includes company names without domains.
const curatedCompanyDomains = new Map([
  ['airbus india private limited', 'airbus.com'],
  ['cognizant', 'cognizant.com'],
  ['concentrix', 'concentrix.com'],
  ['cushman & wakefield', 'cushmanwakefield.com'],
  ['dow chemical international pvt ltd', 'dow.com'],
  ['fedex', 'fedex.com'],
  ['hitachi energy technology services private limited', 'hitachienergy.com'],
  ['innovaccer analytics', 'innovaccer.com'],
  ['kinaxis inc.', 'kinaxis.com'],
  ['logitech', 'logitech.com'],
  ['lseg', 'lseg.com'],
  ['netradyne', 'netradyne.com'],
  ['paytm', 'paytm.com'],
  ['proofpoint', 'proofpoint.com'],
  ['s&p global', 'spglobal.com'],
  ['sambanova systems', 'sambanova.ai'],
  ['silicon labs', 'silabs.com'],
  ['target', 'target.com'],
  ['tracelink, inc', 'tracelink.com'],
  ['wells fargo', 'wellsfargo.com'],
]);
const internship = /\b(?:intern(?:ship)?s?|co[- ]?op)\b/i;
const traineeship = /\b(?:apprentice(?:ship)?|trainee)\b/i;
const seniorStrong = /\b(?:senior|sr\.?|principal|staff|director|head|iii|iv)\b/i;
const seniorWeak = /\b(?:manager|lead)\b/i;
// "Associate Manager", "Manager Trainee" and "Lead Generation" are entry roles, not management.
const entryRole = /^(?:associate|assistant)\b|\btrainee\b|\blead[ -]?generation\b/i;
const seniorTitle = title => seniorStrong.test(title) || (seniorWeak.test(title) && !entryRole.test(title));

// The curated feed lists the country of every location (locationCountries, aligned with locations), so Indian
// places are recognised from the data instead of from a list of city names.
function indiaLocations(row) {
  if (!Array.isArray(row.locations) || !Array.isArray(row.locationCountries)
      || row.locationCountries.length !== row.locations.length) return [];
  return row.locations.filter((location, index) => typeof location === 'string' && row.locationCountries[index] === 'IN');
}

function logoDomain(row, company) {
  const values = [row.company?.domain, row.company?.website, row.companyDomain, row.companyWebsite,
    curatedCompanyDomains.get(company.trim().toLowerCase())];
  for (const value of values) {
    if (typeof value !== 'string' || !value.trim()) continue;
    try {
      const input = value.trim();
      const url = new URL(input.includes('://') ? input : `https://${input}`);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue;
      const domain = url.hostname.replace(/^www\./i, '');
      if (/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain)) return domain;
    } catch {
      continue;
    }
  }
  return '';
}

function dateOnly(value) {
  if (typeof value !== 'string') return '';
  const clean = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}|^\d{1,2}[- ](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[- ]\d{4}$/i.test(clean)) return '';
  const iso = /^\d{4}-\d{2}-\d{2}/.test(clean);
  const date = new Date(iso ? clean : clean + ' UTC');
  if (Number.isNaN(date.getTime())) return '';
  return iso ? clean.slice(0, 10) : date.toISOString().slice(0, 10);
}

function track(url, config, surface) {
  const out = new URL(url);
  out.searchParams.set('utm_source', 'github');
  out.searchParams.set('utm_medium', 'job_board');
  out.searchParams.set('utm_campaign', `${config.country.toLowerCase()}_${config.type}`);
  out.searchParams.set('utm_content', surface);
  return out.href;
}

// The US feeds come from the curated Jobs API endpoints, which own eligibility (geography, recency, role and
// seniority). For them this only validates the row shape and deduplicates. The India feeds are unfiltered
// legacy feeds, so they still get the country and title checks below.
export function selectJobs(rows, config) {
  if (!Array.isArray(rows)) throw new Error('The jobs response is missing its jobs array.');
  const curated = config.country === 'US';
  const eligible = new Map();
  for (const row of rows) {
    if (!row || typeof row.title !== 'string' || !row.title.trim()) continue;
    const id = String(row.jobId ?? '');
    if (!/^[a-z0-9_-]+$/i.test(id)) continue;
    const locations = curated
      ? (Array.isArray(row.locations) ? row.locations.filter(location => typeof location === 'string' && location.trim()) : [])
      : indiaLocations(row);
    if (!locations.length) continue;
    if (!curated) {
      // Apprentice and trainee titles count on the internship board only when the internship feed listed them;
      // rows borrowed from the entry-level feed need an intern or co-op title.
      if (config.type === 'internship' && !internship.test(row.title)
          && !(row.feed !== 'entry-level' && traineeship.test(row.title))) continue;
      if (config.type === 'entry-level' && (internship.test(row.title) || seniorTitle(row.title))) continue;
    }
    const date = dateOnly(row.publishedDate ?? row.postedAt ?? row.dates?.published);
    const companyName = typeof row.company === 'string' ? row.company : row.company?.name;
    const company = typeof companyName === 'string' ? companyName.trim() : '';
    const job = {
      id,
      title: row.title.trim(),
      company,
      logoDomain: logoDomain(row, company),
      locationList: curated ? [...new Set(locations.map(location => location.trim()))] : locations,
      location: (curated ? [...new Set(locations.map(location => location.trim()))] : locations).join(' / '),
      category: typeof row.category === 'string' && row.category.trim() ? row.category.trim() : 'Other',
      workModel: typeof row.flexibility === 'string' ? row.flexibility.trim() : '',
      date,
      recency: date || dateOnly(row.updatedAt),
      url: `${site}/jobs/search?jobId=${encodeURIComponent(id)}`,
    };
    if (!eligible.has(id) || eligible.get(id).recency < job.recency) eligible.set(id, job);
  }
  return [...eligible.values()].sort((a, b) => b.recency.localeCompare(a.recency) || a.id.localeCompare(b.id));
}

async function getJson(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`Job source returned HTTP ${response.status}.`);
  return response.json();
}

async function getFeed(type, query) {
  const result = await getJson(`${api}/v1/jobs/${type}${query}`);
  if (!Array.isArray(result?.jobs) || !result.jobs.length) throw new Error('Curated feed returned no source rows.');
  return result;
}

function feedRefresh(type, result) {
  // Never substitute the workflow clock for the actual source timestamp.
  const value = result.lastUpdated;
  const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    ? new Date(value) : null;
  return { type, lastUpdated: date && !Number.isNaN(date.getTime()) ? date.toISOString() : null };
}

export async function getBoardSource(config) {
  const primary = await getFeed(config.type, config.country === 'US' ? '?countryCode=US' : '');
  const rows = [...primary.jobs];
  const feeds = [feedRefresh(config.type, primary)];
  if (config.country === 'US') return { rows, feeds };
  // Failing here keeps the last published board instead of publishing an empty one.
  if (!rows.some(row => Array.isArray(row.locationCountries)))
    throw new Error('The India feed has no country data yet; deploy the Jobs API change first.');
  if (config.type === 'internship') {
    // Some internships are classified as entry-level by the API; the title decides which board they belong to.
    const entryLevel = await getFeed('entry-level', '');
    rows.push(...entryLevel.jobs.map(row => ({ ...row, feed: 'entry-level' })));
    feeds.push(feedRefresh('entry-level', entryLevel));
  }
  return { rows, feeds };
}

export async function getJobs(config) {
  return (await getBoardSource(config)).rows;
}

const md = value => html(value).replace(/[\\|\x5b\x5d`*_]/g, '\\$&').replace(/\s+/g, ' ');

const readmeFingerprint = hash => `\n<!-- Pages build: ${hash} -->\n`;
const fingerprintBytes = Buffer.byteLength(readmeFingerprint('0'.repeat(64)));
const readmeLogo = 'https://raw.githubusercontent.com/verticeshq/india-internships/main/board-assets/vertices-logo.svg';
const readmeCount = new Intl.NumberFormat('en-US');

const workModels = new Map([
  ['remote', '🏠 Remote'], ['hybrid', '🔀 Hybrid'], ['on-site', '🏢 On-site'], ['onsite', '🏢 On-site'], ['flexible', '🔀 Flexible'],
]);
const readmeDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function categoryOrder(jobs) {
  const groups = new Map();
  for (const job of jobs) {
    const label = (job.category ?? 'Other').normalize('NFKC').replace(/\s+/g, ' ').trim();
    const key = label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || 'other';
    if (!groups.has(key)) {
      groups.set(key, { key, anchor: 'readme-category-' + key.replaceAll(' ', '-'), name: key === 'other' ? 'Other' : label, items: [] });
    }
    const group = groups.get(key);
    if (group.name === group.name.toLowerCase() && label !== label.toLowerCase()) group.name = label;
    group.items.push(job);
  }
  // Largest categories first; "Other" always last.
  return [...groups.values()].sort((x, y) =>
    (x.key === 'other') - (y.key === 'other') || y.items.length - x.items.length || x.name.localeCompare(y.name));
}

function renderReadme(config, jobs, pages, slug, now = new Date(), feeds = []) {
  const yesterday = new Date(now.getTime() - 864e5).toISOString().slice(0, 10);
  const today = now.toISOString().slice(0, 10);
  const fresh = job => job.date >= yesterday && job.date <= today;
  const intro = config.type === 'internship'
    ? 'Internships and co-ops for students and recent graduates.'
    : 'Openings for recent graduates and people starting their careers.';
  const related = boards.filter(board => board.slug !== slug)
    .map(board => `[${board.label}](https://github.com/verticeshq/${board.slug})`).join(' · ');
  const refreshLabel = ({ type, lastUpdated }) => {
    const name = type === 'internship' ? 'Internships' : 'Entry-level';
    return name + ': ' + (lastUpdated ? lastUpdated.slice(0, 16).replace('T', ' ') + ' UTC' : 'unavailable');
  };
  const refreshText = feeds.length ? feeds.map(refreshLabel).join(' · ') : 'unavailable';
  const companyCount = new Set(jobs.map(job => job.company).filter(Boolean)).size;
  const newCount = jobs.filter(fresh).length;
  const part = value => encodeURIComponent(String(value).replaceAll('-', '--')).replaceAll('%20', '_');
  const badge = (label, value, color) => `![${label}](https://img.shields.io/badge/${part(label)}-${part(value)}-${color})`;
  const heading = [
    `[![Vertices](${readmeLogo})](${track(site, config, 'readme')})`, '',
    `# ${config.title}`, '',
    intro, '',
    [badge('Openings', readmeCount.format(jobs.length), '2563eb'), badge('Posted today or yesterday', readmeCount.format(newCount), '16a34a'),
      badge('Companies', readmeCount.format(companyCount), '7c3aed'), badge('Updated', 'every 3 hours', '475569')].join(' '), '',
    `**Feed last refreshed:** ${refreshText}`, '',
    `[Browse the job board](${pages}) · [Explore on Vertices](${track(config.destination, config, 'readme')}) · [Connect your AI](${track(`${site}/agent#connect`, config, 'readme')})`, '',
    `**More boards** · ${related}`, '',
  ].join('\n') + '\n';

  if (!jobs.length)
    return { readme: heading + 'No matching listings in the latest refresh.\n', olderCount: 0 };

  const place = job => {
    const list = (job.locationList?.length ? job.locationList : [job.location])
      .map(name => config.country === 'US' ? name.replace(/, United States$/, '') : name);
    return list.slice(0, 2).join(' / ') + (list.length > 2 ? ` +${list.length - 2} more` : '');
  };
  const rowOf = job => {
    const posted = job.date
      ? (fresh(job) ? '🆕 ' : '') + readmeDay.format(new Date(job.date)).replaceAll(' ', ' ')
      : '—';
    const model = workModels.get((job.workModel ?? '').toLowerCase()) ?? '—';
    return `| ${md(job.company || '—')} | **${md(job.title)}** | ${md(place(job))} | ${model} | ${posted} | [Apply ↗](${track(job.url, config, 'readme')}) |\n`;
  };
  const tableHead = '| Company | Role | Location | Work model | Posted | Apply |\n| --- | --- | --- | --- | ---: | :---: |\n';

  const columnsPerRow = 3;
  // Keep the newest listings that fit under GitHub's README limit, then group them by category.
  const assemble = included => {
    const groups = categoryOrder(included);
    const cells = groups.map(({name, items, anchor}) => `[${md(name)}](#${anchor}) · ${items.length}`);
    while (cells.length % columnsPerRow) cells.push('');
    const directory = ['| Jump to a category | | |', '| --- | --- | --- |'];
    for (let i = 0; i < cells.length; i += columnsPerRow) directory.push(`| ${cells.slice(i, i + columnsPerRow).join(' | ')} |`);
    // Repeat the newest dated jobs in a compact preview, while retaining the category index.
    // Use only the retained rows so the preview and truncation counts stay consistent.
    const latest = included.filter(job => job.date && job.date <= today)
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
      .slice(0, latestReadmeLimit);
    const preview = latest.length
      ? `Showing up to ${latestReadmeLimit} most recently posted jobs across all categories. These also appear in the category listings below.\n\n${tableHead}${latest.map(rowOf).join('')}\n`
      : 'No jobs with a valid posting date are available.\n\n';
    const lines = [heading, '## Latest Jobs\n\n' + preview, '## Browse by category\n\n' + directory.join('\n') + '\n\n'];
    for (const {name, items, anchor} of groups) {
      lines.push(`<a name="${anchor}"></a>\n\n### ${md(name)}\n\n${readmeCount.format(items.length)} ${items.length === 1 ? 'listing' : 'listings'} · [Back to categories ↑](#browse-by-category)\n\n${tableHead}`);
      for (const job of items) lines.push(rowOf(job));
      lines.push('\n');
    }
    return lines.join('');
  };
  const fullBoard = track(config.destination, config, 'readme');
  const truncationNote = shown =>
    `_Showing the newest ${readmeCount.format(shown)} of ${readmeCount.format(jobs.length)} listings. GitHub limits the README size. [Browse all openings on Vertices](${fullBoard})._\n\n`;
  const budget = githubReadmeLimitBytes - fingerprintBytes - Buffer.byteLength(truncationNote(jobs.length));
  let count = jobs.length;
  let body = assemble(jobs);
  while (Buffer.byteLength(body) > budget && count > 0) {
    // Drop the oldest listings; step by the overage so large boards converge in a few passes.
    const average = Buffer.byteLength(body) / count;
    count = Math.max(0, count - Math.ceil((Buffer.byteLength(body) - budget) / average) - 1);
    body = assemble(jobs.slice(0, count));
  }
  const shown = count;
  const bytes = Buffer.byteLength(body);
  // Note the visible row count before readers reach the category directory.
  if (shown < jobs.length) {
    body = heading + truncationNote(shown) + body.slice(heading.length);
    console.warn(`README truncated: ${shown} of ${jobs.length} listings fit within ${githubReadmeLimitBytes} bytes.`);
  } else if (bytes > githubReadmeLimitBytes * 0.9) {
    console.warn(`README is at ${Math.round(100 * bytes / githubReadmeLimitBytes)}% of the ${githubReadmeLimitBytes} byte limit.`);
  }
  return { readme: body, olderCount: Math.max(0, shown - pageLimit) };
}

export function render(config, jobs, repository, now, feeds = []) {
  const [, slug] = repository.split('/');
  const pages = `https://verticeshq.github.io/${slug}/`;
  const { readme, olderCount } = renderReadme(config, jobs, pages, slug, now, feeds);
  const readmeUrl = `https://github.com/${repository}/blob/main/README.md`;
  const page = renderBoardPage({
    config, jobs: jobs.slice(0, pageLimit), repository, pageUrl: pages,
    hasOlderJobs: olderCount > 0,
    readmeUrl: olderCount ? readmeUrl + '#browse-by-category' : readmeUrl,
    homeUrl: track(site, config, 'pages'),
    browseUrl: track(config.destination, config, 'pages'),
    resumeUrl: track(`${site}/resume`, config, 'pages'),
    agentGuideUrl: track(`${site}/agent#connect`, config, 'pages'),
    jobUrl: job => track(job.url, config, 'pages'),
  });
  return { readme, page };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repository = process.env.GITHUB_REPOSITORY;
  if (!/^verticeshq\/[a-z-]+$/.test(repository ?? '')) throw new Error('Expected a Vertices job board repository.');
  const config = JSON.parse(await readFile('board.json', 'utf8'));
  const fixture = process.argv[2];
  const source = fixture ? { rows: JSON.parse(await readFile(fixture, 'utf8')), feeds: [] } : await getBoardSource(config);
  const jobs = selectJobs(source.rows, config);
  const { readme, page } = render(config, jobs, repository, undefined, source.feeds);
  const filenames = ['vertices-logo.svg', 'vertices-logo-white.svg'];
  const logos = await Promise.all(filenames.map(filename => readFile(new URL(`./board-assets/${filename}`, import.meta.url))));
  await mkdir('dist', { recursive: true });
  await Promise.all([
    writeFile('dist/index.html', page),
    ...filenames.map((filename, index) => writeFile(`dist/${filename}`, logos[index])),
  ]);
  const hash = createHash('sha256').update(page);
  for (const logo of logos) hash.update(logo);
  const fingerprint = hash.digest('hex');
  await writeFile('README.md', readme + readmeFingerprint(fingerprint));
  console.log(`Processed ${jobs.length} eligible listings. GitHub Pages shows up to ${pageLimit}.`);
}
