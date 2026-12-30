/**
 * Adresse publique du site (APP_URL), lue à l'exécution : la même image sert sur n'importe quel domaine.
 * Renvoie null si elle manque ou est invalide. On n'annonce alors aucune adresse aux moteurs de recherche,
 * plutôt que de leur en donner une fausse.
 */
export function siteOrigin(): string | null {
  try {
    const url = new URL(process.env.APP_URL ?? '');
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}
