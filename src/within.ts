/**
 * Sur iOS, un appel au micro, au moteur audio ou au stockage peut ne jamais répondre (autre onglet,
 * interruption). Aucun écran ne doit attendre sans fin.
 */
export class TimeoutError extends Error {
  constructor() { super('délai dépassé'); this.name = 'TimeoutError'; }
}

export function within<T>(promise: Promise<T>, ms: number, late?: (value: T) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let over = false;
    const timer = setTimeout(() => { over = true; reject(new TimeoutError()); }, ms);
    promise.then(
      // une réponse trop tardive est rendue à `late` (ex. refermer un micro qui s'ouvre enfin)
      (v) => { clearTimeout(timer); if (over) late?.(v); else resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}
