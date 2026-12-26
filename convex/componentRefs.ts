import { componentsGeneric } from 'convex/server';
import type { ComponentApi as AgentApi } from '@convex-dev/agent/_generated/component.js';
import type { ComponentApi as R2Api } from '@convex-dev/r2/_generated/component.js';

// Package-provided component types keep offline checks useful before server codegen.
// Names match convex.config.ts. Normal `convex dev` generates the same references.
export const componentRefs = componentsGeneric() as unknown as { agent: AgentApi<'agent'>; r2: R2Api<'r2'> };
