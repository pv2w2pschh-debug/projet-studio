/**
 * Surveille une prise en cours : appel, Siri, changement d'application, micro débranché
 * ou moteur audio suspendu. `onInterrupt` n'est appelé qu'une fois.
 */
export function watchInterruption(
  ctx: AudioContext,
  stream: MediaStream,
  /** instant (performance.now) des derniers échantillons reçus, si la capture le permet */
  heardAt: (() => number) | undefined,
  onInterrupt: () => void,
): () => void {
  const track = stream.getAudioTracks()[0];
  let done = false;
  let muted = 0;
  let silent = 0;
  const dispose = () => {
    done = true;
    clearInterval(timer);
    ctx.removeEventListener('statechange', state);
    track?.removeEventListener('ended', fire);
    document.removeEventListener('visibilitychange', hidden);
    window.removeEventListener('pagehide', fire);
  };
  const fire = () => {
    if (done) return;
    dispose();
    onInterrupt();
  };
  const state = () => { if (ctx.state !== 'running') fire(); };
  const tick = () => {
    state();
    if (!track || track.readyState === 'ended') fire();
    // une coupure très brève du micro est tolérée : deux contrôles de suite
    muted = track?.muted ? muted + 1 : 0;
    const heard = heardAt?.() ?? 0;
    silent = heard && performance.now() - heard > 2500 ? silent + 1 : 0;
    if (muted >= 2 || silent >= 2) fire();
  };
  // sur téléphone ou tablette, quitter l'application coupe le micro ; sur ordinateur, on peut
  // consulter ses paroles dans un autre onglet sans interrompre la prise
  const hidden = () => {
    if (document.visibilityState === 'hidden' && matchMedia('(pointer: coarse)').matches) fire();
  };
  document.addEventListener('visibilitychange', hidden);
  window.addEventListener('pagehide', fire);
  ctx.addEventListener('statechange', state);
  track?.addEventListener('ended', fire);
  const timer = setInterval(tick, 750);
  queueMicrotask(state);
  return dispose;
}
