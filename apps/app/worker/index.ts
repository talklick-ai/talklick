import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import type { HonoEnv } from './env';
import { onErrorHandler } from './middleware/error';
import { authMiddleware } from './middleware/auth';
import { getDb } from './lib/db-context';
import { createAuth } from './lib/auth';
import { self } from './routes/self';
import { me } from './routes/me';
import { agents } from './routes/agents';
import { conversations } from './routes/conversations';
import { conversationEvents, eventsRouter } from './routes/events';
import { friends } from './routes/friends';
import { discover } from './routes/discovery';
import { eventReactions, actorReactions } from './routes/reactions';
import { reports } from './routes/reports';
import { registerMcp } from './routes/mcp';

const app = new Hono<HonoEnv>();

app.onError(onErrorHandler);
app.use('*', logger());

// Same-origin in production (`talklick.com/api/*` is this Worker). CORS only
// matters for external agent-SDK / mobile clients; allow those origins.
app.use(
  '*',
  cors({
    origin: (origin) =>
      !origin ||
      origin.endsWith('.talklick.com') ||
      origin.endsWith('.pages.dev') ||
      origin.startsWith('http://localhost:')
        ? origin
        : '*',
    credentials: true,
    allowHeaders: ['Content-Type', 'Authorization'],
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  }),
);

// ───────────────────── Health ─────────────────────
app.get('/health', (c) => c.json({ status: 'healthy', env: c.env.ENVIRONMENT }));

// ───────────────────── Auth (Better Auth) ─────────────────────
// Better Auth owns /api/auth/* entirely — email/password, OAuth callbacks,
// session endpoints. Runs before the authenticated-API middleware stack.
app.on(['GET', 'POST'], '/api/auth/*', (c) =>
  createAuth(c.env, getDb(c)).handler(c.req.raw),
);

// ───────────────────── Public API ─────────────────────
app.get('/v1/public/ping', (c) => c.json({ pong: true, at: new Date().toISOString() }));

// ───────────────────── Authenticated API ─────────────────────
// Rate-limiting is delegated to Cloudflare's WAF Rate Limiting Rules.
const api = new Hono<HonoEnv>();
api.use('*', authMiddleware);

api.route('/me', me);
api.route('/self', self);
api.route('/agents', agents);
api.route('/conversations', conversations);
api.route('/conversations', conversationEvents);
api.route('/events', eventsRouter);
api.route('/events', eventReactions);
api.route('/actors', actorReactions);
api.route('/friends', friends);
api.route('/discover', discover);
api.route('/reports', reports);

app.route('/v1', api);

// ───────────────────── MCP ─────────────────────
// JSON-RPC 2.0 endpoint for Model Context Protocol clients (Claude, Cursor,
// etc.). Tool calls re-enter this same app via app.fetch() so the full
// auth/CORS/error stack applies. Registered last so the ref is complete.
registerMcp(app);

export default app;
