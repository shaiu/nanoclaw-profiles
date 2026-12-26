import { esc } from '../escape.mjs';
import { renderMarkdown } from '../present/markdown.mjs';
import { formatMoney, monthLabel, dayLabel, activityLine, humanizeSlug, pluralize } from '../present/format.mjs';
import { page } from './layout.mjs';

const UNAVAILABLE = `<p class="muted">Couldn't load right now.</p>`;
const card = (title, inner) => `<section class="card"><h2>${esc(title)}</h2>${inner}</section>`;
const sectionOr = (s, render) => (s?.ok ? render(s.data) : UNAVAILABLE);

function avatar({ folder, hasIcon, emoji, name }) {
  if (hasIcon) return `<img class="avatar" src="/agents/${esc(folder)}/icon" alt="">`;
  return `<div class="avatar" aria-hidden="true">${esc(emoji ?? (name ?? '?').slice(0, 1).toUpperCase())}</div>`;
}

export function renderMessage({ title, message }) {
  return page({ title, body: `<section class="card"><h1>${esc(title)}</h1><p>${esc(message)}</p></section>` });
}

const badge = (text, tone = '') => `<span class="badge${tone ? ` ${tone}` : ''}">${esc(text)}</span>`;

function nav(current) {
  const link = (href, label) => (href === current ? `<strong>${label}</strong>` : `<a href="${href}">${label}</a>`);
  return `<nav>${link('/', 'Agents and jobs')}${link('/today', 'Today')}${link('/chats', 'Chats and permissions')}${link('/connectors', 'Connectors and skills')}</nav>`;
}

function renderJobRows(items) {
  return items.map((i) => `
    <div class="row"><div>
      <strong>${esc(i.name)}</strong>${i.paused ? badge('Paused') : ''}${i.waiting ? badge('Waiting for your answer', 'warn') : ''}
      <div>${esc(i.schedule)}${i.timezone ? ` (${esc(i.timezone)})` : ''} · <a href="/agents/${esc(i.agent.folder)}">${esc(i.agent.name)}</a></div>
      <div class="muted">${esc(i.lastRun)}${i.nextRun && !i.schedule.startsWith('Once') ? ` · ${esc(i.nextRun)}` : ''}</div>
      ${i.failures ? `<div class="warn">${esc(i.failures)}</div>` : ''}
    </div></div>`).join('');
}

const RETRY_SECONDS = 20;

function renderJobs(jobs) {
  if (jobs.restarting) return card('Jobs', `<p class="muted">Your agents are restarting, or NanoClaw is stopped. This page tries again by itself every ${RETRY_SECONDS} seconds.</p>`);
  const recurring = card('Jobs', sectionOr(jobs, (j) => (j.recurring.length
    ? `${renderJobRows(j.recurring)}<p class="muted">Soonest first. Times are in ${esc(j.timezone)}.</p>`
    : '<p class="muted">No scheduled jobs.</p>')
    + (j.missing.length ? `<p class="warn">Couldn't load the jobs of ${esc(j.missing.join(', '))}.</p>` : '')));
  if (!jobs.ok || !jobs.data.once.length) return recurring;
  return `${recurring}<section class="card"><details><summary>One-off reminders (${jobs.data.once.length})</summary>${renderJobRows(jobs.data.once)}</details></section>`;
}

function overviewLine(agents, jobs) {
  const running = agents.filter((a) => a.running).length;
  const parts = [`${pluralize(agents.length, 'agent')}, ${running || 'none'} running now`];
  if (jobs.ok) {
    const { recurring, once } = jobs.data;
    const paused = recurring.filter((j) => j.paused).length;
    parts.push(`<a href="#jobs">${pluralize(recurring.length, 'job')}</a>${paused ? `, ${paused} paused` : ''}`);
    parts.push(pluralize(once.length, 'one-off reminder'));
  }
  return `<p class="muted">${parts.join(' · ')}</p>`;
}

export function renderHome({ agents, jobs = null }) {
  const items = agents.map((a) => `
    <a class="card agent" href="/agents/${esc(a.folder)}">
      <div class="hero">${avatar(a)}<div><strong>${esc(a.name)}</strong>${a.running ? badge('Running now', 'on') : ''}
      ${a.description ? `<div class="muted">${esc(a.description)}</div>` : ''}
      ${a.lastActive ? `<div class="muted">Last active ${esc(a.lastActive)}</div>` : ''}</div></div>
    </a>`).join('');
  return page({
    title: 'Your agents',
    refreshSeconds: jobs?.restarting ? RETRY_SECONDS : null,
    body: `${jobs ? nav('/') : ''}<h1>Your agents</h1>${jobs ? overviewLine(agents, jobs) : ''}<div class="grid">${items}</div>${jobs ? `<div id="jobs">${renderJobs(jobs)}</div>` : ''}`,
  });
}

function renderAnswered(c) {
  const agents = c.agents.map((a) => `
    <h3><a href="/agents/${esc(a.folder)}">${esc(a.name)}</a></h3>
    ${a.chats.map((x) => `<div class="row"><div><strong>${esc(x.name)}</strong>${badge(x.channel)}${x.isGroup ? badge('Group') : ''}<div class="${x.off ? 'warn' : 'muted'}">${esc(x.answers)}</div></div></div>`).join('')}`).join('');
  return `${agents || '<p class="muted">No agent answers in any chat.</p>'}
    ${c.noChat.length ? `<p class="muted">No chat of their own: ${esc(c.noChat.join(', '))}.</p>` : ''}
    ${c.unanswered ? `<p class="muted">${esc(pluralize(c.unanswered, 'other chat'))} known, with no agent answering there.</p>` : ''}`;
}

function renderReadOnly(r) {
  return `<p><strong>${esc(r.watched)} of ${esc(r.known)} groups</strong> are read.</p>${r.note ? `<p class="muted">${esc(r.note)}</p>` : ''}`;
}

const STATES = { on: ['On', 'on'], off: ['Off', ''], unbuilt: ['Not built yet', ''], trial: ['Trial only', 'warn'] };

function renderAutonomy(a) {
  const on = a.items.filter((i) => i.state === 'on').length;
  const rows = a.items.map((i) => {
    const [label, tone] = STATES[i.state] ?? ['Unknown', 'warn'];
    const facts = [i.state === 'on' ? i.limit : null, i.undo].filter(Boolean).join(' · ');
    return `<div class="row"><div><strong>${esc(i.name)}</strong>${badge(label, tone)}
      ${i.detail ? `<div>${esc(i.detail)}</div>` : ''}${facts ? `<div class="muted">${esc(facts)}</div>` : ''}</div></div>`;
  }).join('');
  return `<p>${on} of ${a.items.length} are on.${a.note ? ` ${esc(a.note)}` : ''}</p>${rows}<p class="muted">This page only shows the switches. It can't change them.</p>`;
}

export function renderChats({ answered, readOnly, autonomy }) {
  return page({
    title: 'Chats and permissions',
    body: `${nav('/chats')}<h1>Chats and permissions</h1>
    ${card('Who answers where', sectionOr(answered, renderAnswered))}
    ${readOnly ? card('Groups it only reads', sectionOr(readOnly, renderReadOnly)) : ''}
    ${autonomy ? card('What it may do without asking', sectionOr(autonomy, renderAutonomy)) : ''}`,
  });
}

const agentLinks = (agents) => agents.map((a) => `<a href="/agents/${esc(a.folder)}">${esc(a.name)}</a>`).join(', ');

function connectorRow(c) {
  const mark = c.state === 'failed' ? badge('Check', 'warn') : c.state === 'worked' && c.recent ? badge('Works', 'on') : '';
  return `<div class="row"><div><strong>${esc(c.name)}</strong>${c.app && c.app !== c.name ? ` <span class="muted">${esc(c.app)}</span>` : ''}${mark}
    ${c.text ? `<div class="${c.state === 'failed' ? 'warn' : 'muted'}">${esc(c.text)}</div>` : ''}
    <div class="muted">Available to ${agentLinks(c.agents)}</div></div></div>`;
}

const noRecord = (d, what) => (d.recorded ? '' : `<p class="${d.broken ? 'warn' : 'muted'}">${d.broken ? `Couldn't load ${what} right now.` : `This install doesn't record ${what}.`}</p>`);

function renderConnectors(c) {
  const failed = c.outside.filter((i) => i.state === 'failed').length;
  const worked = c.outside.filter((i) => i.state === 'worked' && i.recent).length;
  const summary = c.recorded && c.outside.length
    ? `<p>${worked} of ${c.outside.length} worked in the last 7 days${failed ? `, and ${failed} failed on the latest call` : ''}.</p>` : '';
  return `${noRecord(c, 'when each one last worked')}${summary}
    ${c.outside.map(connectorRow).join('') || '<p class="muted">Nothing is connected.</p>'}
    ${c.own.length ? `<details><summary>Its own tools (${c.own.length})</summary>${c.own.map(connectorRow).join('')}</details>` : ''}
    <p class="muted">"Works" means that the last call came back without an error. A call that didn't go through isn't always an outage: the app, or one of the agent's own safety rules, may have turned the request down.</p>`;
}

function renderSkills(s) {
  const row = (k) => `<div class="row"><div><strong>${esc(k.name)}</strong>${k.detail ? `<div>${esc(k.detail)}</div>` : ''}
    ${s.recorded ? `<div class="muted">${k.opened ? `Last opened ${esc(k.opened)}` : 'Not opened on record'}</div>` : ''}</div></div>`;
  return `${noRecord(s, 'when each one was last opened')}
    ${s.agents.map((a) => `<details><summary>${esc(a.name)} (${a.skills.length})</summary>${a.skills.map(row).join('')}</details>`).join('') || '<p class="muted">No skills.</p>'}
    <p class="muted">A skill is a written how-to that an agent opens when it needs it.${s.since ? ` The record of that starts on ${esc(s.since)}.` : ''}</p>`;
}

export function renderConnections({ connectors, skills }) {
  return page({
    title: 'Connectors and skills',
    body: `${nav('/connectors')}<h1>Connectors and skills</h1>
    ${card('What it is connected to', sectionOr(connectors, renderConnectors))}
    ${card('What it knows how to do', sectionOr(skills, renderSkills))}`,
  });
}

const TODAY_TITLES = { done: ['What it did', 'Nothing yet today.'], asked: ['What it asked, and what you answered', 'No questions today.'], problems: ['What went wrong', 'Nothing on record today.'] };

function renderCounts(items, empty) {
  if (!items.length) return `<p class="muted">${empty}</p>`;
  return items.map((i) => `<div class="row"><div><strong>${esc(i.name)}</strong>${i.count > 1 ? badge(`${i.count} times`) : ''}${i.last ? `<div class="muted">${i.count > 1 ? 'Last ' : ''}${esc(i.last)}</div>` : ''}</div></div>`).join('');
}

function renderHealth(h) {
  const bad = h.bad.map((b) => `<div class="row"><div><strong>${esc(b.name)}</strong>${badge('Check', 'warn')}<div class="warn">${esc(b.text)}</div></div></div>`).join('');
  const summary = h.bad.length ? `${h.bad.length} of ${h.total} watched parts need a look.` : `${h.total === 1 ? 'The one watched part works' : `All ${h.total} watched parts work`}.`;
  return `<p>${esc(summary)} <span class="muted">Checked ${esc(h.checked)}.</span></p>${bad}`;
}

export function renderToday(t) {
  const d = t.ok ? t.data : null;
  const body = !t.ok ? card('Today', UNAVAILABLE)
    : !d ? card('Today', `<p class="muted">This install doesn't record what its agents do.</p>`)
      : `${d.health ? card('Is it working?', renderHealth(d.health)) : ''}
    ${Object.entries(TODAY_TITLES).map(([kind, [title, empty]]) => card(title, renderCounts(d.today[kind], empty))).join('')}
    ${card('The six days before', d.earlier.map((day) => `<details><summary>${esc(day.label)} <span class="muted">${day.totals.done} done, ${day.totals.asked} asked, ${day.totals.problems} went wrong</span></summary>
      ${Object.entries(TODAY_TITLES).filter(([kind]) => day[kind].length).map(([kind, [title]]) => `<h3>${title}</h3>${renderCounts(day[kind], '')}`).join('') || '<p class="muted">Nothing on record.</p>'}</details>`).join(''))}
    ${d.link && /^https:\/\//.test(d.link.url) ? `<p><a href="${esc(d.link.url)}" rel="noreferrer">${esc(d.link.label)}</a></p>` : ''}
    <p class="muted">Counts only. No message is stored for this page or shown on it.</p>`;
  return page({ title: 'Today', body: `${nav('/today')}<h1>Today${d ? ` <span class="muted">${esc(d.today.label)}</span>` : ''}</h1>${body}` });
}

function renderIdentity(p) {
  const id = p.identity;
  const skills = id.skills.filter((s) => s.examples?.length);
  return `
    <div class="hero">${avatar({ folder: p.agent.folder, ...id })}<div>
      <h1>${esc(id.name)}</h1>
      ${id.description ? `<div>${esc(id.description)}</div>` : ''}
    </div></div>
    ${p.cardProblem ? `<p class="warn">This agent card has a problem and is being ignored. Run <code>nanoclaw-profiles check</code> for details.</p>` : ''}
    ${id.serves || id.voice ? card('About', `
      ${id.serves ? `<p><strong>Who it helps:</strong> ${esc(id.serves)}</p>` : ''}
      ${id.voice ? `<p><strong>How it talks:</strong> ${esc(id.voice)}</p>` : ''}`) : ''}
    ${skills.length ? card('Things you can ask', skills.map((s) => `
      <h3>${esc(s.name)}</h3>
      <ul class="chips">${s.examples.map((e) => `<li>"${esc(e)}"</li>`).join('')}</ul>`).join('')) : ''}`;
}

function renderCapabilities(c) {
  const can = c.can.length
    ? c.can.map((s) => `<h3>${esc(s.service)}</h3><ul class="plain">${s.sentences.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`).join('')
    : '<p class="muted">No connected services.</p>';
  const cannot = [
    ...c.cannot.map((x) => `<li>${esc(x)}</li>`),
    ...(c.noAccess.length ? [`<li>No access to: ${esc(c.noAccess.join(', '))}</li>`] : []),
    ...c.neverDoes.map((x) => `<li>${esc(x)}</li>`),
  ];
  const other = c.unknownCount
    ? `<p class="muted">${esc(pluralize(c.unknownCount, 'other tool'))} not described yet${c.unknown.length ? `: ${esc(c.unknown.map((u) => (u.tool ? `${u.server}/${u.tool}` : u.server)).join(', '))}` : ''}.</p>`
    : '';
  return `${can}${other}${cannot.length ? `<h3>What it can't do</h3><ul class="plain">${cannot.join('')}</ul>` : ''}`;
}

function renderRoutines(r) {
  if (!r.items.length) return '<p class="muted">No scheduled routines.</p>';
  const rows = r.items.map((i) => `
    <div class="row"><div>
      <strong>${esc(i.name)}</strong>${i.paused ? '<span class="badge">Paused</span>' : ''}
      <div>${esc(i.schedule)}</div>
      <div class="muted">${esc(i.lastRun)}${i.nextRun ? ` · ${esc(i.nextRun)}` : ''}</div>
      ${i.failures ? `<div class="warn">${esc(i.failures)}</div>` : ''}
      ${i.lastLog ? `<div class="muted">"${esc(i.lastLog)}"</div>` : ''}
    </div></div>`).join('');
  return `${rows}<p class="muted">Times are in ${esc(r.timezone)}.</p>`;
}

function renderActivity(a) {
  return a.days.map((d) => `<div class="row"><span>${esc(dayLabel(d.date))}</span><span class="muted">${esc(activityLine(d))}</span></div>`).join('');
}

function renderMemory(m) {
  const core = m.core ? renderMarkdown(m.core) : '<p class="muted">Nothing noted yet.</p>';
  const groups = new Map();
  for (const f of m.files) groups.set(f.folder, [...(groups.get(f.folder) ?? []), f]);
  const files = [...groups].map(([folder, list]) => `
    <h3>${esc(folder ? humanizeSlug(folder) : 'General')}</h3>
    <ul class="plain">${list.map((f) => `<li>${esc(f.title)}${f.type ? `<span class="badge">${esc(f.type)}</span>` : ''}${f.description ? ` <span class="muted">— ${esc(f.description)}</span>` : ''}</li>`).join('')}</ul>`).join('');
  return `${core}${files}<p class="muted">To correct something, tell the agent "forget that …".</p>`;
}

function renderCost(c) {
  const max = Math.max(...c.months.map((m) => m.amount), 0.01);
  const current = c.months.at(-1);
  const bars = c.months.map((m) => `<div class="bar"><span style="height:${Math.round((m.amount / max) * 70)}px"></span>${esc(monthLabel(m.month))}</div>`).join('');
  const note = c.estimate
    ? `This is an estimate${c.unpriced ? ' (some usage has no price set)' : ''}.`
    : c.unpriced ? 'Some usage has no price set, so the real total is higher.' : '';
  return `<p><strong>This month:</strong> ${esc(formatMoney(current.amount, c.currency))}</p><div class="bars">${bars}</div>${note ? `<p class="muted">${esc(note)}</p>` : ''}`;
}

export function renderProfile(p, { isOwner }) {
  const body = `
    <p><a href="/">← All agents</a></p>
    ${renderIdentity(p)}
    ${card('What it can do', sectionOr(p.capabilities, renderCapabilities))}
    ${card('Routines', sectionOr(p.routines, renderRoutines))}
    ${card('Recent activity', sectionOr(p.activity, renderActivity))}
    ${card('What it knows', sectionOr(p.memory, renderMemory))}
    ${p.cost ? card('Cost', sectionOr(p.cost, renderCost)) : ''}
    ${isOwner && p.instructions ? card('For the owner', sectionOr(p.instructions, (text) => (text ? `<details><summary>Full instructions</summary><pre>${esc(text)}</pre></details>` : '<p class="muted">No instructions file.</p>'))) : ''}`;
  return page({ title: p.identity.name, body });
}
