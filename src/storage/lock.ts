/**
 * Signale aux autres onglets qu'un projet est ouvert ici (verrou partagé), pour qu'ils
 * n'effacent pas un audio que l'annulation de cet onglet peut encore rétablir.
 * Sans l'API Web Locks (Safari avant 15.4), rien n'est signalé.
 */
let release: (() => Promise<unknown>) | null = null;
const name = (id: string) => `ps-open-${id}`;

export async function closeProjectLock(): Promise<void> {
  const current = release;
  release = null;
  await current?.();
}

export function holdProjectLock(id: string): void {
  if (!navigator.locks) return;
  let done: () => void = () => {};
  const held = new Promise<void>((resolve) => { done = resolve; });
  const request = navigator.locks.request(name(id), { mode: 'shared' }, () => held).catch(() => undefined);
  release = () => { done(); return request; };
}

/** À appeler quand cet onglet ne tient pas le verrou du projet. */
export async function openElsewhere(id: string): Promise<boolean> {
  if (!navigator.locks) return false;
  const state = await navigator.locks.query();
  return (state.held ?? []).some((l) => l.name === name(id));
}

/** Signale qu'une prise est en cours d'écriture ici, pour qu'un autre onglet ne la « récupère » pas. */
export function holdTakeLock(id: string): () => Promise<unknown> {
  if (!navigator.locks) return async () => {};
  let done: () => void = () => {};
  const held = new Promise<void>((resolve) => { done = resolve; });
  const request = navigator.locks.request(`ps-take-${id}`, () => held).catch(() => undefined);
  return () => { done(); return request; };
}

export async function takeHeld(id: string): Promise<boolean> {
  if (!navigator.locks) return false;
  const state = await navigator.locks.query();
  return (state.held ?? []).some((l) => l.name === `ps-take-${id}`);
}

/** Un seul onglet range une prise interrompue. Faux si un autre s'en occupe déjà. */
export async function withRecoveryLock(id: string, work: () => Promise<void>): Promise<boolean> {
  if (!navigator.locks) { await work(); return true; }
  return navigator.locks.request(`ps-recover-${id}`, { ifAvailable: true }, async (lock) => {
    if (!lock) return false;
    await work();
    return true;
  });
}
