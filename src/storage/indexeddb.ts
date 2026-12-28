import { assetIds, migrate, type Project } from '../types';
import { TimeoutError, within } from '../within';
import { SaveConflict, type ProjectRepository, type TakeChunk, type TakeInfo } from './repository';

type Store = 'projects' | 'assets';
interface StoredAsset { data: ArrayBuffer; type: string }

const memory: Record<Store, Map<string, unknown>> = { projects: new Map(), assets: new Map() };
/** vrai seulement si IndexedDB n'a jamais pu s'ouvrir (navigation bloquée) */
let memoryOnly = false;
let everOpened = false;
let opening: Promise<IDBDatabase> | null = null;

function connect(): Promise<IDBDatabase> {
  if (opening) return opening;
  const attempt: Promise<IDBDatabase> = new Promise((resolve, reject) => {
    const request = indexedDB.open('project-studio', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('projects');
      request.result.createObjectStore('assets');
    };
    request.onsuccess = () => {
      const db = request.result;
      // fermée par le navigateur (iOS en arrière-plan) ou par une mise à jour : on rouvrira
      const forget = () => { opening = null; };
      db.onclose = forget;
      db.onversionchange = () => { db.close(); forget(); };
      everOpened = true;
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
  // un autre onglet figé peut bloquer l'ouverture ; une réponse tardive est refermée
  const limited = within(attempt, 8000, (db) => db.close());
  limited.catch(() => { if (opening === limited) opening = null; });
  opening = limited;
  return limited;
}

/** null : pas de stockage durable sur ce navigateur, on reste en mémoire. */
async function database(): Promise<IDBDatabase | null> {
  if (memoryOnly) return null;
  let failure: unknown;
  for (let i = 0; i < 3; i++) {
    try { return await connect(); }
    catch (e) {
      // base occupée par un autre onglet : elle existe, on ne la remplace pas par la mémoire
      if (e instanceof TimeoutError) throw e;
      failure = e;
    }
  }
  // une base déjà ouverte qui ne répond plus n'est pas remplacée en silence par la mémoire
  if (everOpened) throw failure;
  memoryOnly = true;
  return null;
}

/** erreurs d'une connexion perdue : elles valent une réouverture (pas un stockage plein) */
const LOST = ['InvalidStateError', 'UnknownError', 'TransactionInactiveError', 'AbortError'];

/** Exécute une transaction ; rouvre la base et recommence une fois si la connexion est perdue. */
async function transact<T>(stores: Store[], mode: IDBTransactionMode,
  op: (tx: IDBTransaction, fail: (e: Error) => void) => () => T): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const db = (await database())!;
    const connection = opening;
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(stores, mode);
        let failure: Error | null = null;
        const result = op(tx, (e) => { failure = e; tx.abort(); });
        // abandonnée plutôt que laissée en attente : elle ne s'écrira pas plus tard
        const timer = setTimeout(() => { failure = new TimeoutError(); try { tx.abort(); } catch { /* déjà finie */ } },
          mode === 'readonly' ? 8000 : 20000);
        tx.oncomplete = () => { clearTimeout(timer); resolve(result()); };
        tx.onabort = () => {
          clearTimeout(timer);
          reject(failure ?? tx.error ?? new DOMException('transaction interrompue', 'AbortError'));
        };
      });
    } catch (e) {
      if (attempt > 0 || !LOST.includes((e as Error).name)) throw e;
      if (opening === connection) opening = null;
      try { db.close(); } catch { /* déjà fermée */ }
    }
  }
}

const one = <T>(store: Store, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>) =>
  transact<T>([store], mode, (tx) => { const request = op(tx.objectStore(store)); return () => request.result; });

async function read<T>(store: Store, key: string): Promise<T | undefined> {
  return (await database()) ? one(store, 'readonly', (s) => s.get(key)) : (memory[store].get(key) as T | undefined);
}
async function drop(store: Store, key: string) {
  if (await database()) await one(store, 'readwrite', (s) => s.delete(key));
  else memory[store].delete(key);
}

/** La version attendue est vérifiée dans la transaction d'écriture : aucun onglet ne passe entre les deux. */
function check(stored: Project | undefined, base: number | null): void {
  if (base === null) return;
  if (!stored) throw new SaveConflict('deleted');
  if ((stored.rev ?? 0) !== base) throw new SaveConflict('changed');
}

const unused = (ids: string[], projects: Project[]) => {
  const used = new Set(projects.map(migrate).flatMap(assetIds));
  return ids.filter((id) => !used.has(id));
};

/* Les prises en cours vont dans le magasin « assets » sous des clés « take:… » : la base garde
   la même version, et les versions précédentes de l'application continuent de l'ouvrir. */
const infoKey = (id: string) => `take:${id}:info`;
const range = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}\uffff`);

export const localRepository: ProjectRepository = {
  async list() {
    const all = (await database())
      ? await one<Project[]>('projects', 'readonly', (s) => s.getAll())
      : ([...memory.projects.values()] as Project[]);
    return all.map(migrate).sort((a, b) => b.updatedAt - a.updatedAt);
  },
  get: async (id) => { const p = await read<Project>('projects', id); return p && migrate(p); },
  async save(p, base) {
    const rev = (base ?? 0) + 1;
    if (!(await database())) {
      check(memory.projects.get(p.id) as Project | undefined, base);
      memory.projects.set(p.id, { ...p, rev });
      return rev;
    }
    await transact(['projects'], 'readwrite', (tx, fail) => {
      const store = tx.objectStore('projects');
      const current = store.get(p.id);
      current.onsuccess = () => {
        try { check(current.result as Project | undefined, base); store.put({ ...p, rev }, p.id); }
        catch (e) { fail(e as Error); }
      };
      return () => undefined;
    });
    return rev;
  },
  async revision(id) {
    const p = await read<Project>('projects', id);
    return p ? p.rev ?? 0 : null;
  },
  async remove(p) {
    await drop('projects', p.id);
    await this.removeUnused([...new Set([...(p.assets ?? []), ...assetIds(p)])]);
  },
  async removeUnused(ids) {
    if (!(await database())) {
      for (const id of unused(ids, [...memory.projects.values()] as Project[])) memory.assets.delete(id);
      return;
    }
    await transact(['projects', 'assets'], 'readwrite', (tx) => {
      const projects = tx.objectStore('projects').getAll();
      projects.onsuccess = () => {
        for (const id of unused(ids, projects.result as Project[])) tx.objectStore('assets').delete(id);
      };
      return () => undefined;
    });
  },
  // ArrayBuffer plutôt que Blob : plus fiable sur certains Safari.
  async saveAsset(id, blob) {
    const value = { data: await blob.arrayBuffer(), type: blob.type };
    if (await database()) await one('assets', 'readwrite', (s) => s.put(value, id));
    else memory.assets.set(id, value);
  },
  async getAsset(id) {
    const a = await read<StoredAsset>('assets', id);
    return a && new Blob([a.data], { type: a.type });
  },
  async hasAsset(id) {
    return (await database()) ? (await one('assets', 'readonly', (s) => s.count(id))) > 0 : memory.assets.has(id);
  },
  removeAsset: (id) => drop('assets', id),
  async writeTake(info, seq, chunk) {
    if (!(await database())) return; // sans stockage durable, rien à protéger
    await transact(['assets'], 'readwrite', (tx) => {
      const store = tx.objectStore('assets');
      store.put(info, infoKey(info.id));
      store.put(chunk, `take:${info.id}:chunk:${String(seq).padStart(7, '0')}`);
      return () => undefined;
    });
  },
  async takes() {
    if (!(await database())) return [];
    const all = await one<unknown[]>('assets', 'readonly', (s) => s.getAll(range('take:')));
    return all.filter((v): v is TakeInfo => !!(v as TakeInfo).projectId);
  },
  async takeChunks(id) {
    if (!(await database())) return [];
    return one<TakeChunk[]>('assets', 'readonly', (s) => s.getAll(range(`take:${id}:chunk:`)));
  },
  async dropTake(id) {
    if (await database()) await one('assets', 'readwrite', (s) => s.delete(range(`take:${id}:`)));
  },
  persistent: () => !memoryOnly,
};
