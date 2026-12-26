import { openReadOnly } from '../db.mjs';

// NanoClaw's own reading of "up" (its getRunningSessions): idle is a live container between turns.
const RUNNING = new Set(['running', 'idle']);

export function createNanoclawSource(dbPath) {
  let db = null;
  const all = (sql, ...params) => {
    try {
      db ??= openReadOnly(dbPath);
      return db.prepare(sql).all(...params);
    } catch (err) {
      try { db?.close(); } catch {}
      db = null;
      throw err;
    }
  };
  return {
    listAgentGroups() {
      return all('SELECT id, name, folder FROM agent_groups ORDER BY name').map((r) => ({ id: r.id, name: r.name, folder: r.folder }));
    },
    getContainerConfig(agentGroupId) {
      const [row] = all('SELECT * FROM container_configs WHERE agent_group_id = ?', agentGroupId);
      if (!row) return null;
      let mcpServers = {};
      try {
        const parsed = JSON.parse(row.mcp_servers);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) mcpServers = parsed;
      } catch {}
      // Which of NanoClaw's shared skills this agent gets: a list of names, or all of them.
      let skills = 'all';
      try {
        const parsed = JSON.parse(row.skills);
        if (Array.isArray(parsed)) skills = parsed.filter((s) => typeof s === 'string');
      } catch {}
      return { assistantName: row.assistant_name ?? null, timezone: row.timezone ?? null, mcpServers, skills };
    },
    getRoles(userId) {
      return all('SELECT role, agent_group_id FROM user_roles WHERE user_id = ?', userId).map((r) => ({ role: r.role, agentGroupId: r.agent_group_id ?? null }));
    },
    getMemberships(userId) {
      return all('SELECT agent_group_id FROM agent_group_members WHERE user_id = ?', userId).map((r) => r.agent_group_id);
    },
    listSessions(agentGroupId) {
      return all('SELECT id, last_active, created_at, container_status FROM sessions WHERE agent_group_id = ?', agentGroupId)
        .map((r) => ({ id: r.id, lastActive: r.last_active ?? null, createdAt: r.created_at, running: RUNNING.has(r.container_status) }));
    },
    // Every chat an agent is wired to, one row per chat and agent. `SELECT m.*` because
    // denied_at and detached_at arrived in later NanoClaw migrations. The platform id is
    // a phone number or a group address, so it stops here and never leaves this function.
    listChats() {
      return all(`SELECT m.*, w.agent_group_id, w.engage_mode, w.engage_pattern, w.sender_scope, w.ignored_message_policy
                    FROM messaging_group_agents w JOIN messaging_groups m ON m.id = w.messaging_group_id
                   ORDER BY w.priority DESC, m.name`).map((r) => ({
        agentGroupId: r.agent_group_id,
        channel: r.channel_type,
        name: r.name ?? null,
        isGroup: Boolean(r.is_group),
        denied: Boolean(r.denied_at),
        detached: Boolean(r.detached_at),
        engageMode: r.engage_mode,
        engagePattern: r.engage_pattern ?? null,
        senderScope: r.sender_scope,
        ignoredMessagePolicy: r.ignored_message_policy,
      }));
    },
    countUnansweredChats() {
      const [row] = all('SELECT count(*) AS n FROM messaging_groups WHERE id NOT IN (SELECT messaging_group_id FROM messaging_group_agents)');
      return row.n;
    },
    close() {
      try { db?.close(); } catch {}
      db = null;
    },
  };
}
