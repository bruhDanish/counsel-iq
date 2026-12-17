import express, { type Request, type Response } from 'express';
import { isTransientFirestoreError, requireActivatedAccount, requireAuth } from './auth.js';
import { searchEndpointLimiter, searchQuerySchema } from './security.js';
import { executeUniversalSearch } from './searchEngine.js';

export function createSearchRouter(): express.Router {
  const router = express.Router();

  router.get(
    '/search',
    requireAuth,
    requireActivatedAccount,
    searchEndpointLimiter,
    async (req: Request, res: Response) => {
      try {
        if (!req.authUser) {
          return res.status(401).json({
            error: 'Authentication required to search workspace records.',
            requestId: req.requestId,
          });
        }

        const parsedQuery = searchQuerySchema.safeParse(req.query);
        if (!parsedQuery.success) {
          return res.status(400).json({
            error: 'Invalid search query parameters.',
            requestId: req.requestId,
          });
        }

        const result = await executeUniversalSearch(req.authUser, {
          query: parsedQuery.data.q,
          category: parsedQuery.data.category,
          limit: parsedQuery.data.limit,
          offset: parsedQuery.data.offset,
        });

        return res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unexpected search failure';
        console.error(`[search] requestId=${req.requestId ?? 'n/a'} error=${message}`);
        if (isTransientFirestoreError(err)) {
          return res.status(503).json({
            error: 'Search is temporarily unavailable due to database quota or timeout. Please retry shortly.',
            code: 'DATABASE_UNAVAILABLE',
            requestId: req.requestId,
          });
        }
        return res.status(500).json({
          error: 'Unable to complete search right now. Please try again.',
          requestId: req.requestId,
        });
      }
    }
  );

  return router;
}
