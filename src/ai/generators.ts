/**
 * Contrat pour les futurs générateurs (voix, harmonies, chœurs, ad-libs).
 * La génération de voix par IA n'est pas implémentée (« À venir »). Doublages, harmonies et chœurs
 * sont faits à partir de la voix enregistrée : voir audio/voices.ts.
 */
export interface VocalGenerator {
  id: 'voix' | 'harmonies' | 'choeurs' | 'adlibs';
  label: string;
  description: string;
  generate?(source: AudioBuffer, options: { bpm: number }): Promise<AudioBuffer>;
}

export const GENERATORS: VocalGenerator[] = [
  { id: 'voix', label: 'Génération de voix', description: 'Créer une voix guide à partir d’une mélodie.' },
];
