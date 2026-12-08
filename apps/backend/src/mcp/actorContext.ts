import { randomBytes } from 'node:crypto';
import type { Actor } from '../authorization/policy.js';

const delegatedActors = new Map<string, Actor>();

// Fastify injection crosses its own async context. Use a one-time, in-memory
// credential to identify the already authenticated actor inside the API route.
export async function withMcpActor<T>(actor: Actor, invoke: (authorization: string) => Promise<T>) {
  const authorization = 'SquadHubMcp ' + randomBytes(32).toString('base64url');
  delegatedActors.set(authorization, actor);
  try {
    return await invoke(authorization);
  } finally {
    delegatedActors.delete(authorization);
  }
}

export function takeMcpActor(authorization: string | undefined) {
  if (!authorization?.startsWith('SquadHubMcp ')) return undefined;
  const actor = delegatedActors.get(authorization);
  delegatedActors.delete(authorization);
  return actor;
}
