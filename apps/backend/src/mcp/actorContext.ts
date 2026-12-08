import { AsyncLocalStorage } from 'node:async_hooks';
import type { Actor } from '../authorization/policy.js';

export const mcpActorContext = new AsyncLocalStorage<Actor>();
