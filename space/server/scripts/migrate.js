import { initDb, dbAll } from '../db.js';

try {
  await initDb();
  const versions = await dbAll('SELECT version FROM schema_migrations ORDER BY version');
  console.log(`Database ready. Applied migrations: ${versions.map((v) => v.version).join(', ') || 'none'}`);
  process.exit(0);
} catch (error) {
  console.error('Migration failed:', error);
  process.exit(1);
}
