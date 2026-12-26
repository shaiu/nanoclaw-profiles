import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildToday, lastDays } from '../src/today.mjs';
import { renderToday } from '../src/web/pages.mjs';

const config = { timezone: 'Asia/Jerusalem' };
const now = new Date('2026-09-15T22:30:00Z'); // already the 16th in Jerusalem
const answer = {
  days: [
    { date: '2026-09-16', done: [{ name: 'Filed an <invoice>', count: 2, last: '2026-09-15T21:40:00Z' }, { name: 'Sent a brief', count: 1, last: '2026-09-15T22:00:00Z' }], asked: [], problems: [] },
    { date: '2026-09-14', done: [], asked: [{ name: 'Offered to do something', count: 3, last: '2026-09-14T08:00:00Z' }], problems: [{ name: 'You corrected it', count: 1, last: null }] },
    { date: '2026-08-01', done: [{ name: 'TOO OLD', count: 9 }] },
  ],
  health: [
    { name: 'Server check', ok: true, checkedAt: '2026-09-15T22:20:00Z', lateAfterMinutes: 60 },
    { name: 'Outside check', ok: true, checkedAt: '2026-09-15T12:00:00Z', lateAfterMinutes: 180 },
    { name: 'Calendar watch', ok: false, checkedAt: '2026-09-15T22:10:00Z' },
    { name: 'Parking', ok: true, checkedAt: '2026-09-10T12:00:00Z' },
  ],
  link: { label: 'What it saved', url: 'https://example.com/kpi' },
};
const build = (today) => buildToday({ config, plugins: today ? [{ name: 't', today }] : [], now });

test('days follow the install timezone, today first, and cross a month', () => {
  assert.deepEqual(lastDays(3, 'Asia/Jerusalem', now), ['2026-09-16', '2026-09-15', '2026-09-14']);
  assert.deepEqual(lastDays(2, 'UTC', new Date('2026-10-01T09:00:00Z')), ['2026-10-01', '2026-09-30']);
});

test('today, the six days before, and the newest thing first', async () => {
  let asked;
  const { data } = await build(async (args) => { asked = args; return answer; });
  assert.deepEqual([asked.days[0], asked.days.at(-1), asked.days.length, asked.timezone], ['2026-09-10', '2026-09-16', 7, 'Asia/Jerusalem']);
  assert.deepEqual(data.today.done.map((i) => i.name), ['Sent a brief', 'Filed an <invoice>']);
  assert.deepEqual(data.today.totals, { done: 3, asked: 0, problems: 0 });
  assert.equal(data.earlier.length, 6);
  assert.deepEqual(data.earlier[1].totals, { done: 0, asked: 3, problems: 1 });
  assert.ok(!JSON.stringify(data).includes('TOO OLD'));
});

test('a part that failed and a check that went quiet are both named', async () => {
  const { data } = await build(async () => answer);
  assert.deepEqual(data.health.bad, [
    { name: 'Outside check', text: "Hasn't reported since yesterday at 15:00" },
    { name: 'Calendar watch', text: 'Reported a problem today at 01:10' },
  ]);
  const never = await build(async () => ({ ...answer, health: [{ name: 'Server check', ok: true, checkedAt: null, lateAfterMinutes: 60 }] }));
  assert.equal(never.data.health.bad[0].text, 'Has never reported');
});

test('the page: counts, escaping, and empty parts said in words', async () => {
  const html = renderToday(await build(async () => answer));
  for (const text of ['2 of 4 watched parts need a look.', 'Filed an &lt;invoice&gt;', '2 times', 'No questions today.', 'Nothing on record today.', '0 done, 3 asked, 1 went wrong', 'href="https://example.com/kpi"', 'Wed 16 Sep']) {
    assert.ok(html.includes(text), text);
  }
  const fine = renderToday(await build(async () => ({ days: [], health: [answer.health[0]], link: { label: 'x', url: 'javascript:alert(1)' } })));
  assert.ok(fine.includes('The one watched part works.') && fine.includes('Nothing yet today.') && !fine.includes('javascript:'));
});

test('a failed read is said, and never drawn as a quiet day', async () => {
  const down = await build(async () => { throw new Error('db down'); });
  assert.deepEqual(down, { ok: false });
  const html = renderToday(down);
  assert.ok(html.includes("Couldn't load right now") && !html.includes('Nothing yet today'));
  assert.ok(renderToday(await build(null)).includes("doesn't record what its agents do"));
});
