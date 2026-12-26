// The owner's view across all agents: every job in one list, every chat and who answers in it,
// and what the install may do by itself. Each part fails on its own, like a profile's sections.
import { agentTimezone, section } from './profile.mjs';
import { callHook, hasHook } from './plugins.mjs';
import { channelLabel, chatName, describeAnswering } from './present/chats.mjs';
import { describeRoutine, humanizeTaskId } from './present/schedule.mjs';

const INSTALL = { folder: 'install' };

export async function buildJobs(agents, { config, sources, now = new Date(), log = () => {} }) {
  let restarting = false;
  const jobs = await section('jobs', INSTALL, log, async () => {
    const byId = new Map(agents.map((a) => [a.id, a]));
    const timezones = new Map(agents.map((a) => [a.id, agentTimezone(sources.nanoclaw.getContainerConfig(a.id), config)]));
    const recurring = [];
    const once = [];
    const { rows, missing } = await sources.tasks.listAll([...byId.keys()], { log }).catch((err) => {
      restarting = Boolean(err.unreachable);
      throw err;
    });
    for (const row of rows) {
      const agent = byId.get(row.agentGroupId);
      if (!agent) continue; // a hidden agent's task
      const timezone = timezones.get(agent.id);
      const oneOff = !row.schedule || row.schedule === 'once';
      const { lastLog, ...routine } = describeRoutine(row, { timezone, now });
      const item = {
        ...routine,
        name: oneOff ? humanizeTaskId(row.series_id, 'Unnamed reminder') : routine.name,
        agent: { folder: agent.folder, name: agent.name },
        waiting: row.waiting,
        failures: row.failed_runs > 0 ? `${row.failed_runs} of ${Math.max(row.runs, row.failed_runs)} runs failed` : null,
        timezone: timezone === config.timezone ? null : timezone,
        sortKey: row.next_run ? Date.parse(row.next_run) : Infinity,
      };
      (oneOff ? once : recurring).push(item);
    }
    const order = (a, b) => Number(a.paused) - Number(b.paused) || a.sortKey - b.sortKey || a.name.localeCompare(b.name);
    return { recurring: recurring.sort(order), once: once.sort(order), missing: missing.map((id) => byId.get(id).name), timezone: config.timezone };
  });
  return restarting ? { ...jobs, restarting } : jobs;
}

// A hook that exists and answers nothing has failed (callHook logs it and moves on), and the page
// must say so: "0 switches" would read as "nothing is allowed".
async function fromHook(name, plugins, log, shape) {
  if (!hasHook(plugins, name)) return null;
  return section(name, INSTALL, log, async () => {
    const answer = await callHook(plugins, name, [], { log });
    if (!answer) throw new Error(`plugin hook ${name} gave no answer`);
    return shape(answer);
  });
}

export async function buildChats(agents, { sources, plugins, log = () => {} }) {
  const [answered, readOnly, autonomy] = await Promise.all([
    section('chats', INSTALL, log, () => {
      const rows = sources.nanoclaw.listChats();
      const withChats = agents.map((a) => ({
        folder: a.folder,
        name: a.name,
        chats: rows.filter((r) => r.agentGroupId === a.id).map((r) => ({
          name: chatName(r),
          channel: channelLabel(r.channel),
          isGroup: r.isGroup,
          answers: describeAnswering(r),
          off: r.denied || r.detached,
        })),
      }));
      return {
        agents: withChats.filter((a) => a.chats.length),
        noChat: withChats.filter((a) => !a.chats.length).map((a) => a.name),
        unanswered: sources.nanoclaw.countUnansweredChats(),
      };
    }),
    fromHook('watchedChats', plugins, log, (w) => ({ watched: Number(w.watched), known: Number(w.known), note: w.note ?? null })),
    fromHook('autonomy', plugins, log, (a) => ({
      items: a.items.map((i) => ({ name: String(i.name), detail: i.detail ?? null, state: i.state, limit: i.limit ?? null, undo: i.undo ?? null })),
      note: a.note ?? null,
    })),
  ]);
  return { answered, readOnly, autonomy };
}
