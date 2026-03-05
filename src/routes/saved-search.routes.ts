/**
 * Saved Search / Investor Alert Routes
 * Spec Section 26: Investor Alert System
 */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();

/**
 * POST /api/saved-searches
 * Create a saved search with alert preferences
 */
router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { filters, alert_frequency } = req.body;

    const [search] = await db('saved_searches')
      .insert({
        id: uuidv4(),
        user_id: req.user!.id,
        filters: JSON.stringify(filters),
        alert_frequency: alert_frequency || 'DAILY',
        is_active: true,
      })
      .returning('*');

    res.status(201).json(search);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create saved search' });
  }
});

/**
 * GET /api/saved-searches
 * List user's saved searches
 */
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const searches = await db('saved_searches')
      .where('user_id', req.user!.id)
      .orderBy('created_at', 'desc');

    res.json(searches);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch saved searches' });
  }
});

/**
 * PATCH /api/saved-searches/:id
 * Update saved search filters or frequency
 */
router.patch('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const search = await db('saved_searches')
      .where('id', req.params.id)
      .where('user_id', req.user!.id)
      .first();

    if (!search) {
      res.status(404).json({ error: 'Saved search not found' });
      return;
    }

    const updates: Record<string, unknown> = {};
    if (req.body.filters) updates.filters = JSON.stringify(req.body.filters);
    if (req.body.alert_frequency) updates.alert_frequency = req.body.alert_frequency;
    if (req.body.is_active !== undefined) updates.is_active = req.body.is_active;

    const [updated] = await db('saved_searches')
      .where('id', req.params.id)
      .update(updates)
      .returning('*');

    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update saved search' });
  }
});

/**
 * DELETE /api/saved-searches/:id
 */
router.delete('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    await db('saved_searches')
      .where('id', req.params.id)
      .where('user_id', req.user!.id)
      .delete();

    res.json({ deleted: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete saved search' });
  }
});

export default router;
