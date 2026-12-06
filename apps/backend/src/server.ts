import pg from 'pg';
import { createApp } from './app.js';
import { createCatalogRepository } from './repositories/catalogRepository.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');

const pool = new pg.Pool({ connectionString });
const app = createApp(createCatalogRepository(pool));

app.addHook('onClose', async () => {
  await pool.end();
});

await app.listen({
  host: process.env.HOST || '0.0.0.0',
  port: Number(process.env.PORT || 3001),
});
