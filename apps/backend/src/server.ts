import pg from 'pg';
import { createApp } from './app.js';
import { createBrowserSessions } from './authorization/browserSessions.js';
import { createGoogleOAuth } from './authorization/googleOAuth.js';
import { createAdminAuthentication } from './authorization/authService.js';
import { createOidcVerifier } from './authorization/oidc.js';
import { createCatalogRepository } from './repositories/catalogRepository.js';
import { createCatalogMutationService } from './services/catalogMutationService.js';
import { registerFederationRoutes } from './federationRoutes.js';
import { registerGameStatsRoutes } from './gameStatsRoutes.js';
import { registerGamesRoutes } from './gamesRoutes.js';
import { registerPlayerRoutes } from './playersRoutes.js';
import { registerTeamPhotoRoutes } from './teamPhotoRoutes.js';
import { registerCoachRoutes } from './coachesRoutes.js';
import { createMcpConnections } from './mcp/connections.js';
import { mcpPath } from './mcp/config.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');

const pool = new pg.Pool({ connectionString });
const issuer = process.env.OIDC_ISSUER;
const audience = process.env.OIDC_AUDIENCE;
const jwksUri = process.env.OIDC_JWKS_URI;
const verifier = issuer && audience && jwksUri
  ? createOidcVerifier({ issuer, audience, jwksUri })
  : null;
const googleClientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
const googleRedirect = process.env.GOOGLE_OAUTH_REDIRECT_URI;
const googleOAuth = googleClientId && googleClientSecret && googleRedirect
  ? createGoogleOAuth(googleClientId, googleClientSecret, googleRedirect)
  : undefined;
const sessions = googleOAuth ? createBrowserSessions(pool, googleOAuth.origin) : undefined;
const mcp = sessions ? createMcpConnections(pool, sessions.origin + mcpPath) : undefined;
const auth = createAdminAuthentication(pool, verifier, sessions);
const app = createApp(createCatalogRepository(pool, true), {
  reader: createCatalogRepository(pool),
  auth,
  mcp,
  google: googleOAuth && sessions ? { oauth: googleOAuth, sessions } : undefined,
  catalog: createCatalogMutationService(pool),
});

registerFederationRoutes(app, pool, auth);
registerGameStatsRoutes(app, pool, auth);
registerGamesRoutes(app, pool, auth);
registerPlayerRoutes(app, pool, auth);
registerCoachRoutes(app, pool, auth);
registerTeamPhotoRoutes(app, pool, auth);

app.addHook('onClose', async () => {
  await pool.end();
});

await app.listen({
  host: process.env.HOST || '0.0.0.0',
  port: Number(process.env.PORT || 3001),
});
