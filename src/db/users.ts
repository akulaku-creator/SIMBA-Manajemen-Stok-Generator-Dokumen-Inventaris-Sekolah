import { getSqliteDb } from './index.ts';

const INITIAL_ADMIN_EMAIL = 'rifqi.far@gmail.com';

export interface DbUserRecord {
  id: number;
  uid: string;
  email: string;
  role: string;
  createdAt: string;
}

export async function getOrCreateUser(uid: string, email: string): Promise<DbUserRecord> {
  try {
    const db = getSqliteDb();
    const normalizedEmail = (email || '').trim().toLowerCase();
    const isInitialAdmin = normalizedEmail === INITIAL_ADMIN_EMAIL.toLowerCase();

    const existing = db
      .prepare('SELECT id, uid, email, role, created_at AS createdAt FROM users WHERE uid = ? LIMIT 1')
      .get(uid) as unknown as DbUserRecord | undefined;

    if (existing) {
      if (isInitialAdmin && existing.role !== 'admin') {
        db.prepare('UPDATE users SET email = ?, role = ? WHERE uid = ?').run(
          normalizedEmail || existing.email,
          'admin',
          uid
        );
        return {
          ...existing,
          email: normalizedEmail || existing.email,
          role: 'admin',
        };
      }
      return existing;
    }

    const finalEmail = normalizedEmail || `${uid}@firebase.local`;
    const role = isInitialAdmin ? 'admin' : 'user';
    db.prepare(
      `INSERT INTO users (uid, email, role)
       VALUES (?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET email = excluded.email`
    ).run(uid, finalEmail, role);

    const created = db
      .prepare('SELECT id, uid, email, role, created_at AS createdAt FROM users WHERE uid = ? LIMIT 1')
      .get(uid) as unknown as DbUserRecord;

    return created;
  } catch (error) {
    throw new Error('Failed to synchronize user account.', { cause: error });
  }
}
