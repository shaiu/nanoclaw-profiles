import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createInstall } from './helpers/install.mjs';
import { buildChats, buildJobs } from '../src/overview.mjs';
import { createNanoclawSource } from '../src/sources/nanoclaw.mjs';
import { createTaskSource } from '../src/sources/tasks.mjs';
import { chatName, channelLabel, describeAnswering } from '../src/present/chats.mjs';
import { renderChats, renderHome } from '../src/web/pages.mjs';

const install = createInstall();
after(() => install.cleanup());
install
  .addGroup({ id: 'ag-main', name: 'Main', folder: 'main' })
  .addGroup({ id: 'ag-home', name: 'Home', folder: 'home', timezone: 'Europe/London' })
  .addGroup({ id: 'ag-dev', name: 'Dev', folder: 'dev' })
  .addGroup({ id: 'ag-eval', name: 'Eval', folder: 'eval' })
  .addChat({ id: 'c-dm', platformId: '15550000001@s.whatsapp.net', name: '+1 555-000-0001', isGroup: false })
  .addChat({ id: 'c-family', platformId: '120363000000000001@g.us', name: 'Family <3' })
  .addChat({ id: 'c-old', channel: 'telegram', platformId: 'tg:-100123456789', name: 'Old group', detachedAt: '2026-09-01T00:00:00.000Z' })
  .addChat({ id: 'c-eval', platformId: '120363000000000002@g.us', name: 'Eval room' })
  .addChat({ id: 'c-none', platformId: '120363000000000003@g.us', name: 'Nobody answers here' })
  .wire('c-dm', 'ag-main', { mode: 'pattern', pattern: '.' })
  .wire('c-family', 'ag-home', { mode: 'mention', senderScope: 'known', ignored: 'accumulate' })
  .wire('c-old', 'ag-main')
  .wire('c-eval', 'ag-eval');

const nanoclaw = createNanoclawSource(install.dbPath);
after(() => nanoclaw.close());
const now = new Date('2026-09-15T09:00:00Z');
const config = { timezone: 'Asia/Jerusalem', hiddenGroups: ['eval'] };
// What the server passes: every agent but the hidden one.
const agents = [
  { id: 'ag-dev', folder: 'dev', name: 'Dev' },
  { id: 'ag-home', folder: 'home', name: 'Home' },
  { id: 'ag-main', folder: 'main', name: 'Main' },
];
const task = (over) => ({ agent_group_id: 'ag-main', status: 'pending', schedule: '0 7 * * *', runs: 10, failed_runs: 0, last_run: '2026-09-15T04:00:00Z', next_run: '2026-09-16T04:00:00Z', prompt: 'SECRET PROMPT', log: 'tasks/x.md', waiting_on: null, ...over });
const ROWS = [
  task({ series_id: 'morning-brief-ab12' }),
  task({ series_id: 'school-mail-cd34', schedule: '*/15 * * * *', next_run: '2026-09-15T09:15:00Z', failed_runs: 3, runs: 40 }),
  task({ series_id: 'old-report-ef56', status: 'paused', next_run: '2026-09-15T09:01:00Z' }),
  task({ series_id: 'house-check-aa11', agent_group_id: 'ag-home', next_run: '2026-09-15T20:00:00Z' }),
  task({ series_id: 't-4fa2c1', schedule: 'once', runs: 0, last_run: null, next_run: '2026-09-20T06:00:00Z' }),
  task({ series_id: 'pick-a-day-bb22', schedule: 'once', status: 'completed', runs: 1, next_run: '2026-09-14T06:00:00Z', waiting_on: 'SECRET QUESTION' }),
  task({ series_id: 'eval-run-cc33', agent_group_id: 'ag-eval' }),
];
function tasksFrom(frame, seen = []) {
  return createTaskSource({ ncl: 'ncl', groupsDir: install.groupsDir, execFileImpl: (f, args, o, cb) => { seen.push(args); cb(null, JSON.stringify(frame)); } });
}

test('jobs: one ncl call, soonest first, paused last, one-offs apart, hidden agents left out', async () => {
  const seen = [];
  const jobs = await buildJobs(agents, { config, now, sources: { nanoclaw, tasks: tasksFrom({ ok: true, data: ROWS }, seen) } });
  assert.deepEqual(seen, [['tasks', 'list', '--json']]);
  assert.equal(jobs.ok, true);
  assert.deepEqual(jobs.data.recurring.map((j) => j.name), ['School mail', 'House check', 'Morning brief', 'Old report']);
  assert.deepEqual(jobs.data.once.map((j) => j.name), ['Pick a day', 'Unnamed reminder']);
  assert.equal(jobs.data.recurring[0].failures, '3 of 40 runs failed');
  assert.equal(jobs.data.recurring[0].timezone, null);
  assert.equal(jobs.data.recurring[1].timezone, 'Europe/London', 'an agent on another clock says so');
  assert.equal(jobs.data.once[0].waiting, true);
  assert.ok(!JSON.stringify(jobs).includes('SECRET'), 'no prompt and no question text');
});

test('jobs: an ncl failure is said, not shown as an empty list', async () => {
  const jobs = await buildJobs(agents, { config, now, sources: { nanoclaw, tasks: tasksFrom({ ok: false, error: { message: 'down' } }) } });
  assert.deepEqual(jobs, { ok: false });
  assert.ok(renderHome({ agents: [], jobs }).includes("Couldn't load right now"));
});

// What `ncl` does when one chat file can't be read: the call for everyone fails whole.
function tasksPerCall(answer, seen = []) {
  return createTaskSource({ ncl: 'ncl', groupsDir: install.groupsDir, execFileImpl: (f, args, o, cb) => { seen.push(args); cb(...answer(args[2] === '--group' ? args[3] : null)); } });
}
const okFrame = (data) => [null, JSON.stringify({ ok: true, data })];
const badFrame = (message) => [Object.assign(new Error('exit 1'), { code: 1 }), JSON.stringify({ ok: false, error: { message } })];

test('jobs: one unreadable chat file does not hide every job, and the agent it hits is named', async () => {
  const seen = [];
  const logged = [];
  const tasks = tasksPerCall((id) => {
    if (id === null) return badFrame('file is not a database');
    if (id === 'ag-dev') return badFrame('database is locked');
    return okFrame(ROWS.filter((r) => r.agent_group_id === id));
  }, seen);
  const jobs = await buildJobs(agents, { config, now, sources: { nanoclaw, tasks }, log: (l) => logged.push(l) });
  assert.equal(seen.length, 1 + agents.length);
  assert.deepEqual(jobs.data.recurring.map((j) => j.name), ['School mail', 'House check', 'Morning brief', 'Old report']);
  assert.deepEqual(jobs.data.missing, ['Dev']);
  assert.ok(renderHome({ agents: [], jobs }).includes("Couldn't load the jobs of Dev."));
  assert.ok(logged.some((l) => l.includes('file is not a database')), 'the reason is in the log');
});

test('jobs: a host that gives no answer is asked once, not once per agent', async () => {
  for (const [err, reason] of [[new Error('spawn ncl EACCES'), /EACCES/], [Object.assign(new Error('Command failed'), { killed: true }), /did not answer within/]]) {
    const seen = [];
    const logged = [];
    const jobs = await buildJobs(agents, { config, now, sources: { nanoclaw, tasks: tasksPerCall(() => [err, ''], seen) }, log: (l) => logged.push(l) });
    assert.deepEqual(jobs, { ok: false });
    assert.equal(seen.length, 1);
    assert.match(logged.join(), reason);
  }
});

test('jobs: while NanoClaw restarts the card says so and the page tries again by itself', async () => {
  for (const said of ['ncl: cannot reach NanoClaw host (connect ENOENT /x/ncl.sock).', 'ncl: transport error: host closed connection before sending response']) {
    const seen = [];
    const jobs = await buildJobs(agents, { config, now, sources: { nanoclaw, tasks: tasksPerCall(() => [new Error('Command failed: ncl'), '', said], seen) } });
    assert.deepEqual(jobs, { ok: false, restarting: true });
    assert.equal(seen.length, 1);
    const html = renderHome({ agents: [], jobs });
    assert.ok(html.includes('Your agents are restarting'));
    assert.ok(html.includes('<meta http-equiv="refresh" content="20">'));
    assert.ok(!html.includes('/x/ncl.sock'));
  }
  assert.ok(!renderHome({ agents: [], jobs: { ok: false } }).includes('http-equiv="refresh"'), 'any other failure does not reload');
});

test('home for an owner: counts, running badge, jobs and folded reminders', async () => {
  const jobs = await buildJobs(agents, { config, now, sources: { nanoclaw, tasks: tasksFrom({ ok: true, data: ROWS }) } });
  const html = renderHome({ agents: [{ folder: 'main', name: 'Main', running: true }, { folder: 'home', name: 'Home', running: false }], jobs });
  for (const text of ['2 agents, 1 running now · <a href="#jobs">4 jobs</a>, 1 paused · 2 one-off reminders', 'id="jobs"', 'Running now', 'href="/chats"', 'School mail', 'Every 15 minutes', '(Europe/London)', '3 of 40 runs failed', 'One-off reminders (2)', 'Waiting for your answer']) assert.ok(html.includes(text), text);
});

test('chats: who answers where, with no address on the page', async () => {
  const chats = await buildChats(agents, { config, plugins: [], sources: { nanoclaw } });
  assert.equal(chats.readOnly, null, 'no hook, no section');
  assert.equal(chats.autonomy, null);
  const { data } = chats.answered;
  assert.deepEqual(data.agents.map((a) => a.name), ['Home', 'Main']);
  assert.deepEqual(data.noChat, ['Dev']);
  assert.equal(data.unanswered, 1);
  assert.deepEqual(data.agents[0].chats, [{ name: 'Family <3', channel: 'WhatsApp', isGroup: true, answers: 'Answers when mentioned, only from people it knows, reads the other messages for context', off: false }]);
  assert.deepEqual(data.agents[1].chats.map((c) => [c.name, c.answers]), [['Direct chat', 'Answers every message'], ['Old group', 'Not in this chat any more']]);
  const html = renderChats(chats);
  assert.ok(html.includes('Family &lt;3'));
  for (const leak of ['555', '120363', '@g.us', '-100', 'Eval room', 'Nobody answers here']) assert.ok(!html.includes(leak), leak);
});

const autonomyPlugin = {
  name: 'p',
  watchedChats: async () => ({ watched: 3, known: 40, note: 'Names stay off this page.' }),
  autonomy: async () => ({ items: [
    { name: 'Hold a time', state: 'on', limit: 'up to 10 a day', undo: 'Can be undone' },
    { name: 'Book a visit', state: 'unbuilt', limit: 'up to 10 a day' },
    { name: 'Tidy mail', state: 'off' },
    { name: 'Odd one', state: 'something-new' },
  ] }),
};

test('watched groups and switches come from the plugin', async () => {
  const html = renderChats(await buildChats(agents, { plugins: [autonomyPlugin], sources: { nanoclaw } }));
  for (const text of ['3 of 40 groups', 'Names stay off this page.', '1 of 4 are on.', 'up to 10 a day · Can be undone', 'Not built yet', 'Unknown']) assert.ok(html.includes(text), text);
  assert.equal(html.match(/up to 10 a day/g).length, 1, 'a limit is only shown on a switch that is on');
});

test('a hook that throws is said, never shown as nothing allowed', async () => {
  const chats = await buildChats(agents, { plugins: [{ name: 'p', autonomy: async () => { throw new Error('db down'); }, watchedChats: async () => undefined }], sources: { nanoclaw } });
  assert.deepEqual(chats.autonomy, { ok: false });
  assert.deepEqual(chats.readOnly, { ok: false });
  assert.equal(renderChats(chats).match(/Couldn't load right now/g).length, 2);
});

test('an address is never used as a chat name', () => {
  for (const name of ['+1 555-000-0002', '15550000001', '120363000000000001@g.us', 'someone@example.com', '', null]) {
    assert.equal(chatName({ name, isGroup: false }), 'Direct chat', String(name));
  }
  assert.equal(chatName({ name: 'משפחה', isGroup: true }), 'משפחה');
  assert.equal(chatName({ name: '2026 trip', isGroup: true }), '2026 trip');
  assert.equal(chatName({ name: null, isGroup: true }), 'Group with no saved name');
});

test('answering rules in words', () => {
  const base = { engageMode: 'mention', engagePattern: null, senderScope: 'all', ignoredMessagePolicy: 'drop', denied: false, detached: false };
  assert.equal(describeAnswering(base), 'Answers when mentioned, skips the other messages');
  assert.equal(describeAnswering({ ...base, engageMode: 'mention-sticky' }), 'Answers when mentioned, then stays in that thread, skips the other messages');
  assert.equal(describeAnswering({ ...base, engageMode: 'pattern', engagePattern: '^Hey' }), 'Answers when a message has its trigger words, skips the other messages');
  assert.equal(describeAnswering({ ...base, denied: true }), 'Turned off: messages here are ignored');
  assert.equal(channelLabel('whatsapp'), 'WhatsApp');
  assert.equal(channelLabel('my-app'), 'My app');
});

test('running follows the container, idle included', () => {
  install.addSession({ id: 's1', agentGroupId: 'ag-main', lastActive: null, containerStatus: 'idle' }).close();
  install.addSession({ id: 's2', agentGroupId: 'ag-home', lastActive: null }).close();
  assert.equal(nanoclaw.listSessions('ag-main')[0].running, true);
  assert.equal(nanoclaw.listSessions('ag-home')[0].running, false);
});
