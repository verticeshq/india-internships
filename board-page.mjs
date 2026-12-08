export const boards = [
  { slug: 'india-internships', label: 'India internships' },
  { slug: 'india-entry-level-jobs', label: 'India entry-level' },
  { slug: 'us-internships', label: 'US internships' },
  { slug: 'us-new-grad-jobs', label: 'US new-grad' },
];

export const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

const mcpServer = 'https://api.verticeshq.com/mcp';
const logoService = 'https://api.companyenrich.com/logo/';

function renderCard(job, url) {
  const initial = Array.from(job.company.trim())[0]?.toUpperCase() || 'V';
  const logo = job.logoDomain
    ? `<img data-company-logo src="${logoService}${encodeURIComponent(job.logoDomain)}" alt="" width="32" height="32" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : '';
  return `<li class="listing">
    <article>
      <div class="identity">
        <span class="initial" aria-hidden="true">${escapeHtml(initial)}${logo}</span>
        <div>
          ${job.company ? `<p class="company">${escapeHtml(job.company)}</p>` : ''}
          <h3><a class="job-link" href="${escapeHtml(url)}">${escapeHtml(job.title)}</a></h3>
        </div>
      </div>
      <div class="details">
        <span class="location">${escapeHtml(job.location)}</span>
        ${job.date ? `<time datetime="${escapeHtml(job.date)}">${escapeHtml(job.date)}</time>` : ''}
        <span class="arrow" aria-hidden="true">↗</span>
      </div>
    </article>
  </li>`;
}

export function renderBoardPage({
  config, jobs, repository, pageUrl, totalCount, olderCount, readmeUrl,
  homeUrl, browseUrl, resumeUrl, agentGuideUrl, jobUrl,
}) {
  const [, slug] = repository.split('/');
  const title = escapeHtml(config.title);
  const market = config.country === 'IN' ? 'India' : 'the US';
  const role = config.type === 'internship' ? 'Internships' : config.country === 'IN' ? 'Entry-level jobs' : 'New-grad jobs';
  const companies = new Set(jobs.map(job => job.company.trim().toLowerCase()).filter(Boolean)).size;
  const cards = jobs.map(job => renderCard(job, jobUrl(job))).join('\n');
  const nav = boards.map(board => `<a href="https://verticeshq.github.io/${board.slug}/"${board.slug === slug ? ' aria-current="page"' : ''}>${board.label}</a>`).join('\n');
  const count = new Intl.NumberFormat('en-US');
  const total = totalCount > jobs.length
    ? `Showing the latest ${count.format(jobs.length)} of ${count.format(totalCount)} openings`
    : `${jobs.length} ${jobs.length === 1 ? 'opening' : 'openings'}`;
  const olderLabel = olderCount
    ? `Browse ${count.format(olderCount)} older ${olderCount === 1 ? 'listing' : 'listings'} in the README`
    : 'View the README';
  const prompt = `Find ${role.toLowerCase()} in ${market}. Compare locations and experience requirements, and include Vertices links.`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} | Vertices</title>
  <meta name="description" content="Browse ${title} on the Vertices job board. Search listings by role, company, or location.">
  <link rel="canonical" href="${escapeHtml(pageUrl)}">
  <style>${styles}</style>
</head>
<body class="theme-${escapeHtml(slug)}" id="top">
  <a class="skip" href="#openings">Skip to openings</a>
  <header class="top wrap">
    <a class="brand" href="${escapeHtml(homeUrl)}"><img src="vertices-logo.svg" alt="Vertices" width="163" height="44"></a>
    <a class="repo-link" href="https://github.com/${escapeHtml(repository)}">GitHub <span aria-hidden="true">↗</span></a>
  </header>
  <main class="wrap">
    <section class="hero">
      <div class="intro">
        <h1>${role} <em>in ${market}.</em></h1>
        <div class="hero-actions">
          <a class="browse" href="#openings">Browse openings <span aria-hidden="true">↓</span></a>
          <a class="agent-jump" href="#connect-ai">Connect your AI <span aria-hidden="true">↓</span></a>
        </div>
      </div>
      <div class="summary">
        <div class="diagram" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="summary-inner">
          <span class="total-number">${jobs.length}</span>
          <span>${totalCount > jobs.length ? 'latest openings' : jobs.length === 1 ? 'opening' : 'openings'}${companies ? ` from ${companies} ${companies === 1 ? 'company' : 'companies'}` : ''}</span>
        </div>
      </div>
    </section>
    <nav class="boards" aria-label="Early-career job boards">${nav}</nav>
    <section aria-labelledby="openings" class="results">
      <div class="results-header">
        <div>
          <h2 id="openings" tabindex="-1">Open roles</h2>
          <p id="result-count" role="status">${total} · Refreshes every hour</p>
          <a class="readme-link" href="${escapeHtml(readmeUrl)}">${olderLabel} <span aria-hidden="true">↗</span></a>
        </div>
        ${jobs.length ? `<div class="search" hidden>
          <label for="query">${totalCount > jobs.length ? `Search the latest ${count.format(jobs.length)} openings` : 'Search openings'}</label>
          <div class="search-input">
            <input id="query" type="search" placeholder="Role, company, or location" autocomplete="off" aria-controls="listings">
            <button type="button" id="clear-search" hidden>Clear</button>
          </div>
        </div>` : ''}
      </div>
      <div class="empty" id="empty-results"${jobs.length ? ' hidden' : ''}>
        <p>${jobs.length ? 'No matches in these listings.' : 'No openings in the latest refresh.'}</p>
        <a class="readme-link" href="${escapeHtml(browseUrl)}">Search all jobs on Vertices <span aria-hidden="true">↗</span></a>
      </div>
      <ul id="listings" class="listings" role="list">${cards}</ul>
    </section>
    <section class="agent" id="connect-ai" aria-labelledby="agent-heading" tabindex="-1">
      <div class="agent-intro">
        <h2 id="agent-heading">Search with your AI assistant</h2>
        <p>In your assistant’s MCP settings, add the URL below as a Streamable HTTP server. You can search without signing in. Connect your account for personal tools such as saved jobs.</p>
        <a class="agent-guide" href="${escapeHtml(agentGuideUrl)}">Setup for your assistant <span aria-hidden="true">↗</span></a>
      </div>
      <div class="agent-examples">
        <div class="agent-example">
          <h3>MCP server URL</h3>
          <code id="mcp-server">${mcpServer}</code>
          <button type="button" data-copy="mcp-server" hidden>Copy URL</button>
        </div>
        <div class="agent-example">
          <h3>Try asking</h3>
          <p id="agent-prompt">${escapeHtml(prompt)}</p>
          <button type="button" data-copy="agent-prompt" hidden>Copy prompt</button>
        </div>
        <p id="copy-status" class="sr-only" role="status"></p>
      </div>
    </section>
  </main>
  <footer class="footer">
    <div class="wrap">
      <div class="footer-main">
        <a class="brand" href="${escapeHtml(homeUrl)}"><img src="vertices-logo-white.svg" alt="Vertices" width="163" height="44"></a>
        <nav class="footer-links" aria-label="Explore Vertices">
          <a href="${escapeHtml(browseUrl)}">Browse more jobs</a>
          <a href="${escapeHtml(resumeUrl)}">Free resume builder</a>
          <a href="#connect-ai">Connect your AI</a>
          <a href="https://github.com/${escapeHtml(repository)}">GitHub repository</a>
        </nav>
      </div>
      <div class="footer-bottom">
        <span>© Vertices Labs Private Limited</span>
        <nav class="footer-links" aria-label="Footer">
          <a href="https://www.verticeshq.com/privacy-policy">Privacy</a>
          <a href="https://www.verticeshq.com/terms-of-use">Terms</a>
          <a href="#top">Back to top <span aria-hidden="true">↑</span></a>
        </nav>
      </div>
    </div>
  </footer>
  <script>${clientScript}</script>
</body>
</html>
`;
}

const clientScript = `
const field = document.getElementById('query');
if (field) {
const clear = document.getElementById('clear-search');
const count = document.getElementById('result-count');
const empty = document.getElementById('empty-results');
const defaultStatus = count.textContent;
const listings = Array.from(document.querySelectorAll('.listing'), item => ({
  item, text: item.textContent.toLowerCase(),
}));

function filter() {
  const terms = field.value.toLowerCase().trim().split(/\\s+/).filter(Boolean);
  let visible = 0;
  for (const { item, text } of listings) {
    item.hidden = !terms.every(term => text.includes(term));
    if (!item.hidden) visible++;
  }
  clear.hidden = !field.value;
  empty.hidden = visible > 0;
  count.textContent = terms.length
    ? visible + (visible === 1 ? ' matching opening' : ' matching openings')
    : defaultStatus;
}

field.closest('.search').hidden = false;
field.addEventListener('input', filter);
clear.addEventListener('click', () => {
  field.value = '';
  filter();
  field.focus();
});
filter();
}

for (const logo of document.querySelectorAll('[data-company-logo]')) {
  const show = () => { if (logo.naturalWidth > 0) logo.classList.add('loaded'); };
  if (logo.complete) show();
  else logo.addEventListener('load', show, { once: true });
}

const copyStatus = document.getElementById('copy-status');
for (const button of document.querySelectorAll('[data-copy]')) {
  if (!navigator.clipboard?.writeText) continue;
  button.hidden = false;
  const label = button.textContent;
  button.addEventListener('click', async () => {
    const target = document.getElementById(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(target.textContent.trim());
      button.textContent = 'Copied';
      copyStatus.textContent = button.dataset.copy === 'mcp-server' ? 'Server URL copied.' : 'Prompt copied.';
    } catch {
      button.textContent = label;
      copyStatus.textContent = 'Copy unavailable. Select the text to copy it.';
      const range = document.createRange();
      range.selectNodeContents(target);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    }
  });
}
`;

const styles = `
:root{color-scheme:light;--paper:#f7f5ee;--ink:#191936;--muted:#52526b;--line:#dcd8cc;--canvas:#fffefa;--accent:#d8f87a;--soft:#eef7d1;font:16px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
*{box-sizing:border-box}
body{margin:0;color:var(--ink);background:var(--paper)}
.theme-india-entry-level-jobs{--paper:#fbf5ee;--ink:#342036;--accent:#ffbd91;--soft:#ffe9dd}
.theme-us-internships{--paper:#f0f7f8;--ink:#102d43;--accent:#99e8ff;--soft:#def6fc}
.theme-us-new-grad-jobs{--paper:#f8f3fa;--ink:#30204f;--accent:#dfc2ff;--soft:#efe2ff}
[hidden]{display:none!important}
a{color:inherit;text-decoration:none}
:focus-visible{outline:3px solid #6455ef;outline-offset:4px}
.wrap{width:min(72rem,calc(100% - 3.5rem));margin-inline:auto}
.skip{position:absolute;top:.5rem;left:.75rem;z-index:10;padding:.65rem .9rem;background:var(--ink);color:white;transform:translateY(-160%)}
.skip:focus{transform:none}
.top{display:flex;align-items:center;justify-content:space-between;min-height:5rem;gap:1rem}
.brand{display:inline-flex;align-items:center;flex-shrink:0}
.brand img{display:block;width:8.4rem;height:auto}
.repo-link{padding:.48rem .8rem;border:1px solid var(--line);border-radius:.5rem;font-size:.875rem;font-weight:650}
.repo-link:hover,.boards a:hover{border-color:var(--ink)}
.hero{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(15rem,1fr);min-height:22rem;border-radius:1.55rem;overflow:hidden;background:var(--ink);color:#fff}
.intro{display:flex;flex-direction:column;justify-content:center;align-items:flex-start;padding:clamp(2rem,5vw,4.25rem)}
h1{max-width:12ch;margin:0 0 2rem;font-size:clamp(2.65rem,6.2vw,5.8rem);line-height:.98;font-weight:750;letter-spacing:-.085em;overflow-wrap:normal}
h1 em{display:block;color:var(--accent);font-family:Georgia,serif;font-weight:400;letter-spacing:-.08em}
.browse{display:inline-flex;align-items:center;gap:1.25rem;border-radius:.45rem;padding:.75rem 1rem;background:var(--accent);color:var(--ink);font-size:.9rem;font-weight:750}
.browse:hover{background:white}
.hero-actions{display:flex;flex-wrap:wrap;align-items:center;gap:.9rem 1.15rem}
.agent-jump{color:white;font-size:.9rem;font-weight:700;text-decoration:underline;text-underline-offset:.27em}
.agent-jump:hover{color:var(--accent)}
.summary{position:relative;isolation:isolate;display:flex;align-items:flex-end;padding:2rem 2.3rem;background:var(--accent);color:var(--ink);overflow:hidden}
.summary-inner{display:flex;flex-direction:column;line-height:1.35;font-weight:650}
.total-number{font-size:clamp(3.1rem,6.5vw,6.25rem);font-weight:800;line-height:.96;letter-spacing:-.09em}
.diagram{position:absolute;inset:-3.5rem -4rem 2.3rem 0;z-index:-1;opacity:.23;transform:rotate(-12deg);pointer-events:none}
.diagram i{position:absolute;width:11rem;height:11rem;border:.18rem solid var(--ink);border-radius:1.6rem;transform:rotate(45deg)}
.diagram i:nth-child(1){top:0;right:2rem}
.diagram i:nth-child(2){top:5.25rem;right:2rem}
.diagram i:nth-child(3){top:2.625rem;right:7.25rem}
.boards{display:flex;flex-wrap:wrap;gap:.5rem;margin:1.35rem 0 0}
.boards a{padding:.48rem .83rem;border:1px solid var(--line);border-radius:2rem;font-size:.875rem;font-weight:650}
.boards [aria-current=page]{border-color:var(--ink);background:var(--ink);color:white}
.results{padding:2.7rem 0 1rem}
.results-header{display:flex;align-items:end;justify-content:space-between;gap:1rem 1.5rem;margin-bottom:1.2rem}
h2{margin:0;font-size:clamp(1.8rem,4vw,3rem);line-height:1.12;letter-spacing:-.07em}
#result-count{margin:.4rem 0 0;color:var(--muted);font-size:.9rem}
.readme-link{display:inline-block;margin-top:.45rem;font-size:.875rem;font-weight:650;text-decoration:underline;text-underline-offset:.22em}
.search{width:min(100%,25rem)}
.search label{display:block;margin-bottom:.34rem;font-size:.82rem;font-weight:700}
.search-input{display:flex;gap:.35rem}
input,button{font:inherit;color:inherit}
input{width:100%;min-width:0;padding:.67rem .8rem;border:1px solid #aaa7b8;border-radius:.55rem;background:var(--canvas)}
input::placeholder{color:#626277}
button{border:1px solid var(--line);border-radius:.55rem;background:var(--canvas);padding:.45rem .65rem;font-size:.875rem;font-weight:650;cursor:pointer}
button:hover{border-color:var(--ink)}
.listings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75rem;margin:0;padding:0;list-style:none}
.listing{position:relative;min-width:0;display:flex;border:1px solid var(--line);border-radius:.8rem;background:var(--canvas)}
.listing:hover,.listing:focus-within{border-color:var(--ink);background:#fff}
.listing article{padding:1.15rem 1.2rem;width:100%;overflow-wrap:anywhere}
.identity{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start;gap:.82rem}
.initial{position:relative;display:grid;place-items:center;width:2.65rem;height:2.65rem;overflow:hidden;border-radius:.55rem;background:var(--soft);font-size:1.17rem;font-weight:780}
.initial img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:.32rem;background:#fff;opacity:0}
.initial img.loaded{opacity:1}
.company{margin:0 0 .15rem;color:var(--muted);font-size:.81rem;font-weight:650}
.listing h3{margin:0;font-size:1.06rem;line-height:1.3;letter-spacing:-.02em}
.job-link::after{content:"";position:absolute;inset:0;border-radius:.8rem}
.job-link:focus-visible{outline:none}
.job-link:focus-visible::after{outline:3px solid #6455ef;outline-offset:2px}
.details{display:flex;align-items:center;flex-wrap:wrap;gap:.25rem .75rem;margin:.9rem 0 0 3.47rem;color:var(--muted);font-size:.8rem}
.arrow{margin-left:auto;color:var(--ink);font-size:1.12rem}
time{white-space:nowrap}
.empty{margin:0;padding:1.4rem;border:1px dashed #aaa7b8;border-radius:.7rem}
.empty p{margin:0}
.agent{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);gap:1.5rem 2.25rem;margin-top:2rem;padding:clamp(1.25rem,3vw,2.5rem);border:1px solid var(--line);border-radius:1rem;background:var(--soft)}
.agent h2{font-size:clamp(1.65rem,3vw,2.55rem)}
.agent-intro p{margin:.75rem 0 1rem;color:var(--muted);max-width:40ch}
.agent-guide{display:inline-block;font-size:.9rem;font-weight:750;text-decoration:underline;text-underline-offset:.24em}
.agent-examples{display:grid;gap:.6rem}
.agent-example{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.35rem .8rem;align-items:center;padding:.72rem .85rem;border:1px solid var(--line);border-radius:.62rem;background:var(--canvas)}
.agent-example h3{grid-column:1/-1;margin:0;font-size:.8rem;font-weight:750}
.agent-example p,.agent-example code{margin:0;font-size:.84rem;overflow-wrap:anywhere}
.agent-example button{white-space:nowrap}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
.footer{margin-top:2.6rem;padding:2.15rem 0 1.35rem;background:var(--ink);color:white;border-top:.3rem solid var(--accent)}
.footer-main,.footer-bottom{display:flex;align-items:center;justify-content:space-between;gap:1rem 1.5rem}
.footer-main{padding-bottom:1.45rem}
.footer-bottom{padding-top:1rem;border-top:1px solid #ffffff40;color:#eeedf4;font-size:.82rem}
.footer-links{display:flex;flex-wrap:wrap;gap:.55rem 1.15rem;font-size:.875rem}
.footer-links a:hover{color:var(--accent);text-decoration:underline;text-underline-offset:.2em}
.footer a:focus-visible{outline-color:var(--accent)}
@media(max-width:44rem){
  .wrap{width:calc(100% - 2rem)}
  .hero{grid-template-columns:minmax(0,1fr);min-height:0}
  .intro{padding:2.15rem 1.45rem}
  h1{margin-bottom:1.5rem}
  .summary{min-height:8.5rem;padding:1.3rem 1.45rem}
  .diagram{inset:-4rem -1rem 0 0}
  .results-header{align-items:flex-start;flex-direction:column}
  .listings,.agent{grid-template-columns:minmax(0,1fr)}
  .footer-main,.footer-bottom{flex-direction:column;align-items:flex-start}
  .footer{margin-top:1.8rem;padding-top:1.55rem}
}
`;
