import { hash, verify } from '@node-rs/argon2';

// Paramètres argon2id recommandés par l'OWASP (19 Mio, 2 itérations, 1 fil).
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/** Vérifie contre un hash factice pour que la réponse prenne le même temps si le compte n'existe pas. */
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword('mot-de-passe-factice-pour-le-temps-constant');
  await verifyPassword(await dummyHash, password);
}
