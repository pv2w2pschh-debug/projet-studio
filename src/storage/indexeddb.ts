import type { Project } from '../types';
import type { ProjectRepository } from './repository';

type Store = 'projects' | 'assets';
interface StoredAsset { data: ArrayBuffer; type: string }

const memory: Record<Store, Map<string, unknown>> = { projects: new Map(), assets: new Map() };
let available = true;
let opening: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    const fail = () => { available = false; resolve(null); };
    try {
      const request = indexedDB.open('project-studio', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('projects');
        request.result.createObjectStore('assets');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = fail;
    } catch { fail(); }
  });
  return opening;
}

async function run<T>(store: Store, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = (await open())!;
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = op(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

async function put(store: Store, key: string, value: unknown) {
  if (await open()) await run(store, 'readwrite', (s) => s.put(value, key));
  else memory[store].set(key, value);
}
async function read<T>(store: Store, key: string): Promise<T | undefined> {
  return (await open()) ? run(store, 'readonly', (s) => s.get(key)) : (memory[store].get(key) as T | undefined);
}
async function drop(store: Store, key: string) {
  if (await open()) await run(store, 'readwrite', (s) => s.delete(key));
  else memory[store].delete(key);
}

export const localRepository: ProjectRepository = {
  async list() {
    const all = (await open())
      ? await run<Project[]>('projects', 'readonly', (s) => s.getAll())
      : ([...memory.projects.values()] as Project[]);
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  get: (id) => read<Project>('projects', id),
  save: (p) => put('projects', p.id, p),
  async remove(p) {
    for (const t of p.tracks) if (t.clip) await drop('assets', t.clip.assetId);
    await drop('projects', p.id);
  },
  // ArrayBuffer plutôt que Blob : plus fiable sur certains Safari.
  async saveAsset(id, blob) { await put('assets', id, { data: await blob.arrayBuffer(), type: blob.type }); },
  async getAsset(id) {
    const a = await read<StoredAsset>('assets', id);
    return a && new Blob([a.data], { type: a.type });
  },
  removeAsset: (id) => drop('assets', id),
  persistent: () => available,
};
