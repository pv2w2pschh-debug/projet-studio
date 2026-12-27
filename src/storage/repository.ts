import type { Project } from '../types';

/** Le projet a été modifié ou supprimé ailleurs (autre onglet) depuis son chargement. */
export class SaveConflict extends Error {
  constructor(readonly reason: 'changed' | 'deleted') { super(reason); this.name = 'SaveConflict'; }
}

/** Description d'une prise en cours d'enregistrement, écrite avec ses premiers échantillons. */
export interface TakeInfo {
  id: string;
  projectId: string;
  trackId: string;
  /** position du début de la lecture sur la timeline (s) */
  from: number;
  /** décalage (s) entre le premier échantillon et cette position ; positif : à rogner */
  offset: number;
  /** fréquence des échantillons PCM */
  rate: number;
}

/** Morceau de prise : échantillons 16 bits, ou fragment du fichier de secours. */
export interface TakeChunk { kind: 'pcm' | 'media'; data: ArrayBuffer; type?: string }

/** Contrat de persistance : IndexedDB aujourd'hui, Supabase plus tard. */
export interface ProjectRepository {
  list(): Promise<Project[]>;
  get(id: string): Promise<Project | undefined>;
  /**
   * Enregistre seulement si la version stockée est toujours `base` (null : nouveau projet).
   * Renvoie la nouvelle version, ou lève SaveConflict sans rien écrire.
   */
  save(project: Project, base: number | null): Promise<number>;
  /** version stockée, null si le projet n'existe plus */
  revision(id: string): Promise<number | null>;
  hasAsset(id: string): Promise<boolean>;
  /** efface ceux de ces audios qu'aucun projet n'utilise */
  removeUnused(ids: string[]): Promise<void>;
  remove(project: Project): Promise<void>;
  saveAsset(id: string, blob: Blob): Promise<void>;
  getAsset(id: string): Promise<Blob | undefined>;
  removeAsset(id: string): Promise<void>;
  /** ajoute un morceau à la prise en cours (la description est réécrite avec lui) */
  writeTake(info: TakeInfo, seq: number, chunk: TakeChunk): Promise<void>;
  /** prises qui n'ont pas été rangées dans leur projet */
  takes(): Promise<TakeInfo[]>;
  takeChunks(id: string): Promise<TakeChunk[]>;
  dropTake(id: string): Promise<void>;
  /** false si les données ne survivront pas à la fermeture de la page */
  persistent(): boolean;
}
