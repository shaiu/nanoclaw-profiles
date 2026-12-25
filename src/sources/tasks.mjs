import { execFile } from 'node:child_process';
import path from 'node:path';
import { readFileInside } from '../fs-safe.mjs';

export function lastLogLine(groupsDir, folder, rel) {
  if (typeof rel !== 'string' || !rel) return null;
  const base = path.join(groupsDir, folder);
  const text = readFileInside(base, rel);
  if (text === null) return null;
  const line = text.split('\n').map((l) => l.trim()).filter(Boolean).at(-1);
  if (!line) return null;
  const clean = line.replace(/^[-*]\s+/, '');
  return clean.length > 140 ? `${clean.slice(0, 137)}…` : clean;
}

export function createTaskSource({ ncl, groupsDir, execFileImpl = execFile, timeoutMs = 5000 }) {
  const run = (args) =>
    new Promise((resolve, reject) => {
      execFileImpl(ncl, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
        if (err && !stdout) return reject(err);
        try {
          resolve(JSON.parse(stdout));
        } catch (parseErr) {
          reject(new Error(`ncl returned non-JSON output: ${parseErr.message}`));
        }
      });
    });

  const list = async (args) => {
    const frame = await run(['tasks', 'list', ...args, '--json']);
    if (!frame?.ok) throw new Error(`ncl tasks list failed: ${frame?.error?.message ?? 'unknown error'}`);
    return frame.data ?? [];
  };
  const pick = (row) => ({
    series_id: row.series_id,
    status: row.status,
    schedule: row.schedule,
    runs: row.runs ?? 0,
    failed_runs: row.failed_runs ?? 0,
    last_run: row.last_run ?? null,
    next_run: row.next_run ?? null,
  });

  return {
    async listForGroup(agentGroupId, folder) {
      return (await list(['--group', agentGroupId])).map((row) => ({ ...pick(row), lastLog: lastLogLine(groupsDir, folder, row.log) }));
    },
    // Every agent's tasks in one `ncl` call: each call starts a Node process on the host, so
    // one per agent would be a dozen at once. No prompt, no log line and no question text:
    // `waiting` only says that the task has a question open.
    async listAll() {
      return (await list([])).map((row) => ({ ...pick(row), agentGroupId: row.agent_group_id, waiting: Boolean(row.waiting_on) }));
    },
  };
}
