import fs from 'node:fs';
import path from 'node:path';
import { readFileInside, realDirInside } from '../fs-safe.mjs';

const NAME = /^[A-Za-z0-9_.-]{1,120}$/;

function dirNames(dir) {
  try {
    return fs.readdirSync(dir).filter((n) => NAME.test(n) && !n.startsWith('.')).sort();
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

/** The first sentence of a SKILL.md's one-line `description`, cut at 160 characters, or null. */
export function firstSentence(skillMd) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skillMd ?? '')?.[1];
  const raw = front && /^description:[ \t]*(.+)$/m.exec(front)?.[1]?.trim();
  if (!raw || /^[|>]/.test(raw)) return null;
  const text = raw.replace(/^(["'])(.*)\1$/, '$2');
  const sentence = /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
  return sentence.length > 160 ? `${sentence.slice(0, 157)}…` : sentence;
}

/**
 * The skills one agent can open: those of the plugins in its group folder, and the ones NanoClaw
 * shares with it (`shared` is the `skills` column of its container config: a list, or 'all').
 */
export function listSkills({ groupsDir, sharedDir }, folder, shared = 'all') {
  const groupDir = path.join(groupsDir, folder);
  const found = new Map();
  const add = (base, rel) => {
    const id = path.basename(rel);
    const text = readFileInside(base, path.join(rel, 'SKILL.md'));
    if (text !== null && !found.has(id)) found.set(id, { id, description: firstSentence(text) });
  };
  const plugins = realDirInside(groupDir, 'plugins');
  for (const plugin of plugins ? dirNames(plugins) : []) {
    const dir = realDirInside(groupDir, path.join('plugins', plugin, 'skills'));
    if (dir) for (const id of dirNames(dir)) add(groupDir, path.join('plugins', plugin, 'skills', id));
  }
  const available = dirNames(sharedDir);
  for (const id of shared === 'all' ? available : available.filter((n) => shared.includes(n))) add(sharedDir, id);
  return [...found.values()].sort((a, b) => a.id.localeCompare(b.id));
}
