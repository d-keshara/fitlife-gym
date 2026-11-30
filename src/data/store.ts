import { createLocalGymStore } from '@demo/data';
import { STORE_KEY, STORE_VERSION } from '../config.ts';
import { buildSeed } from './seed.ts';

// The demo runs on browser storage. A real client build swaps this line for
// the Supabase adapter; no screen changes.
export const store = createLocalGymStore({ key: STORE_KEY, version: STORE_VERSION, seed: buildSeed });
