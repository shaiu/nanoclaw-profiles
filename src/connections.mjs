// The owner's view of what the agents are connected to and what they know how to do.
//
// "Worked" is said only where a recorded call shows it. A connector that is set up but has no
// recorded result says exactly that: being listed in the settings proves nothing.
import { describeCapabilities, globToRegExp, serversOf } from './present/capabilities.mjs';
import { dayLabel, humanizeSlug } from './present/format.mjs';
import { formatWhen } from './present/schedule.mjs';
import { callHook, hasHook, resolveToolsVia } from './plugins.mjs';
import { section } from './profile.mjs';

const INSTALL = { folder: 'install' };
const RECENT_MS = 7 * 86_400_000;
const time = (v) => { const t = Date.parse(v ?? ''); return Number.isNaN(t) ? 0 : t; };
const latest = (rows, field) => Math.max(0, ...rows.map((r) => time(r[field])));

/** `mcp__<server>__<tool>` as a server for describeCapabilities, or null. */
function asServer(qualified) {
  const m = /^mcp__(.+?)__(.+)$/.exec(String(qualified));
  return m ? { name: m[1], tools: [m[2]] } : null;
}

/** What the recorded calls show about one connector. */
export function connectorState(rows, { timezone, now }) {
  const when = (ms) => formatWhen(new Date(ms).toISOString(), { timezone, now });
  const ok = latest(rows, 'lastOk');
  const failed = latest(rows, 'lastFailed');
  const used = latest(rows, 'lastUsed');
  if (failed > ok) {
    return { state: 'failed', text: `The latest call didn't go through, ${when(failed)}. ${ok ? `Last worked ${when(ok)}.` : 'No call on record has worked yet.'}` };
  }
  if (ok) return { state: 'worked', text: `Last worked ${when(ok)}`, recent: now.getTime() - ok < RECENT_MS };
  if (used) return { state: 'unknown', text: `Last used ${when(used)}. Whether it worked wasn't recorded.` };
  return { state: 'unused', text: 'No use on record' };
}

async function readUse(plugins, log) {
  if (!hasHook(plugins, 'agentUse')) return null;
  const answer = await callHook(plugins, 'agentUse', [], { log });
  if (!answer) throw new Error('plugin hook agentUse gave no answer');
  return answer;
}

export async function buildConnections(agents, { config, sources, plugins, catalogue, now = new Date(), log = () => {} }) {
  const timezone = config.timezone;
  const use = await section('agentUse', INSTALL, log, () => readUse(plugins, log));
  // Without the record nothing below may look unused, so its absence is said and not drawn as "never".
  const recorded = use.ok && use.data !== null;
  const ids = new Set(agents.map((a) => a.id));
  const tools = recorded ? use.data.tools.filter((r) => ids.has(r.agentGroupId)) : [];
  const opened = recorded ? use.data.skills.filter((r) => ids.has(r.agentGroupId)) : [];
  const apps = new Map(plugins.flatMap((p) => Object.entries(p.connectors ?? {}))
    .map(([service, c]) => [service, { app: c.app ?? c, only: c.only?.map(globToRegExp) ?? null }]));
  const words = Object.assign({}, ...plugins.map((p) => p.skillWords ?? {}));

  const [connectors, skills] = await Promise.all([
    section('connectors', INSTALL, log, () => {
      const byService = new Map();
      for (const agent of agents) {
        const servers = serversOf(sources.nanoclaw.getContainerConfig(agent.id)?.mcpServers ?? {}, (n, c) => resolveToolsVia(plugins, n, c, log));
        for (const { service } of describeCapabilities(servers, catalogue).can) {
          const s = byService.get(service) ?? { agents: [], rows: [] };
          s.agents.push({ folder: agent.folder, name: agent.name });
          byService.set(service, s);
        }
      }
      for (const row of tools) {
        const server = asServer(row.name);
        const service = server && describeCapabilities([server], catalogue).can[0]?.service;
        // `only`: a service can mix calls to the app with reads of the install's own records, and
        // those prove nothing about the app. A service that no agent has any more is left out.
        const only = apps.get(service)?.only;
        if (!only || only.some((re) => re.test(server.tools[0]))) byService.get(service)?.rows.push(row);
      }
      const items = [...byService].map(([service, s]) => ({
        name: service,
        app: apps.get(service)?.app ?? null,
        agents: s.agents,
        ...(recorded ? connectorState(s.rows, { timezone, now }) : { state: 'unrecorded', text: null }),
      })).sort((a, b) => a.name.localeCompare(b.name));
      // With no plugin naming outside apps, every service is shown as a connector.
      const outside = apps.size ? items.filter((i) => i.app) : items;
      return { outside, own: items.filter((i) => !outside.includes(i)), recorded, broken: !use.ok };
    }),
    section('skills', INSTALL, log, () => ({
      recorded,
      broken: !use.ok,
      since: recorded && use.data.skillsSince ? dayLabel(use.data.skillsSince) : null,
      agents: agents.map((agent) => {
        const at = new Map(opened.filter((r) => r.agentGroupId === agent.id).map((r) => [r.name, time(r.lastUsed)]));
        const skills = sources.skills(agent.folder, sources.nanoclaw.getContainerConfig(agent.id)?.skills ?? 'all').map((s) => ({
          name: words[s.id]?.name ?? humanizeSlug(s.id),
          detail: words[s.id]?.detail ?? s.description,
          at: at.get(s.id) ?? 0,
          opened: at.get(s.id) ? formatWhen(new Date(at.get(s.id)).toISOString(), { timezone, now }) : null,
        }));
        return { folder: agent.folder, name: agent.name, skills: skills.sort((a, b) => b.at - a.at || a.name.localeCompare(b.name)) };
      }).filter((a) => a.skills.length),
    })),
  ]);
  return { connectors, skills };
}
