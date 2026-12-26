import { localRepository } from './indexeddb';
export { SaveConflict } from './repository';
import type { ProjectRepository } from './repository';

/** Point unique à changer pour brancher Supabase (voir docs/SUPABASE.md). */
export const repository: ProjectRepository = localRepository;
