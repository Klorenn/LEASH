const pagesApi = document.querySelector('meta[name="leash-api"]')?.content;
const targetDemoAgent = 'GACNLIA666W2XXSXOKNXXTY6JR7252QGFIQQ43SGNP6PBIEBLKJND355';
const appAssetPath = new URL('./assets/', import.meta.url).pathname;
const routeLocation = () => pagesApi
  ? new URL(location.hash.slice(1) || '/', location.origin)
  : location;
const assets = {
  logo: '4437977d5b985584', overview: 'b8e803afdc468628',
  agents: '1933995b75d10390', policies: '12ef7dd48a0f8573',
  payments: '5b1b1f128e6a15ed', demo: '6e0d0c9b11100554',
  settings: 'a9a3ca02e0c6d9d8', menu: '4a042610787e9d30',
  copy: 'b34e2b861ec84b07', next: '5ea501b5c4384dc0',
  pause: '977da75190012feb', add: '52a9513454a2738a', check: 'f108a2c13c26fd4c', external: 'd5c54ba7d167b1ba',
  good: '5cb2d088d8a291fd', bad: 'a938e4576b868038', pending: '5500e47feba2bfe9',
};
const routes = [
  ['/', 'Overview', 'overview'], ['/agents', 'Agents', 'agents'],
  ['/policies', 'Policies', 'policies'], ['/payments', 'Payments', 'payments'],
  ['/demo', 'Live Demo', 'demo'], ['/settings', 'Settings', 'settings'],
];
const providers = [
  ['Atlas Data API', 'GA3P…D9XQ', 'api.atlasdata.example'],
  ['Orbit Weather Feed', 'GBW2…K4LM', 'orbitwx.example'],
  ['QuickQuote LLM', 'GCQ4…M8AA', 'quickquote.example'],
  ['Shadow Scrape', 'GDQ8…R2ZT', 'not reviewed'],
];
const payments = [
  ['0142', 0, 8, '14:02', '', '3f9a…c21e', '8f21'],
  ['0141', 1, 12, '13:47', '', 'a81d…7b40', '592b'],
  ['0139', 3, 5, '13:31', 'Recipient not approved', '', '3b9d'],
  ['0140', 0, 35, '12:58', 'Daily limit exceeded', '', '7c03'],
  ['0138', 1, 4, '12:20', 'Price rule not met', '', 'ab48'],
  ['0137', 0, 8, '11:54', 'Proof already used (replay)', '', '65fa'],
].map(([id, provider, amount, time, reason, tx, request]) => ({
  id: 'pay_' + id, provider, amount, time, reason, tx, request: 'req_' + request,
  status: reason ? 'Rejected' : 'Executed',
}));
const agent = 'Atlas Research Agent';
const agentPath = '/agents/atlas-research';
const policyPath = '/policies/pol_01';
const account = 'CDLE…ASH4';
const owner = 'GBX7…Q2LM';
const policyDescription = 'This agent can spend up to 50 USDC a day, only to approved providers, and only while XLM stays within 10% of its reference price set by the owner.';
const policyRules = [
  ['Daily limit', '50.00 USDC'], ['Approved providers', '3'], ['Price rule', 'XLM drop ≤ 10% vs owner reference'],
  ['Max oracle age', '300 s'], ['Payment deadline', 'Within challenge expiry'],
];
const contracts = [['Smart account', account], ['RISC Zero verifier', 'CB7R…V3K1'], ['Reflector oracle', 'CCYO…FU6E'], ['Image ID', '0x91c2…7d04']];
const scenarios = [
  ['Valid payment', '8 USDC to Atlas Data API, an approved provider'],
  ['Unapproved provider', 'Pays Shadow Scrape, outside the allowlist'],
  ['Daily limit exceeded', '35 USDC with 20 USDC already spent'],
  ['Price rule not met', 'XLM 12.4% below the owner-set reference'],
  ['Proof replay', 'Resubmits a proof that was already used'],
];
const app = document.querySelector('#app');
let page;
let menuOpen = false;
let selectedScenario = 0;
let result = null;
let runTimer;
let noticeTimer;

const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const icon = name => `<span class="icon" aria-hidden="true"><img src="${appAssetPath}${assets[name]}.svg" alt=""></span>`;
const mono = value => `<span class="mono">${escape(value)}</span>`;
const status = (label, tone = 'good') => `<span class="pill ${tone}">${assets[tone] ? icon(tone) : ''}${label}</span>`;
const paymentStatus = payment => status(payment.status, payment.reason ? 'bad' : 'good');
const format = value => Number(value).toFixed(2);
const amount = value => `${format(value)} USDC`;
const link = (href, label) => `<a class="text-link" href="${href}">${label}</a>`;
const button = (label, action, style = '', glyph = '') => `<button type="button" class="${style}" data-action="${action}">${glyph ? icon(glyph) : ''}${label}</button>`;
const explorer = `<a class="text-link" href="https://stellar.expert/explorer/testnet" target="_blank" rel="noopener">Open in Stellar Expert ${icon('external')}</a>`;
const copy = value => `<button class="chip mono" data-copy="${escape(value)}" aria-label="Copy ${escape(value)}">${escape(value)}${icon('copy')}</button>`;
const panel = (title, body, extra = '') => `<section class="panel padded ${extra}"><h2>${title}</h2>${body}</section>`;
const pairs = rows => `<dl class="pairs">${rows.map(([key, value]) => `<div><dt>${escape(key)}</dt><dd>${mono(value)}</dd></div>`).join('')}</dl>`;
const heading = (title, subtitle, action = '', badge = '') => `<header class="heading"><div><h1>${title}</h1>${badge}<p>${subtitle}</p></div>${action}</header>`;
const split = (primary, secondary) => `<div class="split"><div class="stack">${primary}</div><div class="stack">${secondary}</div></div>`;
const json = value => `<pre>${escape(JSON.stringify(value, null, 2))}</pre>`;
const table = (headers, rows, summary = '') => `<section class="panel table-wrap">${summary ? `<h2 class="table-title">${summary}</h2>` : ''}
  <table><thead><tr>${headers.map(label => `<th scope="col">${label}</th>`).join('')}<th scope="col"><span class="sr-only">Details</span></th></tr></thead>
  <tbody>${rows.map(([href, ...cells]) => `<tr>${cells.map(cell => `<td>${cell}</td>`).join('')}<td>${href ? `<a class="row-link" href="${href}" aria-label="View details">${icon('next')}</a>` : ''}</td></tr>`).join('')}</tbody></table></section>`;
const item = (label, detail, time = '') => `<div class="item">${label}<small class="mono">${time ? `<span class="mobile-only">${time} · </span>` : ''}${escape(detail)}</small></div>`;

function nav() {
  return `<nav aria-label="Main navigation">${routes.map(([href, label, glyph]) => {
    const active = href === page.section;
    return `<a href="${href}" ${active ? 'aria-current="page"' : ''}>${icon(glyph)}${label}</a>`;
  }).join('')}</nav>`;
}

function shell(content) {
  const logo = `<a class="brand" href="/">${icon('logo')}Leash</a>`;
  const menu = `<button class="menu-button" data-action="menu" aria-expanded="${menuOpen}" aria-controls="site-navigation" aria-label="Toggle navigation">${icon('menu')}</button>`;
  return `<aside id="site-navigation" class="sidebar ${menuOpen ? 'is-open' : ''}">${logo}${nav()}
    <div class="mobile-menu">${select('Language', 'lang', ['English'])}${select('Theme', 'theme', ['Dark'])}${pairs([['Owner', chainSnapshot?.config.owner || owner]])}${status('Stellar Testnet · read-only demo mode', 'pending')}</div>
    <div class="demo-note panel">${status('Stellar Testnet', 'pending')}${liveMode === 'testnet' ? '<p>Stellar Testnet</p><small>Contract data from Stellar RPC.</small>' : '<p>Read-only demo mode</p><small>Wallet connection is unavailable in example mode.</small>'}</div>
  </aside>
  <div class="workspace ${page.section === '/demo' ? 'demo-page' : ''}">
    <header class="topbar"><div class="mobile-brand">${logo}</div><small class="breadcrumb">Leash / ${page.label}${page.detail ? ' / ' + page.detail : ''}</small>
    <div class="owner"><small>Owner</small>${copy(chainSnapshot?.config.owner || owner)}</div><span class="mobile-testnet">${status('Testnet', 'pending')}</span>${menu}</header>
    <main id="main">${content}</main>
  </div>`;
}

function metrics(cards) {
  return `<div class="metrics">${cards.map(([label, value, hint, progress]) => `<section class="panel metric">
    <small>${label}</small><strong class="mono">${value}</strong>${progress ? '<progress value="20" max="50" aria-label="Daily spending"></progress>' : ''}<small>${hint}</small>
  </section>`).join('')}</div>`;
}

function activity(list = payments.slice(0, 5)) {
  return `<section class="panel activity"><header><h2>Recent activity</h2>${link('/payments', 'View all payments')}</header>
    ${list.map(payment => {
      const [name, address] = providers[payment.provider];
      return `<a class="activity-row" href="/payments/${payment.id}">${paymentStatus(payment)}${item(name, address, payment.time)}
        <span class="activity-amount mono">${amount(payment.amount)}</span><small class="mono">${payment.time}</small>${icon('next')}</a>`;
    }).join('')}</section>`;
}

const skeletonLines = (...widths) => widths.map(width => `<span class="skeleton" style="--skeleton-width:${width}px" aria-hidden="true"></span>`).join('');

function overviewLoading(title) {
  const hero = panel('<span class="sr-only">Agent summary</span>', skeletonLines(96, 320, 200, 220), 'skeleton-hero');
  const agentCard = panel('<span class="sr-only">Agent</span>', skeletonLines(120, 300, 300, 300, 300, 160), 'agent-card');
  const cards = '<div class="metrics">' + Array.from({ length: 4 }, () =>
    '<section class="panel metric">' + skeletonLines(72, 160, 120) + '</section>').join('') + '</div>';
  const rows = Array.from({ length: 5 }, () => `<div class="activity-row">${skeletonLines(80, 140, 64, 48, 16)}</div>`).join('');
  return title + `<div class="stack" role="status" aria-label="Loading overview">${split(hero, agentCard)}${cards}${split(
    `<section class="panel activity"><header><h2>Recent activity</h2></header>${rows}</section>`,
    panel('<span class="sr-only">Policy</span>', skeletonLines(160, 300, 260, 300, 300, 300)))}</div>`;
}

function overview() {
  const pause = button('Pause agent', 'owner-required', 'danger', 'pause');
  const title = heading('Overview', 'Demo data on Stellar Testnet · <span class="desktop-only">updated </span>14:02 UTC', pause);
  if (page.query.get('state') === 'loading') return overviewLoading(title);
  return `${title}
    <div class="split overview-top">
      <section class="panel hero"><img class="hero-mark" src="${appAssetPath}4437977d5b985584.svg" alt="">${status('Agent active')}<h2>${agent} is on a Leash</h2><p>No valid proof, no payment.</p>
        <div class="hero-spend mono"><strong>20.00</strong> / 50.00 USDC today</div>
        <progress value="20" max="50" aria-label="Daily spending"></progress>
        <small>Resets in 9 h 58 m · 3 providers approved<span class="desktop-only"> · Last proof 14:02 UTC</span></small>
      </section>
      ${panel('Agent', status('Active') + pairs([['Agent', 'GAGT…7KQD'], ['Smart account', account], ['Delegated auth', 'Granted · until Dec 31'], ['Active policy', 'v3 · 0x7c1e…a93b'], ['Balance', '480.00 USDC']]) + link(agentPath, 'View agent'), 'agent-card')}
    </div>
    ${metrics([
      ['<span class="desktop-only">Smart account balance</span><span class="mobile-only">Balance</span>', '480.00<span class="desktop-only"> USDC</span>', '<span class="desktop-only">USDC on Stellar Testnet</span><span class="mobile-only">USDC</span>'],
      ['Spent today', '20.00<span class="desktop-only"> USDC</span>', 'of 50.00 USDC<span class="desktop-only"> daily limit</span>', true],
      ['Approved<span class="desktop-only"> today</span>', '2', '<span class="desktop-only">20.00 USDC executed on-chain</span><span class="mobile-only">today</span>'],
      ['Rejected<span class="desktop-only"> today</span>', '4', '<span class="desktop-only">Blocked before any funds moved</span><span class="mobile-only">blocked on-chain</span>'],
    ])}
    <div class="mobile-only mobile-pause">${pause}</div>
    ${split(activity(), panel('Policy in plain words', `<p class="desktop-only">${policyDescription}</p><p class="mobile-only">Up to 50 USDC a day, only to approved providers, while XLM stays within 10% of the owner-set reference.</p><div class="desktop-only">${pairs(policyRules)}${link(policyPath, 'View policy')}</div>`))}
  `;
}

const paymentRows = list => list.map(p => [
  '/payments/' + p.id, paymentStatus(p), item(...providers[p.provider]), mono(amount(p.amount)),
  p.reason || '—', p.tx ? copy(p.tx) : '—', mono(p.time + ' UTC'),
]);
const paymentColumns = ['Status', 'Provider', 'Amount', 'Rejection reason', 'Transaction', 'Time'];
const select = (label, name, options) => `<label>${label}<select name="${name}">${options.map(
  option => `<option value="${escape(option)}">${escape(option)}</option>`,
).join('')}</select></label>`;
const input = (label, name, value = '', attributes = '', hint = '') => `<label>${label}<input name="${name}" value="${escape(value)}" ${attributes}>${hint ? `<small>${hint}</small>` : ''}</label>`;

function matchingPayments(form) {
  const data = new FormData(form);
  const search = data.get('search').trim().toLowerCase();
  return payments.filter(p =>
    (data.get('status') === 'All statuses' || p.status === data.get('status')) &&
    (data.get('provider') === 'All providers' || providers[p.provider][0] === data.get('provider')) &&
    (data.get('date') !== 'Earlier dates') &&
    (data.get('amount') === 'Any amount' || (p.amount < 10) === (data.get('amount') === 'Under 10 USDC')) &&
    (data.get('reason') === 'Any reason' || p.reason === data.get('reason')) &&
    [p.id, p.request, p.tx].some(value => value.toLowerCase().includes(search)));
}

function paymentResults(list) {
  const executed = list.filter(p => !p.reason);
  const summary = list.length ? `${list.length} payments · ${executed.length} executed · ${list.length - executed.length} rejected · ${amount(executed.reduce((sum, p) => sum + p.amount, 0))} moved` : '0 payments · 0.00 USDC moved';
  if (!list.length) {
    return `<section class="panel"><h2 class="table-title">${summary}</h2><div class="empty">
      <img src="${appAssetPath}ec69542e057aa236.jpg" alt=""><h2>No payments yet</h2>
      <p>When your agent proposes a payment, it appears here with its proof and the on-chain outcome.</p>
      <a class="button primary" href="/demo">Run a demo scenario</a>${button('Clear filters', 'clear-filters', 'quiet')}
    </div></section>`;
  }
  return table(paymentColumns, paymentRows(list), summary) + `<p class="footnote">Showing 1–${list.length} of ${list.length} · demo data</p>`;
}

function paymentsPage() {
  return heading('Payments', 'Every payment the agent proposed, with the reason it was executed or blocked', button('Export CSV', 'export')) +
    `<form id="filters" class="filters">
    ${select('Status', 'status', ['All statuses', 'Executed', 'Rejected'])}
    ${select('Provider', 'provider', ['All providers', ...providers.map(p => p[0])])}
    ${select('Date', 'date', ['Today · Dec 10, 2026', 'All dates', 'Earlier dates'])}
    ${select('Amount', 'amount', ['Any amount', 'Under 10 USDC', '10 USDC or more'])}
    ${select('Rejection reason', 'reason', ['Any reason', ...payments.filter(p => p.reason).map(p => p.reason)])}
    ${input('Transaction hash', 'search', '', 'type="search" placeholder="Search hash or request ID"')}
    </form><div id="payment-results">${page.query.get('state') === 'loading'
      ? table(paymentColumns, Array.from({ length: 6 }, () => ['', ...[80, 140, 64, 120, 120, 64].map(width => skeletonLines(width))])) +
        '<p class="footnote" role="status">Loading demo payments…</p>'
      : paymentResults(page.query.get('state') === 'empty' ? [] : payments)}</div>`;
}

function paymentDetail(payment) {
  const [provider, address] = providers[payment.provider];
  const rejected = Boolean(payment.reason);
  const checks = [
    ['Approved provider', provider, payment.provider === 3],
    ['Daily limit', payment.amount > 30 ? '55 / 50 USDC' : '20 / 50 USDC', payment.amount > 30],
    ['Price condition', payment.id === 'pay_0138' ? '12.4% > 10%' : '−2.97% ≤ 10%', payment.id === 'pay_0138'],
    ['RISC Zero proof', rejected ? 'Not verified' : 'Valid'],
    ['Nonce and expiry', rejected ? '—' : '#18 · 4 m 52 s left', payment.id === 'pay_0137'],
    ['Contract verification', rejected ? 'Blocked' : 'Confirmed'],
  ];
  const reason = payment.amount > 30
    ? 'Spent today was 20.00 USDC. This 35.00 USDC request would reach 55.00 USDC, above the 50.00 USDC limit.'
    : payment.reason + '.';
  const intent = {
    request_id: payment.request, network: 'stellar:testnet', smart_account: account, agent: 'GAGT…7KQD',
    asset: 'USDC:GBBD…LA5', recipient: address, amount: payment.amount.toFixed(7),
    x402_challenge_id: 'x402_ch_3b9d…', policy_hash: '0x7c1e…a93b', policy_version: 3,
    spending_window: '2026-12-10', spent_before: payment.id === 'pay_0142' ? '12.0000000' : '20.0000000',
    oracle_price: '0.4182', oracle_timestamp: '2026-12-10T14:01:52Z', oracle_reference: '0.4310 (owner reference)',
    nonce: 18, expires_at: '2026-12-10T14:07:00Z',
  };
  const mobileIntent = [
    ['request_id', intent.request_id], ['recipient', address], ['amount', intent.amount + ' USDC'],
    ['policy', '0x7c1e…a93b · v3'], ['spent_before', intent.spent_before],
    ['oracle_price', '0.4182 @ 14:01:52Z'], ['nonce', intent.nonce], ['expires_at', '14:07:00Z'],
  ];
  return heading(amount(payment.amount) + ' → ' + provider, `${payment.id} · request ${payment.request} · Dec 10, 2026 ${payment.time} UTC`, '', paymentStatus(payment)) +
    '<div class="payment-detail">' + split(panel(rejected ? 'Why it was blocked' : 'Why it was approved', `<ul class="checks">${checks.map(([label, value, failed], index) => `<li><span>${failed ? '<span class="error">×</span>' : (!rejected || index < 3) ? icon('check') : '<span class="muted">–</span>'} ${label}</span><small class="mono ${failed ? 'error' : ''}">${escape(value)}</small></li>`).join('')}</ul>`, 'verification-panel') +
      panel('PaymentIntent', '<div class="desktop-only"><small>Example data</small>' + json(intent) + button('Copy JSON', 'copy-intent', 'quiet') + '</div><div class="mobile-only">' + pairs(mobileIntent) + '</div>', 'intent-card'),
    (rejected ? panel('Block reason', `<p class="error mono">${payment.reason.split(' (')[0].toUpperCase().replaceAll(' ', '_')}</p><p>${reason} No funds moved.</p>`) : '') +
      panel('Proof', pairs([['Proof ID', rejected ? '—' : 'rz_0x4be1…09af'], ['Image ID', '0x91c2…7d04'],
        ['Journal hash', rejected ? '—' : '0xa0d4…66e2'], ['Receipt', rejected ? 'Not verified' : 'Groth16 · BN254'],
        ['Verified at', rejected ? '—' : payment.time + ':07 UTC']])) +
      panel('Transaction', pairs([['Transaction hash', payment.tx || '—'], ['Ledger', rejected ? '—' : '1,482,331'], ['Fee', rejected ? '—' : '0.0041 XLM']]) + (payment.tx ? explorer : '')) +
      (rejected ? '' : panel('Public journal', '<small>Example data</small>' + json({ policy_hash: '0x7c1e…a93b', recipient: address, amount: intent.amount }), 'desktop-only'))) + '</div>';
}

function agentsPage() {
  return heading('Agents', 'Agents that can propose payments through your Leash smart account', button('Add agent', 'owner-required', 'primary', 'add')) +
    table(['Agent', 'Status', 'Smart account', 'Spent today (USDC)', 'Last activity'], [
      [agentPath, item(agent, 'GAGT…7KQD'), status('Active'), copy(account), mono('20.00 / 50.00'), mono('14:02 UTC')],
      [agentPath + '-old', item(agent + ' (old key)', 'GCK2…9PWE'), status('Revoked', 'bad'), copy(account), mono('0.00 / 50.00'), mono('Dec 08, 2026')],
    ]) + '<p class="footnote">MVP: one active agent per smart account. Revoked keys stay listed for audit.</p>';
}

const policyColumns = ['Policy', 'Version', 'Policy hash', 'Agent', 'Status', 'Updated'];
const policyRows = [
  [policyPath, item('Data purchasing', 'pol_01 · 50 USDC/day · 3 providers'), mono('v3'), mono('0x7c1e…a93b'), agent, status('Active'), 'Dec 10, 2026'],
  [policyPath + '?version=2', item('Data purchasing', 'pol_01 · 40 USDC/day · 2 providers'), mono('v2'), mono('0x2d90…4f17'), agent, status('Superseded', 'neutral'), 'Dec 05, 2026'],
  ['/policies/pol_02', item('Weather feeds only', 'pol_02 · 10 USDC/day · 1 provider'), mono('v1'), mono('0xb4c8…0e21'), 'Not assigned', status('Draft', 'pending'), 'Dec 10, 2026'],
];

function agentDetail(revoked) {
  const tabs = ['Overview', 'Policies', 'Payments', 'Proofs'];
  const tab = page.query.get('tab') || 'overview';
  const tabsBar = `<nav class="tabs" aria-label="Agent details">${tabs.map(label => {
    const key = label.toLowerCase();
    return `<a href="${routeLocation().pathname}?tab=${key}" ${tab === key ? 'aria-current="page"' : ''}>${label}</a>`;
  }).join('')}</nav>`;
  const actions = revoked ? '' : '<div class="actions">' + button('Pause agent', 'owner-required', '', 'pause') + button('Revoke agent', 'owner-required', 'danger') + '</div>';
  const views = {
    overview: () => panel('Control path', '<div class="control-path"><div>Agent proposal</div><div>RISC Zero proof</div><div>Smart account</div></div><p>The agent can only propose. Funds move after a valid RISC Zero proof and the smart account’s on-chain checks.</p>') +
      metrics([['Balance', '480.00 USDC', 'Smart account'], ['Spent today', revoked ? '0.00 USDC' : '20.00 USDC', 'of 50.00 USDC'], ['Approved today', revoked ? '0' : '2', 'Executed'], ['Rejected today', revoked ? '0' : '4', 'Blocked']]) +
      split(activity(revoked ? [] : payments.slice(0, 4)), panel('Active policy', revoked ? '<p>No active policy</p>' : pairs(policyRules) + link(policyPath, 'View policy'))),
    policies: () => table(policyColumns, revoked ? [] : policyRows.slice(0, 1)),
    payments: () => table(paymentColumns, revoked ? [] : paymentRows(payments)),
    proofs: () => table(['Status', 'Proof', 'Request', 'Policy', 'Time'], revoked ? [] : payments.map(p => [
      '/payments/' + p.id, status(p.reason ? 'Rejected' : 'Verified', p.reason ? 'bad' : 'good'),
      mono(p.reason ? '—' : 'rz_0x4be1…09af'), mono(p.request), 'v3', mono(p.time + ' UTC'),
    ])),
  };
  return heading(agent + (revoked ? ' (old key)' : ''), `${revoked ? 'GCK2…9PWE' : 'GAGT…7KQD'} · delegated to smart account ${account}`, actions, status(revoked ? 'Revoked' : 'Active', revoked ? 'bad' : 'good')) +
    tabsBar + (Object.hasOwn(views, tab) ? views[tab]() : views.overview());
}

function policiesPage() {
  const saved = getDraft();
  const rows = saved ? [...policyRows, ['/policies/local-draft', item('Local policy draft', 'Draft saved in this browser'), '—', '—', 'Not assigned', status('Draft', 'pending'), 'Local']] : policyRows;
  return heading('Policies', 'Rules the smart account enforces before any payment. Only one version is active per agent.',
    '<a class="button primary" href="/policies/new">New policy</a>') + table(policyColumns, rows);
}

function getDraft() {
  try { return JSON.parse(localStorage.getItem('leash-policy-draft')); }
  catch { return null; }
}

function policyBuilder() {
  const draft = getDraft() || { limit: '50.00', drop: '10', maxAge: '300', extra: '', allowed: [0, 1, 2] };
  const providerList = providers.map(([name, address, host], index) => `<label class="switch-row">${item(name, address + ' · ' + host)}
    <input class="switch" type="checkbox" name="allowed" value="${index}" ${draft.allowed.includes(index) ? 'checked' : ''}></label>`).join('');
  return heading('New policy', 'Set the perimeter. The smart account will reject anything outside it.') + `<form id="policy-form">${split(
    panel('Spending', '<div class="fields">' + input('Daily limit', 'limit', draft.limit, 'type="number" step="0.01" min="0.01" required', 'Resets every 24 h at 00:00 UTC') + select('Allowed asset', 'asset', ['USDC · Stellar Testnet']) + '</div>') +
    panel('Approved providers', providerList + input('Add provider address', 'extra', draft.extra, 'placeholder="G…" pattern="G[A-Z2-7]{55}"', 'Stellar account that receives x402 payments')) +
    panel('Price rule · Reflector oracle', '<div class="fields">' +
      select('Oracle asset', 'oracle', ['XLM / USD']) + input('Max price drop (%)', 'drop', draft.drop, 'type="number" min="0" max="100" required', 'Blocks payments if XLM falls more than this') +
      select('Reference price', 'reference', ['Owner-set reference price']) + input('Max oracle age (s)', 'maxAge', draft.maxAge, 'type="number" min="1" required', 'Older prices are rejected') +
      '</div><small>The agent can never supply its own reference price. Oracle: Reflector · CCYO…FU6E (testnet).</small>') +
    panel('Validity', '<p>The active policy remains in effect until the owner replaces it. Each payment deadline must fit within its x402 challenge expiry.</p>'),
    panel('Summary', '<div id="policy-summary"></div><small>Publishing needs an on-chain signature from owner GBX7…Q2LM. The current version stays active until then.</small><div class="stack compact">' +
      button('Sign and publish policy', 'owner-required', 'primary') + '<button type="submit" class="quiet">Save draft</button></div>'))}</form>`;
}

function draftFrom(form) {
  const data = new FormData(form);
  return { limit: data.get('limit'), drop: data.get('drop'), maxAge: data.get('maxAge'),
    extra: data.get('extra'), allowed: data.getAll('allowed').map(Number) };
}

function updatePolicy(form) {
  const draft = draftFrom(form);
  const count = draft.allowed.length + Number(Boolean(draft.extra));
  document.querySelector('#policy-summary').innerHTML = `<p>This agent can spend up to ${format(draft.limit)} USDC a day, only to ${count} approved providers, and only while XLM stays within ${escape(draft.drop)}% of its reference price set by the owner.</p>` +
    pairs([['Daily limit', amount(draft.limit)], ['Asset', 'USDC'], ['Providers', count + ' approved'], ['Price rule', 'XLM drop ≤ ' + draft.drop + '% · owner reference'],
      ['Oracle max age', draft.maxAge + ' s'], ['Payment deadline', 'Within challenge expiry'], ['New version', 'v4 · hash computed on sign']]);
}

function policyDetail(id) {
  const local = id === 'local-draft';
  const weather = id === 'pol_02';
  const older = page.query.get('version') === '2';
  const draft = local && getDraft();
  const title = local ? 'Local policy draft' : weather ? 'Weather feeds only' : 'Data purchasing';
  const limit = draft?.limit ?? (weather ? 10 : older ? 40 : 50);
  const version = weather ? 'v1' : older ? 'v2' : 'v3';
  const rules = [['Daily limit', amount(limit)], ['Approved providers', draft ? String(draft.allowed.length + Number(Boolean(draft.extra))) : weather ? '1' : older ? '2' : '3'], ...policyRules.slice(2)];
  if (draft) rules.splice(2, 3, ['Price rule', 'XLM drop ≤ ' + draft.drop + '%'], ['Max oracle age', draft.maxAge + ' s'], ['Payment deadline', 'Within challenge expiry']);
  return heading(title, `${id} · ${weather || local ? 'Not assigned' : 'applies to ' + agent}`,
    '<a class="button primary" href="/policies/new">' + (local ? 'Edit draft' : 'Create new version') + '</a>',
    local || weather ? status('Draft', 'pending') : older ? status('Superseded', 'neutral') : status('Active')) +
    split(panel('Configured rules', pairs(rules)) + panel('Technical view', '<small>Example data</small>' + json({ id, version, asset: 'USDC', dailyLimit: format(limit), ...(draft || {}) })),
      panel('Summary', '<p>' + (local || weather || older ? `Daily spending limit of ${amount(limit)} on Stellar Testnet.` : policyDescription) + '</p>') +
      panel('Applies to', weather || local ? '<p>Not assigned</p>' : link(agentPath, agent)) +
      (weather || local ? '' : panel('Version history', '<p>' + link(policyPath, 'v3 · Active') + '</p>' + link(policyPath + '?version=2', 'v2 · Superseded'))));
}

function demoProgress() {
  const labels = ['Agent request', 'Policy evaluation', 'ZK proof', 'On-chain verification', 'Payment'];
  const scenario = scenarios[selectedScenario];
  const run = result?.scenario === selectedScenario ? result : null;
  const stop = selectedScenario === 4 ? 3 : selectedScenario ? 1 : 4;
  const details = ['x402 demo request', run && stop === 1 ? scenario[0] : 'Policy v3 evaluated', 'Example proof', 'Simulated verification', 'Simulated payment'];
  const count = run?.running ? 2 : run ? stop + 1 : 0;
  return split(panel('Scenario ' + String(selectedScenario + 1).padStart(2, '0') + ' · ' + scenario[0],
    `<div class="steps">${labels.map((label, index) => {
      const blocked = run && !run.running && selectedScenario && index === stop;
      const tone = blocked ? 'bad' : index < count ? 'good' : 'neutral';
      return `<div>${status(blocked ? '×' : index < count ? '✓' : '◷', tone)}<p>${label}</p><small class="mono">${index < count ? details[index] : 'Waiting'}</small></div>`;
    }).join('')}</div><small>Local simulation · no transactions submitted</small>`, 'demo-progress'),
    panel('Outcome', run ? status(run.running ? 'Running' : selectedScenario ? 'Blocked · simulated' : 'Executed · simulated', run.running ? 'pending' : selectedScenario ? 'bad' : 'good') : '<p>Select and run a scenario.</p>')) +
    split(panel('Event log', '<pre role="log">' + (run ? ['INFO  Scenario started', 'OK    x402 example request created',
      ...(run.running ? ['RUN   Evaluating scenario'] : [selectedScenario ? 'BLOCK ' + scenario[0] : 'OK    Example payment completed', 'INFO  Local simulation finished'])].join('\n') : 'Waiting for a scenario…') + '</pre>'),
      panel('Contracts on Testnet', pairs(contracts) + '<a class="text-link" href="https://stellar.expert/explorer/testnet" target="_blank" rel="noopener">Open in Stellar Expert ' + icon('external') + '</a>'));
}

function demoPage() {
  return heading('Live demo', 'Run example payment scenarios with local simulation.', button('Run scenario', 'run', 'primary', 'demo'), status('Stellar Testnet', 'pending')) +
    `<div class="scenarios">${scenarios.map(([name, text], index) => `<button class="panel scenario" data-scenario="${index}" aria-pressed="${selectedScenario === index}"><small class="mono">0${index + 1}</small><strong>${name}</strong><small>${text}</small>${status(index ? 'Expected: blocked' : 'Expected: executed', index ? 'bad' : 'good')}</button>`).join('')}</div><div id="demo-progress">${demoProgress()}</div>`;
}

function settings() {
  let stored = 'https://soroban-testnet.stellar.org';
  try { stored = localStorage.getItem('leash-rpc') || stored; }
  catch { /* Use the default in browsers with storage disabled. */ }
  return `${heading('Settings', 'Network, contracts and owner controls', '<button class="primary" type="submit" form="settings-form">Save changes</button>')}
  <form id="settings-form">${split(
    panel('Network and RPC', '<div class="fields">' + select('Network', 'network', ['Stellar Testnet']) + select('Explorer', 'explorer', ['Stellar Expert · testnet']) + '</div><div class="rpc-field">' + input('Soroban RPC URL', 'rpc', stored, 'type="url" required', 'Used for simulation and contract calls') + '</div>') +
    panel('Connected wallet', pairs([['Mode', 'Read-only demo mode'], ['Wallet', 'Not connected']]) + '<p>Wallet connection is not live yet. Leash shows read-only data and never simulates a secure session.</p>' + button('Connect wallet', 'owner-required')) +
    panel('Owner and delegates', pairs([['Owner', owner], ['Delegate', 'GAGT…7KQD'], ['Delegated auth', 'Granted · until Dec 31']]) + '<p>Owner signature for policy updates</p><small>Every new policy version must be signed by the owner on-chain.</small>') +
    panel('Admin controls', '<p>Owner-only actions. Each one needs an on-chain signature from GBX7…Q2LM.</p>' + [
      ['Pause agent', 'Stops new payments immediately. Proofs in flight are rejected.'],
      ['Revoke agent', 'Removes delegated auth from GAGT…7KQD. Cannot be undone.'],
      ['Transfer ownership', 'Moves owner rights of the smart account to a new address.'],
    ].map(([label, description]) => `<div class="admin-row"><div><strong>${label}</strong><small>${description}</small></div>${button(label, 'owner-required', 'danger')}</div>`).join(''), 'admin'),
    panel('Contract addresses', pairs([...contracts.slice(0, 3), ['USDC (SAC)', 'CBIE…MU7Q']]) + explorer) + panel('Deployed version', pairs([['Network', 'Stellar Testnet'], ['Dataset', 'Example data']])) +
    panel('Appearance', select('Language', 'language', ['English']) + select('Theme', 'theme', ['Dark'])))}</form>`;
}

function notFound() {
  return heading('Page not found', 'This page or example record is unavailable.', '<a class="button" href="/">Back to Overview</a>');
}

let liveMode = null;
let ownerWrites = false;
let chainSnapshot;
let chainError;
let chainRequest = 0;
let walletAddress = '';
let ownerBusy = false;
let registeringAgent = false;
let paymentPreparation = null;
let preparingPayment = false;
let submittingPayment = false;
let paymentTransaction = null;
let preparationError = '';

async function apiRequest(path, body) {
  const response = await fetch((pagesApi || '') + '/api/' + path, {
    cache: 'no-store',
    signal: AbortSignal.timeout(pagesApi ? 60_000 : 25_000),
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Testnet request failed');
  return result;
}

async function refreshChain() {
  const requestId = ++chainRequest;
  chainError = '';
  const loadingTimer = setTimeout(() => {
    if (requestId === chainRequest && !chainSnapshot) {
      chainError = 'The Testnet dashboard is taking longer than expected. Check your connection and retry.';
      render();
    }
  }, 12_000);
  try {
    let mode = liveMode;
    if (mode === null) {
      const response = await apiRequest('mode');
      mode = response.mode;
      if (requestId === chainRequest) {
        liveMode = mode;
        ownerWrites = !pagesApi && response.ownerWrites === true;
      }
    }
    if (mode === 'testnet') {
      const snapshot = await apiRequest('snapshot');
      if (requestId === chainRequest) {
        chainSnapshot = snapshot;
        chainError = '';
      }
    }
  } catch (error) {
    if (requestId === chainRequest) {
      chainSnapshot = null;
      chainError = error instanceof Error ? error.message : 'Could not load Stellar Testnet';
    }
  } finally {
    clearTimeout(loadingTimer);
  }
  if (requestId === chainRequest) render();
}

const truncate = value => value ? value.slice(0, 4) + '…' + value.slice(-4) : '—';
function chainUsdc(value) {
  if (value == null) return 'Unavailable';
  const units = BigInt(value);
  const whole = units / 10000000n;
  const fraction = (units % 10000000n).toString().padStart(7, '0').replace(/0+$/, '').padEnd(2, '0');
  return whole + '.' + fraction;
}

const chainLink = (kind, id) => {
  const valid = kind === 'tx' ? /^[a-f0-9]{64}$/.test(id) : /^[CG][A-Z2-7]{55}$/.test(id);
  if (!valid) return '—';
  return `<a class="text-link" href="https://stellar.expert/explorer/testnet/${kind}/${id}" target="_blank" rel="noopener">${truncate(id)} ${icon('external')}</a>`;
};

function chainAdmin(action, label, style = '') {
  return ownerWrites ? button(label, 'chain-' + action, style) : '';
}

function livePayments(snapshot) {
  if (!snapshot.payments) return panel('Payment history', '<p>Stellar RPC event history is unavailable.</p>');
  if (!snapshot.payments.length) return panel('Payment history', '<p>No confirmed payments in the recent ledger window.</p>');
  const rows = snapshot.payments.map(p => [
    '/payments/' + encodeURIComponent(p.id), status('Executed'), mono(p.recipient),
    mono(chainUsdc(p.amount) + ' USDC'), chainLink('tx', p.hash), mono(p.ledger), escape(p.time),
  ]);
  return table(['Status', 'Recipient', 'Amount', 'Transaction', 'Ledger', 'Time'], rows) +
    '<p class="footnote">Confirmed events from Stellar RPC. ' + (snapshot.paymentHistoryComplete ? '' : 'Results reached the page limit. ') + 'Rejected attempts need transaction or runner evidence.</p>';
}

function liveContent(section, id) {
  const snapshot = chainSnapshot;
  const refresh = button('Refresh Testnet', 'refresh-chain');
  if (chainError) return heading(page.label, 'Stellar Testnet', refresh) + panel('Testnet unavailable', '<p>' + escape(chainError) + '</p>');
  if (!snapshot) return '<p role="status">Reading Stellar Testnet…</p>';
  const { config, policy, ledger, contractId } = snapshot;
  const rules = policy.rules;
  const agentStatus = config.agent_revoked ? status('Revoked', 'bad') : config.paused ? status('Paused', 'pending') : status('Active');
  const admin = config.agent_revoked ? '' : chainAdmin(config.paused ? 'resume' : 'pause', config.paused ? 'Resume agent' : 'Pause agent', 'danger');
  const statusLine = 'Stellar Testnet · ledger ' + escape(ledger);
  const rulesRows = [['Daily limit', chainUsdc(rules.daily_limit) + ' USDC'], ['Recipients', rules.allowed_recipients.length],
    ['Reference price (feed units)', rules.reference_price], ['Max drop', Number(rules.max_price_drop_bps) / 100 + '%'],
    ['Max oracle age', rules.max_oracle_age + ' s'], ['Clock tolerance', rules.allowed_clock_skew + ' s']];
  const configRows = [['Smart account', contractId], ['Owner', config.owner], ['Agent', config.agent],
    ['Verifier', config.verifier], ['USDC contract', config.allowed_asset], ['Reflector', config.oracle], ['Guest IMAGE_ID', config.image_id]];
  if (section === '/') {
    return heading('Overview', statusLine, refresh, agentStatus) +
      metrics([['Smart account balance', chainUsdc(snapshot.balance), 'USDC'], ['Spent this UTC window', chainUsdc(snapshot.spent), 'USDC'],
        ['Daily limit', chainUsdc(rules.daily_limit), 'USDC'], ['Policy version', 'v' + escape(policy.version), 'Active policy']]) +
      split(livePayments(snapshot), panel('Active policy', pairs(rulesRows) + link('/policies/active', 'View policy')));
  }
  if (section === '/agents') {
    return heading(id ? 'Agent detail' : 'Agents', statusLine, admin, agentStatus) +
      (id ? split(panel('Delegated agent', pairs([['Address', config.agent], ['Spent today', chainUsdc(snapshot.spent) + ' USDC']]) + livePayments(snapshot)),
        panel('Owner controls', '<p>Owner authorization is required for each change.</p>' + admin +
          (config.agent_revoked ? '' : chainAdmin('revoke', 'Revoke agent', 'danger')))) :
        table(['Agent', 'Status', 'Smart account', 'Spent today'], [
          [agentPath, mono(config.agent), agentStatus, chainLink('contract', contractId), mono(chainUsdc(snapshot.spent))],
        ]));
  }
  if (section === '/policies') {
    if (id === 'new') {
      if (!ownerWrites) return heading('Policy publishing is disabled', 'Use the owner dashboard to publish a new policy version.');
      return heading('New policy', 'Publish a new version of the active policy on Stellar Testnet') +
        `<form id="chain-policy" class="stack">${split(panel('Spending and recipients',
          input('Daily limit (USDC)', 'limit', chainUsdc(rules.daily_limit), 'required inputmode="decimal"') +
          `<label>Approved Stellar recipients<textarea name="recipients" rows="5" required>${escape(rules.allowed_recipients.join('\n'))}</textarea></label>`),
        panel('Reflector price rule', input('Owner reference price (feed units)', 'referencePrice', rules.reference_price, 'required inputmode="numeric"') +
          input('Max price drop (basis points)', 'dropBps', rules.max_price_drop_bps, 'required inputmode="numeric"') +
          input('Max oracle age (seconds)', 'maxAge', rules.max_oracle_age, 'required inputmode="numeric"') +
          '<p>The payment deadline must fit within the x402 challenge expiry.</p><button class="primary" type="submit">Sign and publish policy</button>'))}</form>`;
    }
    return heading(id ? 'Active policy' : 'Policies', statusLine, ownerWrites ? '<a class="button primary" href="/policies/new">New policy</a>' : refresh) +
      (id ? split(panel('Configured rules', pairs(rulesRows) + json(rules)), panel('Policy identity', pairs([['Version', policy.version], ['Hash', policy.policy_hash]]))) :
        table(['Policy', 'Version', 'Hash'], [['/policies/active', 'Active on-chain policy', mono(policy.version), mono(truncate(policy.policy_hash))]]));
  }
  if (section === '/payments') {
    if (!id) return heading('Payments', statusLine, refresh) + livePayments(snapshot);
    const payment = snapshot.payments?.find(p => p.id === id);
    if (!payment) return heading('Payment unavailable', 'The receipt is outside the recent ledger window or could not be loaded.', refresh);
    return heading(chainUsdc(payment.amount) + ' USDC', statusLine, chainLink('tx', payment.hash), status('Executed')) +
      split(panel('Payment receipt', pairs([['Recipient', payment.recipient], ['Agent', payment.agent], ['Asset', payment.asset],
        ['Action hash', payment.action_hash], ['Request ID', payment.id]])),
        panel('Transaction', pairs([['Hash', payment.hash], ['Confirmed ledger', payment.ledger], ['Ledger close time', payment.time]])));
  }
  if (section === '/settings') {
    return heading('Settings', statusLine, refresh) + split(
      ownerWrites ? panel('Connected wallet', pairs([['Wallet', walletAddress || 'Not connected'], ['Owner', config.owner]]) +
        chainAdmin('connect', 'Connect Freighter', 'primary')) +
        panel('Owner controls', admin + (config.agent_revoked ? '' : chainAdmin('revoke', 'Revoke agent', 'danger'))) :
        panel('Access', '<p>Read-only access to Stellar Testnet.</p>'),
      panel('Contract addresses', pairs(configRows) + chainLink('contract', contractId)));
  }
  if (section === '/demo') {
    return heading('Live demo', statusLine, refresh) + split(
      panel('Agent wallet', pairs([['Network', 'Stellar Testnet'],
        ['Connected wallet', walletAddress || 'Not connected'], ['Registered agent', config.agent],
        ['Owner (approves change)', config.owner]]) +
        '<p>Use Freighter for the registered agent account. The demo account you provided is ' + mono(targetDemoAgent) + '.</p>' +
        (config.agent !== targetDemoAgent ? '<p>Select the owner account in Freighter, approve this one-time change, then switch back to the demo account.</p>' +
          `<button type="button" class="primary" data-action="register-agent" ${registeringAgent ? 'disabled' : ''}>${registeringAgent ? 'Waiting for Freighter…' : 'Register this account as agent'}</button>` :
          button(walletAddress ? (walletAddress === config.agent ? 'Change wallet' : 'Select agent account') : 'Connect agent wallet', 'connect-agent', 'primary')) +
        (walletAddress === config.agent ? button(preparingPayment ? 'Preparing proof…' : 'Prepare x402 payment', 'prepare-payment', '', 'demo') : '') +
        (paymentPreparation ? '<p role="status">Noir proof and unsigned transaction prepared. Expires at ' +
          new Date(paymentPreparation.expiresAt * 1000).toLocaleTimeString() + '.</p>' +
          button(submittingPayment ? 'Waiting for Testnet…' : 'Sign and submit payment', 'submit-payment', 'primary') : '') +
        (paymentTransaction ? '<p role="status">Payment transaction ' + escape(paymentTransaction.status) +
          ': <code>' + escape(paymentTransaction.hash) + '</code></p>' +
          (paymentTransaction.data ? '<p>Paid resource: ' + escape(paymentTransaction.data.symbol) +
            ' = ' + escape(paymentTransaction.data.value) + '</p>' : '') : '') +
        (preparationError ? '<p class="error" role="alert">' + escape(preparationError) + '</p>' : '')),
      livePayments(snapshot)) + split(
      panel('Contracts on Testnet', pairs(configRows) + chainLink('contract', contractId)));
  }
  return notFound();
}

async function chainOwnerAction(action, draft) {
  if (ownerBusy) return;
  ownerBusy = true;
  registeringAgent = action === 'register-agent';
  preparationError = '';
  if (registeringAgent) render();
  try {
    const walletKitUrl = new URL('./dist/wallet.js?v=2cf9742', import.meta.url);
    const walletKit = await import(walletKitUrl.href);
    const wallet = await walletKit.connect();
    const network = await walletKit.getNetwork();
    const passphrase = 'Test SDF Network ; September 2015';
    if (network.networkPassphrase !== passphrase) throw new Error('Select Stellar Testnet in your wallet');
    if (!wallet.address) throw new Error('Wallet connection was declined');
    walletAddress = wallet.address;
    if (action === 'connect-agent') {
      if (walletAddress !== chainSnapshot.config.agent) {
        preparationError = walletAddress === targetDemoAgent && chainSnapshot.config.agent !== targetDemoAgent
          ? 'Your Freighter account is ready. Connect the Leash owner and approve “Register this account as agent” once.'
          : `This wallet is not the registered agent. The account needed for this demo is ${chainSnapshot.config.agent}.`;
        render();
        notify(preparationError);
        return;
      }
      render();
      notify('Agent wallet connected');
      return;
    }
    if (action === 'connect') {
      render();
      notify('Freighter connected');
      return;
    }
    if (action === 'register-agent') {
      if (walletAddress !== chainSnapshot.config.owner) {
        throw new Error(`In Freighter, select the owner account ${chainSnapshot.config.owner} to approve this one-time change.`);
      }
      const prepared = await apiRequest('agent/prepare', {
        address: walletAddress,
        agent: targetDemoAgent,
      });
      const signature = await walletKit.signTransaction(prepared.xdr, {
        address: walletAddress,
        networkPassphrase: passphrase,
      });
      if (!signature.signedTxXdr) throw new Error('Freighter did not sign the agent change');
      const { hash } = await apiRequest('agent/submit', { signedXdr: signature.signedTxXdr });
      preparationError = '';
      notify('Agent change submitted to Testnet');
      for (let attempt = 0; attempt < 20; attempt++) {
        const result = await apiRequest('transaction/' + hash);
        if (result.status === 'SUCCESS') {
          await refreshChain();
          notify('Freighter account registered as agent · ledger ' + result.ledger);
          return;
        }
        if (result.status === 'FAILED') throw new Error('Agent change failed on Testnet: ' + hash);
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
      notify('Agent change confirmation pending: ' + hash);
      return;
    }
    if (walletAddress !== chainSnapshot.config.owner) throw new Error('Connect the Leash owner wallet to sign this change');
    const prepared = await apiRequest('owner/prepare', { action, address: walletAddress, draft });
    const signature = await walletKit.signTransaction(prepared.xdr, { address: walletAddress, networkPassphrase: passphrase });
    if (!signature.signedTxXdr) throw new Error('Wallet did not sign the transaction');
    const { hash } = await apiRequest('owner/submit', { signedXdr: signature.signedTxXdr });
    notify('Submitted to Stellar Testnet');
    for (let attempt = 0; attempt < 15; attempt++) {
      const result = await apiRequest('transaction/' + hash);
      if (result.status === 'SUCCESS') {
        await refreshChain();
        notify('Confirmed in ledger ' + result.ledger);
        return;
      }
      if (result.status === 'FAILED') throw new Error('Transaction failed on Testnet: ' + hash);
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    notify('Confirmation pending: ' + hash);
  } catch (error) {
    preparationError = error instanceof Error ? error.message : 'Could not connect this wallet';
    if (action === 'connect-agent' || action === 'register-agent') render();
    notify(preparationError);
  } finally {
    ownerBusy = false;
    registeringAgent = false;
    if (action === 'register-agent') render();
  }
}

async function prepareX402Payment() {
  if (preparingPayment) return;
  preparingPayment = true;
  preparationError = '';
  paymentPreparation = null;
  paymentTransaction = null;
  const renderDemo = () => {
    if (page?.section === '/demo') render();
  };
  renderDemo();
  try {
    const walletKitUrl = new URL('./dist/wallet.js?v=2cf9742', import.meta.url);
    const walletKit = await import(walletKitUrl.href);
    const wallet = await walletKit.connect();
    const network = await walletKit.getNetwork();
    if (network.networkPassphrase !== 'Test SDF Network ; September 2015') {
      throw new Error('Select Stellar Testnet in your wallet');
    }
    if (!wallet.address || wallet.address !== chainSnapshot.config.agent) {
      throw new Error('Connect the agent wallet registered on this account');
    }
    walletAddress = wallet.address;
    paymentPreparation = await apiRequest('leash/prepare', { agent: walletAddress });
    if (typeof paymentPreparation.xdr !== 'string' ||
        !Number.isSafeInteger(paymentPreparation.expiresAt) ||
        !paymentPreparation.paymentRequired || !Array.isArray(paymentPreparation.paymentRequired.accepts)) {
      paymentPreparation = null;
      throw new Error('Render returned an invalid prepared transaction');
    }
    notify('Noir proof prepared. The transaction is not signed or sent.');
  } catch (error) {
    preparationError = error instanceof Error ? error.message : 'Could not prepare the x402 payment';
  } finally {
    preparingPayment = false;
    renderDemo();
  }
}

async function submitX402Payment() {
  if (!paymentPreparation || submittingPayment) return;
  submittingPayment = true;
  preparationError = '';
  const renderDemo = () => {
    if (page?.section === '/demo') render();
  };
  renderDemo();
  try {
    const walletKit = await import(new URL('./dist/wallet.js?v=2cf9742', import.meta.url).href);
    const passphrase = 'Test SDF Network ; September 2015';
    const wallet = await walletKit.connect();
    const network = await walletKit.getNetwork();
    if (network.networkPassphrase !== passphrase) throw new Error('Select Stellar Testnet in your wallet');
    if (!wallet.address || wallet.address !== chainSnapshot.config.agent) {
      throw new Error('Connect the agent wallet registered on this account');
    }
    walletAddress = wallet.address;
    const paymentRequired = paymentPreparation.paymentRequired;
    const signed = await walletKit.signTransaction(paymentPreparation.xdr, {
      address: wallet.address,
      networkPassphrase: passphrase,
    });
    if (!signed.signedTxXdr) throw new Error('Wallet did not sign the payment');
    const { hash } = await apiRequest('leash/submit', { signedXdr: signed.signedTxXdr });
    paymentPreparation = null;
    paymentTransaction = { hash, status: 'submitted' };
    renderDemo();
    for (let attempt = 0; attempt < 45; attempt++) {
      const result = await apiRequest('transaction/' + hash);
      if (result.status === 'SUCCESS') {
        paymentTransaction.status = 'confirmed; requesting paid resource';
        renderDemo();
        let delivered;
        for (let deliveryAttempt = 0; deliveryAttempt < 30; deliveryAttempt++) {
          const response = await fetch((pagesApi || '') + '/api/leash/deliver', {
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hash, paymentRequired }),
          });
          const result = await response.json();
          if (response.status === 202) {
            await new Promise(resolve => setTimeout(resolve, 2000));
            continue;
          }
          if (!response.ok) throw new Error(result.error || 'Seller could not deliver the paid resource');
          if (result.settlement?.transaction !== hash || !result.data) {
            throw new Error('Seller response does not match the confirmed payment');
          }
          delivered = result;
          break;
        }
        if (!delivered) throw new Error('Payment confirmed, but the seller delivery is still pending');
        paymentTransaction = { hash, status: 'delivered', data: delivered.data };
        await refreshChain();
        notify('Paid resource delivered · ledger ' + delivered.settlement.ledger);
        renderDemo();
        return;
      }
      if (result.status === 'FAILED') throw new Error('Payment failed on Testnet: ' + hash);
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    paymentTransaction.status = 'pending';
    notify('Confirmation is pending. Transaction: ' + hash);
  } catch (error) {
    preparationError = error instanceof Error ? error.message : 'Could not submit the x402 payment';
  } finally {
    submittingPayment = false;
    renderDemo();
  }
}

function render() {
  const current = routeLocation();
  const path = current.pathname === '/dashboard.html' ? '/' : current.pathname.replace(/\/$/, '') || '/';
  const [, area, id, ...rest] = path.split('/');
  const section = area ? '/' + area : '/';
  const route = routes.find(([href]) => href === section);
  page = { section, label: route?.[1] || 'Page not found', query: new URLSearchParams(current.search) };
  let content;
  if (!rest.length) {
    if (path === '/') content = overview();
    if (section === '/agents') {
      if (id) {
        page.detail = agent;
        if (id === 'atlas-research' || id === 'atlas-research-old') content = agentDetail(id.endsWith('-old'));
      } else content = agentsPage();
    }
    if (section === '/policies') {
      if (id) {
        page.detail = id === 'new' ? 'New policy' : 'Policy detail';
        if (id === 'new') content = policyBuilder();
        else if (['pol_01', 'pol_02'].includes(id) || (id === 'local-draft' && getDraft())) content = policyDetail(id);
      } else content = policiesPage();
    }
    if (section === '/payments') {
      if (id) {
        const payment = payments.find(p => p.id === id);
        if (payment) {
          page.detail = payment.id;
          page.payment = payment;
          content = paymentDetail(payment);
        }
      } else content = paymentsPage();
    }
    if (path === '/demo') content = demoPage();
    if (path === '/settings') content = settings();
  }
  if (liveMode === 'testnet' || chainError) content = liveContent(section, id);
  if (liveMode === null && !chainError) content = '<p role="status">Loading Leash…</p>' +
    button('Retry Testnet', 'refresh-chain', 'primary');
  document.title = (page.detail || page.label) + ' · Leash';
  app.innerHTML = shell(content || notFound());
  if (pagesApi) {
    for (const anchor of app.querySelectorAll('a[href^="/"]')) {
      anchor.setAttribute('href', '#' + anchor.getAttribute('href'));
    }
  }
  const form = document.querySelector('#policy-form');
  if (form) updatePolicy(form);
}

function notify(message) {
  const notice = document.querySelector('#notice');
  notice.textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.textContent = ''; }, 3600);
}

async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value);
    notify('Copied to clipboard');
  } catch {
    notify('Clipboard access is unavailable');
  }
}

function exportCsv() {
  const rows = [['Payment ID', 'Provider', 'Amount (USDC)', 'Status', 'Reason', 'Transaction', 'Time (UTC)'],
    ...matchingPayments(document.querySelector('#filters')).map(p => [p.id, providers[p.provider][0], format(p.amount), p.status, p.reason, p.tx, p.time])];
  const csv = rows.map(row => row.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'leash-demo-payments.csv';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toggleMenu() {
  menuOpen = !menuOpen;
  document.querySelector('.sidebar').classList.toggle('is-open', menuOpen);
  document.querySelector('.menu-button').setAttribute('aria-expanded', String(menuOpen));
}

function updateDemo() {
  const demo = document.querySelector('#demo-progress');
  if (demo) demo.innerHTML = demoProgress();
  const run = document.querySelector('[data-action="run"]');
  if (run) run.disabled = Boolean(result?.running);
}

app.addEventListener('click', event => {
  const control = event.target.closest('button');
  if (!control) return;
  if (control.dataset.copy) void copyText(control.dataset.copy);
  if (control.dataset.scenario !== undefined && !result?.running) {
    selectedScenario = Number(control.dataset.scenario);
    for (const scenario of app.querySelectorAll('[data-scenario]')) {
      scenario.setAttribute('aria-pressed', String(scenario === control));
    }
    updateDemo();
  }
  const action = control.dataset.action;
  if (action === 'menu') toggleMenu();
  if (action === 'refresh-chain') void refreshChain();
  if (action?.startsWith('chain-')) void chainOwnerAction(action.slice(6));
  if (action === 'connect-agent') void chainOwnerAction('connect-agent');
  if (action === 'register-agent') void chainOwnerAction('register-agent');
  if (action === 'prepare-payment') void prepareX402Payment();
  if (action === 'submit-payment') void submitX402Payment();
  if (action === 'owner-required') notify('Read-only demo · owner signing is unavailable');
  if (action === 'copy-intent') void copyText(document.querySelector('main pre').textContent);
  if (action === 'export') exportCsv();
  if (action === 'clear-filters') {
    document.querySelector('#filters').reset();
    document.querySelector('#payment-results').innerHTML = paymentResults(payments);
    document.querySelector('#filters select').focus();
  }
  if (action === 'run' && !result?.running) {
    clearTimeout(runTimer);
    result = { scenario: selectedScenario, running: true };
    updateDemo();
    runTimer = setTimeout(() => {
      result.running = false;
      updateDemo();
    }, 950);
  }
});

app.addEventListener('input', event => {
  const form = event.target.form;
  if (form?.id === 'filters') document.querySelector('#payment-results').innerHTML = paymentResults(matchingPayments(form));
  if (form?.id === 'policy-form') updatePolicy(form);
});

app.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  if (form.id === 'chain-policy') {
    void chainOwnerAction('publish', Object.fromEntries(new FormData(form)));
    return;
  }
  try {
    if (form.id === 'policy-form') {
      localStorage.setItem('leash-policy-draft', JSON.stringify(draftFrom(form)));
      notify('Draft saved in this browser');
    }
    if (form.id === 'settings-form') {
      localStorage.setItem('leash-rpc', new FormData(form).get('rpc'));
      notify('Settings saved in this browser');
    }
  } catch {
    notify('Browser storage is unavailable');
  }
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menuOpen) {
    toggleMenu();
    document.querySelector('.menu-button').focus();
  }
});
if (pagesApi) {
  window.addEventListener('hashchange', () => {
    menuOpen = false;
    render();
    window.scrollTo(0, 0);
  });
}
render();
void refreshChain();
