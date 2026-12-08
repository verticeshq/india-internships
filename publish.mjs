import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { boards, escapeHtml as html, renderBoardPage } from './board-page.mjs';

const api = 'https://api.verticeshq.com';
const site = 'https://www.verticeshq.com';
const pageLimit = 50;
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
      location: (curated ? [...new Set(locations.map(location => location.trim()))] : locations).join(' / '),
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
  return result.jobs;
}

export async function getJobs(config) {
  if (config.country === 'US') return getFeed(config.type, '?countryCode=US');

  const rows = await getFeed(config.type, '');
  // Failing here keeps the last published board instead of publishing an empty one.
  if (!rows.some(row => Array.isArray(row.locationCountries)))
    throw new Error('The India feed has no country data yet; deploy the Jobs API change first.');
  if (config.type === 'internship') {
    // Some internships are classified as entry-level by the API; the title decides which board they belong to.
    const entryLevel = await getFeed('entry-level', '');
    rows.push(...entryLevel.map(row => ({ ...row, feed: 'entry-level' })));
  }
  return rows;
}

const md = value => html(value).replace(/[\\|\x5b\x5d`*_]/g, '\\$&').replace(/\s+/g, ' ');

const readmeFingerprint = hash => `\n<!-- Pages build: ${hash} -->\n`;
const fingerprintBytes = Buffer.byteLength(readmeFingerprint('0'.repeat(64)));
const truncationNoteBytes = 256;
const readmeLogo = 'https://raw.githubusercontent.com/verticeshq/india-internships/main/board-assets/vertices-logo.svg';
const readmeCount = new Intl.NumberFormat('en-US');
const readmeDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

function renderReadme(config, jobs, pages, slug) {
  const knownDates = jobs.some(job => job.date);
  const columns = knownDates
    ? '| Job title | Company | Location | Date | Open |\n| --- | --- | --- | ---: | :---: |\n'
    : '| Job title | Company | Location | Open |\n| --- | --- | --- | :---: |\n';
  const intro = config.type === 'internship'
    ? 'Browse internships and co-ops for students and recent graduates.'
    : 'Browse openings for recent graduates and people starting their careers.';
  const related = boards.filter(board => board.slug !== slug)
    .map(board => `[${board.label}](https://github.com/verticeshq/${board.slug})`).join(' · ');
  const openingCount = `${readmeCount.format(jobs.length)} ${jobs.length === 1 ? 'opening' : 'openings'}`;
  const heading = [
    `[![Vertices](${readmeLogo})](${track(site, config, 'readme')})`, '',
    `# ${config.title}`, '',
    intro, '',
    `**${openingCount} in the latest refresh** · Updates every six hours`, '',
    `[Browse the job board](${pages}) · [Explore on Vertices](${track(config.destination, config, 'readme')}) · [Connect your AI](${track(`${site}/agent#connect`, config, 'readme')})`, '',
    `**More boards** · ${related}`, '',
  ].join('\n') + '\n';

  if (!jobs.length)
    return { readme: heading + 'No matching listings in the latest refresh.\n', olderCount: 0 };

  const latest = '## Latest listings\n\n' + columns;
  const older = '\n## Older listings\n\n' + columns;
  const lines = [heading, latest];
  let bytes = Buffer.byteLength(heading + latest) + fingerprintBytes + truncationNoteBytes;
  let olderCount = 0;
  let shown = 0;

  for (const [index, job] of jobs.entries()) {
    const date = job.date ? readmeDate.format(new Date(job.date)).replaceAll(' ', '\u00a0') : '—';
    const metadata = [md(job.company || '—'), md(job.location), ...(knownDates ? [date] : [])];
    const row = `| **${md(job.title)}** | ${metadata.join(' | ')} | [View job ↗](${track(job.url, config, 'readme')}) |\n`;
    const entry = index === pageLimit ? older + row : row;
    const length = Buffer.byteLength(entry);
    if (bytes + length > githubReadmeLimitBytes) break;
    lines.push(entry);
    bytes += length;
    shown++;
    if (index >= pageLimit) olderCount++;
  }

  // GitHub stops rendering a README past its size limit, so say so instead of dropping rows silently.
  if (shown < jobs.length) {
    lines.push(`
_Showing the newest ${readmeCount.format(shown)} of ${readmeCount.format(jobs.length)} listings; GitHub limits the README size._
`);
    console.warn(`README truncated: ${shown} of ${jobs.length} listings fit within ${githubReadmeLimitBytes} bytes.`);
  } else if (bytes > githubReadmeLimitBytes * 0.9) {
    console.warn(`README is at ${Math.round(100 * bytes / githubReadmeLimitBytes)}% of the ${githubReadmeLimitBytes} byte limit.`);
  }
  return { readme: lines.join(''), olderCount };
}

export function render(config, jobs, repository) {
  const [, slug] = repository.split('/');
  const pages = `https://verticeshq.github.io/${slug}/`;
  const { readme, olderCount } = renderReadme(config, jobs, pages, slug);
  const readmeUrl = `https://github.com/${repository}/blob/main/README.md`;
  const page = renderBoardPage({
    config, jobs: jobs.slice(0, pageLimit), repository, pageUrl: pages,
    totalCount: jobs.length,
    olderCount,
    readmeUrl: olderCount ? readmeUrl + '#older-listings' : readmeUrl,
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
  const rows = fixture ? JSON.parse(await readFile(fixture, 'utf8')) : await getJobs(config);
  const jobs = selectJobs(rows, config);
  const { readme, page } = render(config, jobs, repository);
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
