/**
 * Contrat pour les futurs générateurs (voix, harmonies, chœurs, ad-libs).
 * Aucun n'est implémenté : l'interface les affiche « À venir ».
 */
export interface VocalGenerator {
  id: 'voix' | 'harmonies' | 'choeurs' | 'adlibs';
  label: string;
  description: string;
  generate?(source: AudioBuffer, options: { bpm: number }): Promise<AudioBuffer>;
}

export const GENERATORS: VocalGenerator[] = [
  { id: 'voix', label: 'Génération de voix', description: 'Créer une voix guide à partir d’une mélodie.' },
  { id: 'harmonies', label: 'Harmonies', description: 'Ajouter des tierces et des quintes à votre chant.' },
  { id: 'choeurs', label: 'Chœurs', description: 'Doubler et élargir les refrains.' },
  { id: 'adlibs', label: 'Ad-libs', description: 'Placer des réponses vocales entre les phrases.' },
];
