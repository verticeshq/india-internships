import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const api = 'https://api.verticeshq.com';
const site = 'https://www.verticeshq.com';
const limit = 40;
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
    const company = typeof row.company === 'string' ? row.company : row.company?.name;
    const job = {
      id,
      title: row.title.trim(),
      company: typeof company === 'string' ? company.trim() : '',
      location: locations.join(' / '),
      date,
      recency: date || dateOnly(row.updatedAt),
      url: `${site}/jobs/search?jobId=${encodeURIComponent(id)}`,
    };
    if (!eligible.has(id) || eligible.get(id).recency < job.recency) eligible.set(id, job);
  }
  return [...eligible.values()].sort((a, b) => b.recency.localeCompare(a.recency) || a.id.localeCompare(b.id)).slice(0, limit);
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

const html = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const md = value => html(value).replace(/[\\|\x5b\x5d`*_]/g, '\\$&').replace(/\s+/g, ' ');

export function render(config, jobs, repository) {
  const [, slug] = repository.split('/');
  const pages = `https://verticeshq.github.io/${slug}/`;
  const repo = `https://github.com/${repository}`;
  const title = html(config.title);
  const status = jobs.length ? '' : 'No matching listings in the latest refresh.';
  const knownDates = jobs.some(job => job.date);
  const readme = [
    `# ${config.title}`, '',
    `[Open the job board](${pages}) · [Browse on Vertices](${track(config.destination, config, 'readme')})`, '',
    'This shortlist is refreshed automatically every six hours.', '',
    ...(jobs.length ? [knownDates ? '| Company | Role | Location | Posted |' : '| Company | Role | Location |',
      knownDates ? '| --- | --- | --- | --- |' : '| --- | --- | --- |',
      ...jobs.map(job => `| ${md(job.company || '—')} | [${md(job.title)}](${track(job.url, config, 'readme')}) | ${md(job.location)} |${knownDates ? ` ${job.date || '—'} |` : ''}`)] : [status]), '',
  ].join('\n');
  const cards = jobs.map(job => `<li><article><p class="company">${html(job.company)}</p><h2>${html(job.title)}</h2><p class="meta">${html(job.location)}${job.date ? ' · ' + job.date : ''}</p><a href="${html(track(job.url, config, 'pages'))}">View on Vertices <span aria-hidden="true">↗</span></a></article></li>`).join('\n');
  const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | Vertices</title><meta name="description" content="${title} curated by Vertices. Browse fresh openings and view details on Vertices.">
<link rel="canonical" href="${pages}">
<style>
:root{color-scheme:light;font:16px/1.5 system-ui,sans-serif;color:#171b2c;background:#f6f7fb}*{box-sizing:border-box}
body{margin:0}header,main{width:min(68rem,calc(100% - 2.5rem));margin:auto}header{display:flex;align-items:center;justify-content:space-between;padding:1.5rem 0;border-bottom:1px solid #dce0ed}header a:first-child{font-size:1.25rem;font-weight:800}
a{color:#3745ae;text-underline-offset:.22em}a:focus-visible,input:focus-visible{outline:3px solid #3745ae;outline-offset:3px}
main{padding:3rem 0}h1{font-size:clamp(2rem,6vw,3.75rem);line-height:1.1;margin:0 0 1rem;letter-spacing:-.05em}.tools{margin:2rem 0 1.25rem}
label{display:block;font-weight:600;margin-bottom:.35rem}input{width:min(28rem,100%);padding:.7rem 1rem;border:1px solid #a4aac0;border-radius:.55rem;font:inherit}
ul{padding:0;list-style:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(17rem,100%),1fr));gap:1rem}article{height:100%;background:white;border:1px solid #dce0ed;border-radius:.85rem;padding:1.15rem;overflow-wrap:anywhere}
h2{font-size:1.11rem;line-height:1.35;margin:.25rem 0}.company{font-weight:650;margin:0;color:#484f68}.meta{font-size:.9rem;color:#505971;margin:.45rem 0 .9rem}
</style></head><body>
<header><a href="${html(track(config.destination, config, 'pages'))}">Vertices</a><a href="${repo}">GitHub</a></header>
<main><h1>${title}</h1><a href="${html(track(config.destination, config, 'pages'))}">Browse all jobs on Vertices</a>
${jobs.length ? '<div class="tools" hidden><label for="query">Search listings</label><input id="query" type="search" placeholder="Role, company, or location"></div>' : ''}
<p id="status" aria-live="polite">${status || jobs.length + ' listings · Refreshed every six hours'}</p>
<ul>${cards}</ul></main>
<script>
const input = document.querySelector('#query');
if (input) {
  const items = [...document.querySelectorAll('main li')];
  input.closest('.tools').hidden = false;
  input.addEventListener('input', () => {
    const query = input.value.trim().toLowerCase();
    let shown = 0;
    for (const item of items) {
      item.hidden = !item.textContent.toLowerCase().includes(query);
      if (!item.hidden) shown++;
    }
    document.querySelector('#status').textContent = shown ? shown + ' listings' : 'No matching listings.';
  });
}
</script></body></html>\n`;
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
  await mkdir('dist', { recursive: true });
  await writeFile('dist/index.html', page);
  const fingerprint = createHash('sha256').update(page).digest('hex');
  await writeFile('README.md', readme + `\n<!-- Pages build: ${fingerprint} -->\n`);
  console.log(`Generated both boards with ${jobs.length} eligible listings.`);
}
