import { argon2id, hash, verify } from 'argon2';

/** OWASP baseline for argon2id: about 20 ms per hash, off the event loop. */
const OPTIONS = { type: argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (password: string): Promise<string> => hash(password, OPTIONS);
export const verifyPassword = (digest: string, password: string): Promise<boolean> => verify(digest, password);

let decoy: Promise<string> | null = null;
/** Spends the time of a real check, so that response times do not tell which usernames exist. */
export async function verifyNothing(password: string): Promise<false> {
  decoy ??= hashPassword('no account has this password');
  await verifyPassword(await decoy, password);
  return false;
}
