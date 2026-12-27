import { repository } from '../storage';
import { takeHeld } from '../storage/lock';

/** Projet d'une prise écrite mais jamais rangée (et qu'aucun onglet n'est en train d'enregistrer). */
export async function interruptedProject(): Promise<string | null> {
  try {
    for (const take of await repository.takes()) {
      if (!(await takeHeld(take.id)) && (await repository.revision(take.projectId)) !== null) return take.projectId;
    }
  } catch { /* la récupération se fera à l'ouverture du projet */ }
  return null;
}
