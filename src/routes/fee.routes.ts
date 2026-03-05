/**
 * Fee Collection Routes
 * Spec Section 28: Fee types, settlement integration, creative finance handling
 */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';
import { requireOperator } from '../middleware/permissions';

const router = Router();

/**
 * GET /api/fees/deal/:dealId
 * Get fee transactions for a deal
 */
router.get('/deal/:dealId', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const fees = await db('fee_transactions')
      .where('deal_id', req.params.dealId)
      .orderBy('created_at', 'desc');

    res.json(fees);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch fees' });
  }
});

/**
 * POST /api/fees/:id/mark-collected
 * Operator marks fee as collected (Spec Section 28.2)
 */
router.post('/:id/mark-collected', authenticate, requireOperator, async (req: AuthRequest, res: Response) => {
  try {
    const [updated] = await db('fee_transactions')
      .where('id', req.params.id)
      .update({
        status: 'COLLECTED',
        collected_at: new Date(),
        stripe_payment_id: req.body.stripe_payment_id || null,
      })
      .returning('*');

    if (!updated) {
      res.status(404).json({ error: 'Fee transaction not found' });
      return;
    }

    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update fee' });
  }
});

/**
 * POST /api/fees/:id/waive
 * Operator waives a fee (Spec Section 28.4)
 */
router.post('/:id/waive', authenticate, requireOperator, async (req: AuthRequest, res: Response) => {
  try {
    const [updated] = await db('fee_transactions')
      .where('id', req.params.id)
      .update({ status: 'WAIVED' })
      .returning('*');

    if (!updated) {
      res.status(404).json({ error: 'Fee transaction not found' });
      return;
    }

    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: 'Failed to waive fee' });
  }
});

/**
 * GET /api/fees/summary
 * Operator revenue summary (Spec Section 24)
 */
router.get('/summary', authenticate, requireOperator, async (req: AuthRequest, res: Response) => {
  try {
    const collected = await db('fee_transactions')
      .where('status', 'COLLECTED')
      .sum('amount_cents as total')
      .first();

    const pending = await db('fee_transactions')
      .whereIn('status', ['PENDING', 'INVOICED'])
      .sum('amount_cents as total')
      .first();

    const byType = await db('fee_transactions')
      .where('status', 'COLLECTED')
      .groupBy('fee_type')
      .select('fee_type')
      .sum('amount_cents as total');

    const closedDeals = await db('deals').where('status', 'CLOSED').count('id as count').first();

    res.json({
      total_collected_cents: Number(collected?.total || 0),
      total_pending_cents: Number(pending?.total || 0),
      by_type: byType,
      closed_deals: Number(closedDeals?.count || 0),
      revenue_per_deal: closedDeals && Number(closedDeals.count) > 0
        ? Math.round(Number(collected?.total || 0) / Number(closedDeals.count))
        : 0,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch fee summary' });
  }
});

export default router;
