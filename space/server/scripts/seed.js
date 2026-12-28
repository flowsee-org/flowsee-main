import { initDb, dbGet } from '../db.js';

try {
  await initDb();
  const home = await dbGet("SELECT id, title, status FROM pages WHERE template = 'home' LIMIT 1");
  const users = await dbGet('SELECT COUNT(*) AS count FROM users');
  console.log(`Database seeded. Homepage: ${home ? `${home.title} (#${home.id}, ${home.status})` : 'missing'}; users: ${users.count}.`);
  process.exit(0);
} catch (error) {
  console.error('Seed failed:', error);
  process.exit(1);
}
