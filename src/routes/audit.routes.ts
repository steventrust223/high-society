/**
 * Audit Trail Routes
 * Spec Section 23: Immutable audit log access
 */

import { Router, Response } from 'express';
import db from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';
import { requireOperator } from '../middleware/permissions';

const router = Router();

/**
 * GET /api/audit/deal/:dealId
 * Audit trail for a specific deal
 */
router.get('/deal/:dealId', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const logs = await db('audit_log')
      .where('deal_id', req.params.dealId)
      .orderBy('created_at', 'asc');

    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch audit logs' });
  }
});

/**
 * GET /api/audit/listing/:listingId
 */
router.get('/listing/:listingId', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const logs = await db('audit_log')
      .where('listing_id', req.params.listingId)
      .orderBy('created_at', 'asc');

    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch audit logs' });
  }
});

/**
 * GET /api/audit/search
 * Operator search across all audit logs
 */
router.get('/search', authenticate, requireOperator, async (req: AuthRequest, res: Response) => {
  try {
    const { event_type, user_id, start_date, end_date, page = 1, limit = 50 } = req.query;

    let query = db('audit_log').orderBy('created_at', 'desc');

    if (event_type) query = query.where('event_type', event_type as string);
    if (user_id) query = query.where('user_id', user_id as string);
    if (start_date) query = query.where('created_at', '>=', start_date as string);
    if (end_date) query = query.where('created_at', '<=', end_date as string);

    const offset = (Number(page) - 1) * Number(limit);
    const logs = await query.limit(Number(limit)).offset(offset);

    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: 'Failed to search audit logs' });
  }
});

export default router;
