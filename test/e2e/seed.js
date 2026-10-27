import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../../db/database.js';
import { migrate } from '../../db/migrations.js';
import { createUsersRepository } from '../../db/users.repository.js';
import { createCreditsRepository } from '../../db/credits.repository.js';
import { hashPassword } from '../../lib/password.js';
import { USERS } from './support/accounts.js';
import { e2eDbPath, e2eDir } from '../../scripts/shared/e2e-env.js';

export async function seed() {
  const dir = e2eDir();
  const dbPath = e2eDbPath(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const db = openDatabase(dbPath);
  try {
    migrate(db);
    const users = createUsersRepository(db);
    const credits = createCreditsRepository(db);
    for (const u of Object.values(USERS)) {
      const id = users.insert({
        email: u.email,
        displayName: u.name,
        passwordHash: await hashPassword(u.password),
        role: 'user',
      });
      if (u.credits) credits.grant({ userId: id, amount: u.credits, note: 'e2e seed' });
    }
  } finally {
    db.close();
  }
  console.log(`Seeded ${dbPath}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await seed();
}
