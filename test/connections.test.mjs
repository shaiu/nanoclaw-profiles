import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createInstall } from './helpers/install.mjs';
import { buildConnections, connectorState } from '../src/connections.mjs';
import { createNanoclawSource } from '../src/sources/nanoclaw.mjs';
import { firstSentence, listSkills } from '../src/sources/skills.mjs';
import { renderConnections } from '../src/web/pages.mjs';

const install = createInstall();
after(() => install.cleanup());
install
  .addGroup({ id: 'ag-main', name: 'Main', folder: 'main', mcpServers: { google: { env: { TOKEN: 'SECRET-TOKEN' } }, own: {}, mystery: {} } })
  .addGroup({ id: 'ag-home', name: 'Home <b>', folder: 'home', mcpServers: { google: {}, shop: {} } })
  .addGroup({ id: 'ag-dev', name: 'Dev', folder: 'dev' });
const skill = (name, description) => `---\nname: ${name}\ndescription: ${description}\n---\nPRIVATE BODY`;
install.writeGroupFile('main', 'plugins/tpl/skills/calendar/SKILL.md', skill('calendar', 'Adds events. Use for יומן.'));
install.writeGroupFile('main', 'plugins/tpl/skills/odd-jobs/SKILL.md', skill('odd-jobs', 'Does <odd> jobs. Use when asked.'));
const sharedDir = path.join(install.dir, 'container', 'skills');
for (const name of ['browse', 'welcome']) {
  fs.mkdirSync(path.join(sharedDir, name), { recursive: true });
  fs.writeFileSync(path.join(sharedDir, name, 'SKILL.md'), skill(name, `Shared ${name}.`));
}

const nanoclaw = createNanoclawSource(install.dbPath);
after(() => nanoclaw.close());
const now = new Date('2026-09-15T09:00:00Z');
const config = { timezone: 'Asia/Jerusalem' };
const sources = { nanoclaw, skills: (folder, shared) => listSkills({ groupsDir: install.groupsDir, sharedDir }, folder, shared) };
const agents = [{ id: 'ag-dev', folder: 'dev', name: 'Dev' }, { id: 'ag-home', folder: 'home', name: 'Home <b>' }, { id: 'ag-main', folder: 'main', name: 'Main' }];
const catalogue = [
  { match: 'gcal_*', service: 'Calendar', sentence: 'Reads your calendar' },
  { match: 'gmail_*', service: 'Email', sentence: 'Reads your mail' },
  { server: 'shop', service: 'Groceries', sentence: 'Fills the cart' },
  { server: 'own', service: 'Memory', sentence: 'Remembers' },
];
const TOOLS = { google: ['gcal_list', 'gmail_search'] };
const use = (agentGroupId, name, lastUsed, lastOk = null, lastFailed = null) => ({ agentGroupId, name, lastUsed, lastOk, lastFailed });
const plugin = (over = {}) => ({
  name: 't',
  resolveTools: (server) => TOOLS[server],
  connectors: { Calendar: 'Google Calendar', Email: 'Gmail', Groceries: 'Groceries' },
  skillWords: { calendar: { name: 'Family calendar', detail: 'Adds and moves events' } },
  agentUse: async () => ({
    tools: [
      use('ag-main', 'mcp__google__gcal_list', '2026-09-15T06:00:00Z', '2026-09-15T06:00:00Z', '2026-09-14T06:00:00Z'),
      use('ag-home', 'mcp__google__gmail_search', '2026-09-15T07:00:00Z', null, '2026-09-15T07:00:00Z'),
      use('ag-main', 'mcp__google__gmail_search', '2026-09-10T07:00:00Z', '2026-09-10T07:00:00Z'),
      use('ag-hidden', 'mcp__shop__cart', '2026-09-15T07:00:00Z', '2026-09-15T07:00:00Z'),
      use('ag-main', 'mcp__gone__old', '2026-09-15T07:00:00Z', '2026-09-15T07:00:00Z'),
    ],
    skills: [{ agentGroupId: 'ag-main', name: 'calendar', lastUsed: '2026-09-14T06:00:00Z' }],
    skillsSince: '2026-09-01',
  }),
  ...over,
});
const build = (plugins, over = {}) => buildConnections(agents, { config, sources, plugins, catalogue, now, ...over });

test('a connector works only where a call shows it, and a newer failure wins', async () => {
  const { connectors } = await build([plugin()]);
  assert.deepEqual(connectors.data.outside.map((c) => [c.name, c.state, c.agents.map((a) => a.folder)]), [
    ['Calendar', 'worked', ['home', 'main']],
    ['Email', 'failed', ['home', 'main']],
    ['Groceries', 'unused', ['home']],
  ]);
  assert.equal(connectors.data.outside[0].text, 'Last worked today at 09:00');
  assert.equal(connectors.data.outside[1].text, "The latest call didn't go through, today at 10:00. Last worked on Thu 10 Sep at 10:00.");
  assert.deepEqual(connectors.data.own.map((c) => c.name), ['Memory']);
});

test('a call that never leaves the install does not make its app look working', async () => {
  const only = plugin({ connectors: { Calendar: { app: 'Google Calendar', only: ['gcal_create*'] }, Email: { app: 'Gmail', only: ['gmail_*'] } } });
  const { connectors } = await build([only]);
  assert.deepEqual(connectors.data.outside.map((c) => [c.app, c.state]), [['Google Calendar', 'unused'], ['Gmail', 'failed']]);
});

test('used with no result on record is not called working, and old work is not called recent', () => {
  const at = { timezone: 'UTC', now };
  assert.equal(connectorState([use('a', 't', '2026-09-15T07:00:00Z')], at).text, "Last used today at 07:00. Whether it worked wasn't recorded.");
  assert.equal(connectorState([use('a', 't', '2026-09-01T07:00:00Z', '2026-09-01T07:00:00Z')], at).recent, false);
  assert.equal(connectorState([use('a', 't', '2026-09-15T07:00:00Z', null, '2026-09-15T07:00:00Z')], at).text, "The latest call didn't go through, today at 07:00. No call on record has worked yet.");
  assert.equal(connectorState([], at).state, 'unused');
});

test('skills: per agent, newest use first, in plain words or the first sentence of the file', async () => {
  const { skills } = await build([plugin()]);
  const main = skills.data.agents.find((a) => a.folder === 'main');
  assert.deepEqual(main.skills.map((s) => [s.name, s.detail, s.opened]), [
    ['Family calendar', 'Adds and moves events', 'yesterday at 09:00'],
    ['Browse', 'Shared browse.', null],
    ['Odd jobs', 'Does <odd> jobs.', null],
    ['Welcome', 'Shared welcome.', null],
  ]);
});

test('the page: badges, escaping, and no secret, tool name or skill body', async () => {
  const html = renderConnections(await build([plugin()]));
  for (const text of ['Gmail', 'Google Calendar', '1 of 3 worked in the last 7 days, and 1 failed on the latest call', 'No use on record', 'Its own tools (1)', 'Not opened on record', 'The record of that starts on Tue 1 Sep.', 'Does &lt;odd&gt; jobs.', 'Home &lt;b&gt;', '>Works<', '>Check<']) {
    assert.ok(html.includes(text), text);
  }
  assert.equal(html.match(/>Works</g).length, 1);
  for (const no of ['SECRET', 'PRIVATE BODY', 'mcp__', 'gcal_list', 'mystery', '<odd>', '<b>']) assert.ok(!html.includes(no), no);
});

test('without the record nothing looks unused, and a failed read is said', async () => {
  const plain = renderConnections(await build([plugin({ agentUse: undefined })]));
  assert.ok(plain.includes("doesn't record when each one last worked") && !plain.includes('No use on record') && !plain.includes('Not opened'));
  const down = renderConnections(await build([plugin({ agentUse: async () => { throw new Error('db down'); } })]));
  assert.ok(down.includes("Couldn't load when each one last worked right now") && !down.includes('No use on record') && !down.includes('Not opened'));
  assert.ok(down.includes('Gmail') && down.includes('Family calendar'), 'the lists themselves still show');
});

test('with no plugin at all every service is a connector', async () => {
  const { connectors } = await build([]);
  assert.deepEqual(connectors.data.own, []);
  assert.deepEqual(connectors.data.outside.map((c) => c.name), ['Groceries', 'Memory']);
});

test('shared skills follow the agent config, and a link out of the group folder is not followed', () => {
  const dirs = { groupsDir: install.groupsDir, sharedDir };
  assert.deepEqual(listSkills(dirs, 'dev', ['welcome', '../x']).map((s) => s.id), ['welcome']);
  assert.deepEqual(listSkills(dirs, 'dev', []), []);
  assert.deepEqual(nanoclaw.getContainerConfig('ag-dev').skills, 'all');
  fs.symlinkSync(path.join(install.groupsDir, 'main', 'plugins'), path.join(install.groupsDir, 'dev', 'plugins'));
  assert.deepEqual(listSkills(dirs, 'dev', []), []);
});

test('firstSentence: quotes, long lines, folded text and no front matter', () => {
  assert.equal(firstSentence('---\ndescription: "One. Two."\n---'), 'One.');
  assert.equal(firstSentence(`---\ndescription: ${'a'.repeat(300)}\n---`).length, 158);
  assert.equal(firstSentence('---\ndescription: >-\n  Folded\n---'), null);
  assert.equal(firstSentence('no front matter'), null);
});
