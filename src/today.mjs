// The owner's look at the last few days: what the agents did, what they asked and what went wrong,
// as counts, and whether the parts that are watched work now. A plugin hands over the counts already
// in words; nothing here can hold a message.
import { dayLabel } from './present/format.mjs';
import { dayKey, formatWhen } from './present/schedule.mjs';
import { callHook, hasHook } from './plugins.mjs';
import { section } from './profile.mjs';

const INSTALL = { folder: 'install' };
const DAYS = 7;
export const KINDS = ['done', 'asked', 'problems'];

/** The last `n` calendar days in the timezone, today first. */
export function lastDays(n, timezone, now) {
  const [y, m, d] = dayKey(now, timezone).split('-').map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - 1, d - i)).toISOString().slice(0, 10));
}

function describeHealth(rows, { timezone, now }) {
  const items = rows.map((r) => {
    const at = Date.parse(r.checkedAt ?? '');
    const late = r.lateAfterMinutes ? !(now.getTime() - at <= r.lateAfterMinutes * 60_000) : false;
    return { name: String(r.name), ok: r.ok === true, late, at: Number.isNaN(at) ? 0 : at };
  });
  const when = (ms) => (ms ? formatWhen(new Date(ms).toISOString(), { timezone, now }) : 'never');
  return {
    total: items.length,
    checked: when(Math.max(0, ...items.map((i) => i.at))),
    bad: items.filter((i) => i.late || !i.ok).map((i) => ({ name: i.name, text: i.late ? (i.at ? `Hasn't reported since ${when(i.at)}` : 'Has never reported') : `Reported a problem ${when(i.at)}` })),
  };
}

export async function buildToday({ config, plugins, now = new Date(), log = () => {} }) {
  const timezone = config.timezone;
  if (!hasHook(plugins, 'today')) return { ok: true, data: null };
  return section('today', INSTALL, log, async () => {
    const dates = lastDays(DAYS, timezone, now);
    const answer = await callHook(plugins, 'today', [{ days: [...dates].reverse(), timezone }], { log });
    if (!answer) throw new Error('plugin hook today gave no answer');
    const byDate = new Map(answer.days.map((d) => [d.date, d]));
    const days = dates.map((date) => {
      const lists = Object.fromEntries(KINDS.map((kind) => [kind, (byDate.get(date)?.[kind] ?? [])
        .map((i) => ({ name: String(i.name), count: Number(i.count), last: i.last ? formatWhen(i.last, { timezone, now }) : null, at: Date.parse(i.last ?? '') || 0 }))
        .sort((a, b) => b.at - a.at || a.name.localeCompare(b.name))]));
      return { label: dayLabel(date), ...lists, totals: Object.fromEntries(KINDS.map((k) => [k, lists[k].reduce((n, i) => n + i.count, 0)])) };
    });
    return { today: days[0], earlier: days.slice(1), health: answer.health ? describeHealth(answer.health, { timezone, now }) : null, link: answer.link ?? null };
  });
}
