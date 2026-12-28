import assert from 'node:assert/strict';
import test from 'node:test';
import { getBoardSource, getJobs, render, selectJobs } from './publish.mjs';

const us = type => ({ country: 'US', type });
const india = type => ({ country: 'IN', type });
const row = (jobId, title, locations, extra = {}) => ({ jobId, title, locations, company: 'Acme', publishedDate: '2026-12-01', ...extra });
const titles = jobs => jobs.map(job => job.title);

test('US boards trust the curated feed instead of re-filtering titles', () => {
  const rows = [
    row('1', 'Manufacturing Engineer Co-Op', ['Chicago, Illinois, United States']),
    row('2', 'Research Fellow', ['New York, New York, United States']),
    row('3', 'Data Research Fellowship', ['Remote, United States']),
  ];
  assert.deepEqual(titles(selectJobs(rows, us('internship'))).sort(), ['Data Research Fellowship', 'Manufacturing Engineer Co-Op', 'Research Fellow']);
});

test('US new-grad board keeps titles the old heuristics dropped', () => {
  const rows = [
    row('1', 'Quantitative Researcher - 2027 Graduates', ['New York, New York, United States']),
    row('2', 'Rotational Development Program', ['Remote, United States']),
    row('3', 'Junior Software Engineer', ['United States']),
    row('4', 'Associate Account Manager', ['Boston, Massachusetts, United States']),
    row('5', 'Assistant Manager - Fashion Place', ['Dallas, Texas, United States']),
  ];
  assert.equal(selectJobs(rows, us('entry-level')).length, 5);
});

test('US boards do not re-apply location parsing', () => {
  const rows = [row('1', 'Intern', ['Chicago']), row('2', 'Intern', ['Chicago, IL'])];
  const jobs = selectJobs(rows, us('internship'));
  assert.equal(jobs.length, 2);
});

test('US rows are validated, deduplicated by job id and locations are deduplicated', () => {
  const rows = [
    row('1', 'Intern', ['Chicago, Illinois, United States', ' Chicago, Illinois, United States '], { publishedDate: '2026-11-20' }),
    row('1', 'Intern', ['Chicago, Illinois, United States'], { publishedDate: '2026-12-02' }),
    row('bad id!', 'Intern', ['Remote, United States']),
    row('2', '   ', ['Remote, United States']),
    row('3', 'Intern', []),
    row('4', 'Intern', [null, '']),
    null,
  ];
  const jobs = selectJobs(rows, us('internship'));
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].date, '2026-12-02');
  assert.equal(jobs[0].location, 'Chicago, Illinois, United States');
});

test('US rows keep the optional company website as the logo domain and work without it', () => {
  const [withSite, without] = selectJobs([
    row('1', 'Intern', ['Remote, United States'], { company: 'Databricks', companyWebsite: 'https://www.databricks.com' }),
    row('2', 'Intern', ['Remote, United States'], { company: 'Unknown Co', publishedDate: '2026-12-02' }),
  ], us('internship')).sort((a, b) => a.id.localeCompare(b.id));
  assert.equal(withSite.logoDomain, 'databricks.com');
  assert.equal(without.logoDomain, '');
  assert.equal(without.location, 'Remote, United States');
});

test('a non-array source is rejected', () => {
  assert.throws(() => selectJobs({}, us('internship')), /jobs array/);
});

// India: the feed's own country data replaces the old list of city names.
const inRow = (jobId, title, places, extra = {}) => ({
  jobId, title, company: 'Acme', publishedDate: '2026-12-01',
  locations: places.map(place => place[0]), locationCountries: places.map(place => place[1]), ...extra,
});

test('India boards recognise Indian places from the feed country data, not from a city list', () => {
  const rows = [
    inRow('1', 'Associate Engineer', [['Raipur', 'IN']]),
    inRow('2', 'Associate Engineer', [['Guwahati', 'IN']]),
    inRow('3', 'Associate Engineer', [['Chicago', 'US']]),
    inRow('4', 'Associate Engineer', [['Pune', 'IN'], ['Austin', 'US']]),
    inRow('5', 'Associate Engineer', [['Mumbai']]),
  ];
  const jobs = selectJobs(rows, india('entry-level'));
  assert.deepEqual(jobs.map(job => job.id).sort(), ['1', '2', '4']);
  assert.equal(jobs.find(job => job.id === '4').location, 'Pune');
});

test('India rows without country data are never published', () => {
  assert.equal(selectJobs([{ jobId: '1', title: 'Software Intern', locations: ['Pune'] }], india('internship')).length, 0);
  assert.equal(selectJobs([{ jobId: '1', title: 'Software Intern', locations: ['Pune'], locationCountries: ['IN', 'US'] }], india('internship')).length, 0);
});

test('India internship board keeps intern and co-op titles and the feed trainee and apprentice titles', () => {
  const rows = [
    inRow('1', 'Software Intern', [['Pune', 'IN']]),
    inRow('2', 'Internship Program Manager', [['Mumbai', 'IN']]),
    inRow('3', 'Apprentice - Retail Ops', [['Bengaluru', 'IN']]),
    inRow('4', 'HR Trainee', [['Madurai', 'IN']]),
    inRow('5', 'Analyst', [['Bengaluru', 'IN']]),
    inRow('6', 'Management Trainee', [['Raipur', 'IN']], { feed: 'entry-level' }),
    inRow('7', 'SDE Internship (Next Js)', [['India', 'IN']], { feed: 'entry-level' }),
  ];
  assert.deepEqual(selectJobs(rows, india('internship')).map(job => job.id).sort(), ['1', '2', '3', '4', '7']);
});

test('India entry-level board drops intern and senior titles but keeps associate, trainee and lead-generation roles', () => {
  const rows = [
    inRow('1', 'Associate Manager', [['Pune', 'IN']]),
    inRow('2', 'Assistant Manager - Business Development', [['Pune', 'IN']]),
    inRow('3', 'Process Executive - Lead Generation', [['Delhi', 'IN']]),
    inRow('4', 'Manager Trainee', [['Kanpur', 'IN']]),
    inRow('5', 'Customer Support Team Lead', [['Hyderabad', 'IN']]),
    inRow('6', 'Senior Executive - Brand', [['Gurugram', 'IN']]),
    inRow('7', 'Head of Growth', [['Pune', 'IN']]),
    inRow('8', 'Enterprise Success Manager', [['Bengaluru', 'IN']]),
    inRow('9', 'Graphic Design Intern', [['India', 'IN']]),
    inRow('10', 'Associate Director', [['Mumbai', 'IN']]),
  ];
  assert.deepEqual(selectJobs(rows, india('entry-level')).map(job => job.id).sort(), ['1', '2', '3', '4']);
});

test('India rows keep the legacy formatted date, the unchanged location text and no invented website', () => {
  const [job] = selectJobs([inRow('9', 'Software Intern', [['Pune', 'IN'], ['Pune', 'IN']], { company: 'Paytm', publishedDate: '08-Dec-2026' })], india('internship'));
  assert.equal(job.date, '2026-12-08');
  assert.equal(job.logoDomain, 'paytm.com');
  assert.equal(job.location, 'Pune / Pune');
});

function mockFeeds(feeds) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async url => {
    calls.push(String(url));
    const key = String(url).replace('https://api.verticeshq.com/v1/jobs/', '');
    return { ok: true, status: 200, json: async () => feeds[key] };
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

test('US boards fetch the curated endpoint with countryCode=US', async () => {
  const mock = mockFeeds({ 'internship?countryCode=US': { jobs: [row('1', 'Intern', ['Remote, United States'])] } });
  try {
    assert.equal((await getJobs(us('internship'))).length, 1);
    assert.deepEqual(mock.calls, ['https://api.verticeshq.com/v1/jobs/internship?countryCode=US']);
  } finally { mock.restore(); }
});

test('the India internship board also reads the entry-level feed and tags those rows', async () => {
  const mock = mockFeeds({
    internship: { jobs: [inRow('1', 'Software Intern', [['Pune', 'IN']])] },
    'entry-level': { jobs: [inRow('2', 'SDE Internship', [['India', 'IN']])] },
  });
  try {
    const rows = await getJobs(india('internship'));
    assert.deepEqual(rows.map(r => [r.jobId, r.feed]), [['1', undefined], ['2', 'entry-level']]);
    assert.equal(selectJobs(rows, india('internship')).length, 2);
  } finally { mock.restore(); }
});

test('an India feed without country data fails instead of publishing an empty board', async () => {
  const mock = mockFeeds({ 'entry-level': { jobs: [{ jobId: '1', title: 'Associate', locations: ['Pune'] }] } });
  try {
    await assert.rejects(getJobs(india('entry-level')), /no country data/);
  } finally { mock.restore(); }
});

test('an oversized README says how many listings it shows', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => ({ id: String(i), title: 'Associate Engineer '.repeat(10), company: 'Acme', logoDomain: '', location: 'Raipur', date: '2026-12-01', recency: '2026-12-01', url: 'https://www.verticeshq.com/jobs/search?jobId=' + i }));
  const warn = console.warn; const warnings = [];
  console.warn = message => warnings.push(message);
  try {
    const { readme } = render({ title: 'Entry-level jobs in India', country: 'IN', type: 'entry-level', destination: 'https://www.verticeshq.com/x' }, rows, 'verticeshq/india-entry-level-jobs');
    assert.ok(Buffer.byteLength(readme) <= 500 * 1024);
    assert.match(readme, /Showing the newest [\d,]+ of 3,000 listings/);
    assert.match(readme, /\[Browse all openings on Vertices\]\(https:\/\/www\.verticeshq\.com\/x\?/);
    assert.ok(readme.indexOf('Showing the newest') < readme.indexOf('## Browse by category'));
    assert.match(warnings.join(), /README truncated/);
  } finally { console.warn = warn; }
});

test('README groups listings by category with stats, work model and fresh markers', () => {
  const mk = (id, category, flex, date, company = 'Acme') => ({ id, title: `Role ${id}`, company, location: 'Austin, Texas', date, recency: date, category, workModel: flex, url: `https://www.verticeshq.com/jobs/search?jobId=${id}` });
  const jobs = [mk('1', 'Engineering - Software', 'Remote', '2026-12-08'), mk('2', 'Engineering - Software', 'Hybrid', '2026-12-01', 'Beta'),
    mk('3', 'Finance and Investment', 'On-site', '2026-12-07'), mk('4', 'Other', '', '2026-12-01')];
  const { readme } = render({ title: 'US internships', country: 'US', type: 'internship', destination: 'https://www.verticeshq.com/x' }, jobs, 'verticeshq/us-internships');
  assert.match(readme, /^### Engineering - Software$/m);
  assert.match(readme, /\[Engineering - Software\]\(#readme-category-engineering-software\) · 2/);
  assert.match(readme, /\[Finance and Investment\]\(#readme-category-finance-and-investment\) · 1/);
  assert.ok(readme.indexOf('### Engineering - Software') < readme.indexOf('### Finance and Investment'));
  assert.ok(readme.indexOf('### Finance and Investment') < readme.indexOf('### Other'));
  assert.match(readme, /Openings-4-/);
  assert.match(readme, /🏠 Remote/); assert.match(readme, /🔀 Hybrid/); assert.match(readme, /🏢 On-site/);
  assert.doesNotMatch(readme, /Top hiring companies/);
  assert.match(readme, /\| Company \| Role \| Location \| Work model \| Posted \| Apply \|/);
  assert.match(readme, /\| Acme \| \*\*Role 4\*\* .*\| — \|/);
});

test('category variants share a single directory entry and a named anchor', () => {
  const config = { title: 'US new-grad', country: 'US', type: 'entry-level', destination: 'https://www.verticeshq.com/jobs/search' };
  const categories = ['Legal, Risk and Compliance', 'Legal Risk and Compliance', 'Marketing', 'marketing', 'A&B', 'AB'];
  const jobs = selectJobs(categories.map((category, i) =>
    row(String(i), 'Role ' + i, ['United States'], { category })), config);
  const { readme } = render(config, jobs, 'verticeshq/us-new-grad-jobs');
  const links = [...readme.matchAll(/\]\(#(readme-category-[^)]+)\) · (\d+)/g)]
    .map(([, id, count]) => [id, Number(count)]);
  const anchors = [...readme.matchAll(/<a name="(readme-category-[^"]+)"><\/a>/g)].map(([, id]) => id);
  assert.deepEqual(links.map(([id]) => id), anchors);
  assert.equal(new Set(anchors).size, 4);
  assert.equal(links.find(([id]) => id === 'readme-category-legal-risk-and-compliance')[1], 2);
  assert.equal(links.find(([id]) => id === 'readme-category-marketing')[1], 2);
});

test('date-only freshness uses today and yesterday in UTC and excludes future dates', () => {
  const config = { title: 'US internships', country: 'US', type: 'internship', destination: 'https://www.verticeshq.com/jobs/search' };
  const jobs = selectJobs(['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'].map((publishedDate, i) =>
    row(String(i), 'Intern ' + i, ['United States'], { publishedDate })), config);
  const { readme } = render(config, jobs, 'verticeshq/us-internships', new Date('2026-12-08T12:00:00Z'));
  assert.match(readme, /Posted_today_or_yesterday-2-/);
  // Fresh jobs appear in the latest preview and again within their category.
  assert.equal((readme.split('## Browse by category')[0].match(/🆕/g) ?? []).length, 2);
  assert.equal((readme.split('## Browse by category')[1].match(/🆕/g) ?? []).length, 2);
  assert.doesNotMatch(readme.split('\n').find(line => line.includes('Intern 3')), /🆕/);
});

test('Pages shows the latest listings and README link without inventory counts', () => {
  const config = { title: 'US internships', country: 'US', type: 'internship', destination: 'https://www.verticeshq.com/jobs/search' };
  const jobs = selectJobs(Array.from({ length: 51 }, (_, i) =>
    row(String(i), 'Intern ' + i, ['United States'])), config);
  const { page } = render(config, jobs, 'verticeshq/us-internships');
  assert.match(page, /Search latest openings/);
  assert.match(page, /Browse older listings in the README/);
  assert.doesNotMatch(page, /result-count|total-number|Showing the latest \d|\d+ older listings|\d+ openings/);
  assert.match(page, /No matches in these listings\./);
  assert.match(page, /Search all jobs on Vertices/);
  assert.equal((page.match(/class="listing"/g) ?? []).length, 50);
});


test('latest jobs preview shows the newest 50 across categories, not just the biggest category', () => {
  const config = { title: 'US internships', country: 'US', type: 'internship', destination: 'https://www.verticeshq.com/jobs/search' };
  const rows = Array.from({ length: 52 }, (_, i) =>
    row(String(i), 'Intern ' + i, ['United States'], { category: i === 51 ? 'Small category' : 'Large category', publishedDate: i === 51 ? '2026-12-08' : '2026-12-01' }));
  const jobs = selectJobs(rows, config);
  const { readme } = render(config, jobs, 'verticeshq/us-internships', new Date('2026-12-08T12:00:00Z'));
  const [preview, categories] = readme.split('## Browse by category');
  const ids = text => [...text.matchAll(/jobId=([\w-]+)/g)].map(match => match[1]);
  assert.match(preview, /## Latest Jobs/);
  assert.deepEqual(ids(preview), jobs.slice(0, 50).map(job => job.id));
  assert.equal(ids(preview)[0], '51');
  assert.equal(new Set(ids(categories)).size, 52);
  assert.match(categories, /### Small category/);
  assert.match(preview, /Updated-every_3_hours-/);
  assert.doesNotMatch(readme, /Updated-hourly/);
});

test('India internship README displays the real timestamps of both source feeds', async () => {
  const config = { ...india('internship'), title: 'India internships', destination: 'https://www.verticeshq.com/internship-jobs' };
  const mock = mockFeeds({
    internship: { lastUpdated: '2026-12-28T11:00:02.510482113Z', jobs: [inRow('1', 'Software Intern', [['Pune', 'IN']])] },
    'entry-level': { lastUpdated: '2026-12-28T07:59:54Z', jobs: [inRow('2', 'SDE Internship', [['India', 'IN']])] },
  });
  try {
    const { rows, feeds } = await getBoardSource(config);
    assert.equal(rows.length, 2);
    const { readme } = render(config, selectJobs(rows, config), 'verticeshq/india-internships', new Date('2026-12-28T12:00:00Z'), feeds);
    assert.match(readme, /Feed last refreshed:\*\* Internships: 2026-12-28 11:00 UTC · Entry-level: 2026-12-28 07:59 UTC/);
  } finally { mock.restore(); }
});

test('single-source README uses source refresh timestamp, and missing or invalid timestamps are honestly labeled', async () => {
  const config = { ...us('entry-level'), title: 'US new-grad', destination: 'https://www.verticeshq.com/jobs/search' };
  for (const lastUpdated of ['2026-12-28T16:30:04+05:30', undefined, 'bad timestamp']) {
    const mock = mockFeeds({
      'entry-level?countryCode=US': { lastUpdated, jobs: [row('1', 'Engineer', ['United States'])] },
    });
    try {
      const { rows, feeds } = await getBoardSource(config);
      const { readme } = render(config, selectJobs(rows, config), 'verticeshq/us-new-grad-jobs', new Date('2026-12-28T12:00:00Z'), feeds);
      assert.ok(readme.includes(lastUpdated?.includes('+05:30') ? 'Entry-level: 2026-12-28 11:00 UTC' : 'Entry-level: unavailable'));
    } finally { mock.restore(); }
  }
});

test('latest job preview excludes undated and future-dated rows without removing them from categories', () => {
  const config = { ...us('internship'), title: 'US internships', destination: 'https://www.verticeshq.com/jobs/search' };
  const jobs = selectJobs([
    row('1', 'Intern', ['United States'], { publishedDate: '2026-12-29' }),
    row('2', 'Intern', ['United States'], { publishedDate: '2026-12-28' }),
    row('3', 'Intern', ['United States'], { publishedDate: null }),
  ], config);
  const { readme } = render(config, jobs, 'verticeshq/us-internships', new Date('2026-12-28T12:00:00Z'));
  const [preview, categories] = readme.split('## Browse by category');
  assert.match(preview, /jobId=2&/);
  assert.doesNotMatch(preview, /jobId=[13]&/);
  assert.equal((categories.match(/jobId=/g) ?? []).length, 3);
});
