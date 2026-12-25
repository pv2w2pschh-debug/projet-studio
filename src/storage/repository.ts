import type { Project } from '../types';

/** Contrat de persistance : IndexedDB aujourd'hui, Supabase plus tard. */
export interface ProjectRepository {
  list(): Promise<Project[]>;
  get(id: string): Promise<Project | undefined>;
  save(project: Project): Promise<void>;
  remove(project: Project): Promise<void>;
  saveAsset(id: string, blob: Blob): Promise<void>;
  getAsset(id: string): Promise<Blob | undefined>;
  removeAsset(id: string): Promise<void>;
  /** false si les données ne survivront pas à la fermeture de la page */
  persistent(): boolean;
}
