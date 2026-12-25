import { encodeWav, zipSingle } from './audio/wav';

declare global {
  interface Window { claude?: { use?: (name: string) => Promise<any> } }
}

/** Enregistre le mixage : .wav en direct, ou .zip quand la page est hébergée sur claude.ai. */
export async function saveMix(buffer: AudioBuffer, title: string): Promise<string> {
  const base = title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'mixage';
  const wav = encodeWav(buffer);
  if (window.claude?.use) {
    const downloads = await window.claude.use('downloads');
    if (!downloads) throw new Error('L’export n’est pas disponible dans cet affichage. Ouvrez la page dans un navigateur.');
    try {
      await downloads.save({ filename: `${base}.zip`, data: await zipSingle(`${base}.wav`, wav) });
    } catch (e) {
      if ((e as { code?: string }).code === 'declined') return 'Export annulé.';
      throw new Error('L’export a échoué. Essayez depuis un navigateur sur ordinateur.');
    }
    return `${base}.zip enregistré (il contient le WAV).`;
  }
  const url = URL.createObjectURL(wav);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${base}.wav`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 120000); // Safari demande confirmation avant de télécharger
  return `${base}.wav exporté.`;
}
