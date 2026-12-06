import pg from 'pg';
import { createApp } from './app.js';
import { createAdminAuthentication } from './authorization/authService.js';
import { createOidcVerifier } from './authorization/oidc.js';
import { createCatalogRepository } from './repositories/catalogRepository.js';
import { createCatalogMutationService } from './services/catalogMutationService.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');

const pool = new pg.Pool({ connectionString });
const issuer = process.env.OIDC_ISSUER;
const audience = process.env.OIDC_AUDIENCE;
const jwksUri = process.env.OIDC_JWKS_URI;
const verifier = issuer && audience && jwksUri
  ? createOidcVerifier({ issuer, audience, jwksUri })
  : null;
const app = createApp(createCatalogRepository(pool, true), {
  reader: createCatalogRepository(pool),
  auth: createAdminAuthentication(pool, verifier),
  catalog: createCatalogMutationService(pool),
});

app.addHook('onClose', async () => {
  await pool.end();
});

await app.listen({
  host: process.env.HOST || '0.0.0.0',
  port: Number(process.env.PORT || 3001),
});
