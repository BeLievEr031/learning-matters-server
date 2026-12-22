// Subset of admins-frontend/src/features/virtual-lab/core/schema/practical.types.ts.
// Keep in sync with the frontend copy.

import type { z } from 'zod';
import type { practicalSchema } from './practical.schema.js';

/** A validated practical (schema v1). Inferred from the Zod schema so they never drift. */
export type Practical = z.infer<typeof practicalSchema>;
