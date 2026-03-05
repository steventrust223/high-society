/**
 * Entity Routes
 * Spec Section 30.3: Entity Structure
 * Entities = companies or individuals. Multiple users per entity.
 */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';
import { EntityMemberRole } from '../types/enums';

const router = Router();

/**
 * POST /api/entities
 * Create a new entity (investor/seller organization)
 */
router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { name, type, entity_role } = req.body;

    if (!name || !type || !entity_role) {
      res.status(400).json({ error: 'name, type, and entity_role required' });
      return;
    }

    const entityId = uuidv4();
    const [entity] = await db('entities')
      .insert({
        id: entityId,
        name,
        type,
        entity_role,
        tier: 'BRONZE',
        reputation_score: 3.00,
        deals_closed: 0,
        emd_reliability_pct: 100.00,
      })
      .returning('*');

    // Auto-add creator as OWNER
    await db('entity_members').insert({
      id: uuidv4(),
      entity_id: entityId,
      user_id: req.user!.id,
      role: EntityMemberRole.OWNER,
      accepted_at: new Date(),
    });

    res.status(201).json(entity);
  } catch (error) {
    console.error('Create entity error:', error);
    res.status(500).json({ error: 'Failed to create entity' });
  }
});

/**
 * GET /api/entities
 * List entities the current user belongs to
 */
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const entities = await db('entities')
      .join('entity_members', 'entities.id', 'entity_members.entity_id')
      .where('entity_members.user_id', req.user!.id)
      .whereNotNull('entity_members.accepted_at')
      .select('entities.*', 'entity_members.role as user_role');

    res.json(entities);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch entities' });
  }
});

/**
 * GET /api/entities/:id
 */
router.get('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const membership = await db('entity_members')
      .where('entity_id', req.params.id)
      .where('user_id', req.user!.id)
      .whereNotNull('accepted_at')
      .first();

    if (!membership) {
      res.status(403).json({ error: 'Not a member of this entity' });
      return;
    }

    const entity = await db('entities').where('id', req.params.id).first();
    const members = await db('entity_members')
      .join('users', 'entity_members.user_id', 'users.id')
      .where('entity_members.entity_id', req.params.id)
      .select('entity_members.*', 'users.email', 'users.first_name', 'users.last_name');

    res.json({ ...entity, members });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch entity' });
  }
});

/**
 * POST /api/entities/:id/invite
 * Invite a user to an entity (Spec Section 30.3: owner controls membership)
 */
router.post('/:id/invite', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { email, role } = req.body;

    // Verify requester is OWNER
    const membership = await db('entity_members')
      .where('entity_id', req.params.id)
      .where('user_id', req.user!.id)
      .where('role', EntityMemberRole.OWNER)
      .first();

    if (!membership) {
      res.status(403).json({ error: 'Only entity owners can invite members' });
      return;
    }

    const invitee = await db('users').where('email', email).first();
    if (!invitee) {
      res.status(404).json({ error: 'User not found with that email' });
      return;
    }

    const existing = await db('entity_members')
      .where('entity_id', req.params.id)
      .where('user_id', invitee.id)
      .first();

    if (existing) {
      res.status(409).json({ error: 'User already a member or invited' });
      return;
    }

    const [invite] = await db('entity_members')
      .insert({
        id: uuidv4(),
        entity_id: req.params.id,
        user_id: invitee.id,
        role: role || EntityMemberRole.ANALYST,
      })
      .returning('*');

    res.status(201).json(invite);
  } catch (error) {
    res.status(500).json({ error: 'Failed to invite member' });
  }
});

/**
 * POST /api/entities/:id/accept-invite
 * Accept an entity membership invitation
 */
router.post('/:id/accept-invite', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const [membership] = await db('entity_members')
      .where('entity_id', req.params.id)
      .where('user_id', req.user!.id)
      .whereNull('accepted_at')
      .update({ accepted_at: new Date() })
      .returning('*');

    if (!membership) {
      res.status(404).json({ error: 'No pending invitation found' });
      return;
    }

    res.json(membership);
  } catch (error) {
    res.status(500).json({ error: 'Failed to accept invitation' });
  }
});

export default router;
