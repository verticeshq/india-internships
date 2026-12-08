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
const indiaLocations = new Set(('india|bengaluru|bangalore|mumbai|navi mumbai|pune|hyderabad|chennai|delhi|new delhi|noida|greater noida|gurugram|gurgaon|kolkata|ahmedabad|gandhinagar|jaipur|indore|bhopal|kochi|cochin|thiruvananthapuram|coimbatore|chandigarh|lucknow|nagpur|surat|vadodara|mysuru|visakhapatnam|bhubaneswar|patna|ranchi|madhya pradesh|maharashtra|telangana|karnataka|tamil nadu|rajasthan|gujarat|kerala|haryana|uttar pradesh|west bengal|odisha|punjab').split('|'));
const usStates = new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' '));
const usNames = new Set('alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|district of columbia'.split('|'));
const internship = /\b(?:intern(?:ship)?s?|co[- ]?op)\b/i;
const senior = /\b(?:senior|sr\.?|principal|lead|staff|director|manager|head|iii|iv)\b/i;
const graduate = /\b(?:new grad(?:uate)?|recent graduates?|university grad(?:uate)?|entry[- ]level|graduate (?:program|scheme|trainee))\b|^early careers?\s*[-:–]/i;

function localLocation(location, country) {
  if (typeof location !== 'string') return false;
  const parts = location.split(/[,;|]/).map(part => part.trim()).filter(Boolean);
  const normalized = parts.map(part => part.toLowerCase());
  if (country === 'IN') {
    return normalized.includes('india') || indiaLocations.has(normalized.at(-1));
  }
  return normalized.some(part => ['united states', 'united states of america', 'usa', 'u.s.', 'us'].includes(part))
    || (parts.length > 1 && parts.at(-1) !== 'IN' && usStates.has(parts.at(-1)))
    || (normalized.at(-1) !== 'georgia' && usNames.has(normalized.at(-1)));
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

export function selectJobs(rows, config) {
  if (!Array.isArray(rows)) throw new Error('The jobs response is missing its jobs array.');
  const eligible = new Map();
  for (const row of rows) {
    if (!row || typeof row.title !== 'string' || !row.title.trim()) continue;
    const id = String(row.jobId ?? '');
    if (!/^[a-z0-9_-]+$/i.test(id)) continue;
    const locations = Array.isArray(row.locations)
      ? row.locations.filter(location => localLocation(location, config.country))
      : [];
    if (!locations.length) continue;
    if (config.type === 'internship' && !internship.test(row.title)) continue;
    if (config.type === 'entry-level' && (internship.test(row.title) || senior.test(row.title))) continue;
    if (config.country === 'US' && config.type === 'entry-level' && !graduate.test(row.title)) continue;
    const date = dateOnly(row.publishedDate ?? row.postedAt ?? row.dates?.published);
    const companyName = typeof row.company === 'string' ? row.company : row.company?.name;
    const company = typeof companyName === 'string' ? companyName.trim() : '';
    const job = {
      id,
      title: row.title.trim(),
      company,
      logoDomain: logoDomain(row, company),
      location: locations.join(' / '),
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

async function getJobs(config) {
  if (config.country === 'IN') {
    const result = await getJson(`${api}/v1/jobs/${config.type}`);
    if (!Array.isArray(result?.jobs) || !result.jobs.length) throw new Error('Curated feed returned no source rows.');
    return result.jobs;
  }

  const rows = [];
  const filters = {
    countryCode: 'US',
    employmentType: config.type === 'internship' ? 'internship' : 'full_time',
    updatedWithinDays: 14,
  };
  const searches = config.type === 'internship' ? [''] : ['new grad', 'entry level', 'early career'];
  for (const query of searches) {
    let offset = 0;
    for (let page = 0; page < 5; page++) {
      const result = await getJson(`${api}/v1/agents/jobs/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...filters, ...(query && { query }), offset }),
      });
      if (!Array.isArray(result?.data?.jobs)) throw new Error('Agent search returned an unexpected response.');
      rows.push(...result.data.jobs);
      const next = result.data.nextOffset;
      if (next === null) break;
      if (!Number.isInteger(next) || next <= offset) throw new Error('Agent search returned invalid pagination.');
      offset = next;
    }
  }
  return rows;
}

const md = value => html(value).replace(/[\\|\x5b\x5d`*_]/g, '\\$&').replace(/\s+/g, ' ');

const readmeFingerprint = hash => `\n<!-- Pages build: ${hash} -->\n`;
const fingerprintBytes = Buffer.byteLength(readmeFingerprint('0'.repeat(64)));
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
  let bytes = Buffer.byteLength(heading + latest) + fingerprintBytes;
  let olderCount = 0;

  for (const [index, job] of jobs.entries()) {
    const date = job.date ? readmeDate.format(new Date(job.date)).replaceAll(' ', '\u00a0') : '—';
    const metadata = [md(job.company || '—'), md(job.location), ...(knownDates ? [date] : [])];
    const row = `| **${md(job.title)}** | ${metadata.join(' | ')} | [View job ↗](${track(job.url, config, 'readme')}) |\n`;
    const entry = index === pageLimit ? older + row : row;
    const length = Buffer.byteLength(entry);
    if (bytes + length > githubReadmeLimitBytes) break;
    lines.push(entry);
    bytes += length;
    if (index >= pageLimit) olderCount++;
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
