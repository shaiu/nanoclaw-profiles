import { createNanoclawSource } from './nanoclaw.mjs';
import { readAgentCard } from './card.mjs';
import { readMemory } from './memory.mjs';
import { listSkills } from './skills.mjs';
import { createTaskSource } from './tasks.mjs';
import { createActivitySource } from './activity.mjs';
import { createUsageSource } from './usage.mjs';

export function createSources(config) {
  return {
    nanoclaw: createNanoclawSource(config.dbPath),
    card: (folder) => readAgentCard(config.groupsDir, folder),
    memory: (folder) => readMemory(config.groupsDir, folder),
    skills: (folder, shared) => listSkills({ groupsDir: config.groupsDir, sharedDir: config.sharedSkillsDir }, folder, shared),
    tasks: createTaskSource({ ncl: config.ncl, groupsDir: config.groupsDir, timeoutMs: config.nclTimeoutMs }),
    activity: createActivitySource({ sessionsDir: config.sessionsDir }),
    usage: createUsageSource({ sessionsDir: config.sessionsDir }),
  };
}
