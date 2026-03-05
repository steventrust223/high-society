/**
 * Permission & Role Middleware
 * Spec Section 30: Permission & Role Architecture
 *
 * Enforces role-based access per entity membership.
 */

import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';
import { EntityMemberRole } from '../types/enums';
import db from '../config/database';

/**
 * Check if user has required role within a specific entity
 */
export function requireEntityRole(...allowedRoles: EntityMemberRole[]) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const entityId = req.params.entityId || req.body.entity_id;
    if (!entityId) {
      res.status(400).json({ error: 'Entity ID required' });
      return;
    }

    const membership = await db('entity_members')
      .where('user_id', req.user!.id)
      .where('entity_id', entityId)
      .whereNotNull('accepted_at')
      .first();

    if (!membership) {
      res.status(403).json({ error: 'Not a member of this entity' });
      return;
    }

    if (!allowedRoles.includes(membership.role as EntityMemberRole)) {
      res.status(403).json({
        error: 'Insufficient permissions',
        required_roles: allowedRoles,
        your_role: membership.role,
      });
      return;
    }

    next();
  };
}

/**
 * Check if user can submit offers (Spec Section 30.2)
 * Allowed: OWNER, ACQ_MANAGER. ANALYST can draft only.
 */
export async function canSubmitOffers(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const entityId = req.body.investor_entity_id;
  if (!entityId) {
    res.status(400).json({ error: 'investor_entity_id required' });
    return;
  }

  const membership = await db('entity_members')
    .where('user_id', req.user!.id)
    .where('entity_id', entityId)
    .whereNotNull('accepted_at')
    .first();

  if (!membership) {
    res.status(403).json({ error: 'Not a member of this entity' });
    return;
  }

  const canSubmit = [EntityMemberRole.OWNER, EntityMemberRole.ACQ_MANAGER].includes(
    membership.role as EntityMemberRole
  );

  if (!canSubmit) {
    res.status(403).json({
      error: 'Your role cannot submit offers. Only OWNER and ACQ_MANAGER can submit.',
      your_role: membership.role,
    });
    return;
  }

  next();
}

/**
 * Check if user can sign contracts (Spec Section 30.2)
 * Only OWNER for both investor and seller entities
 */
export async function canSignContracts(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const entityId = req.params.entityId || req.body.entity_id;

  const membership = await db('entity_members')
    .where('user_id', req.user!.id)
    .where('entity_id', entityId)
    .whereNotNull('accepted_at')
    .first();

  if (!membership || membership.role !== EntityMemberRole.OWNER) {
    res.status(403).json({ error: 'Only entity owners can sign contracts' });
    return;
  }

  next();
}

/**
 * Check if user can accept offers on a listing (seller-side)
 * Only OWNER of seller entity
 */
export async function canAcceptOffers(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const listingId = req.params.listingId || req.body.listing_id;

  const listing = await db('listings').where('id', listingId).first();
  if (!listing) {
    res.status(404).json({ error: 'Listing not found' });
    return;
  }

  const membership = await db('entity_members')
    .where('user_id', req.user!.id)
    .where('entity_id', listing.seller_entity_id)
    .whereNotNull('accepted_at')
    .first();

  if (!membership || membership.role !== EntityMemberRole.OWNER) {
    res.status(403).json({ error: 'Only seller entity owners can accept offers' });
    return;
  }

  next();
}

/**
 * Operator-only middleware
 * Spec Section 14: Admin Deal Control Mode
 */
export async function requireOperator(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  // Operator is identified by a special entity role or system flag
  const membership = await db('entity_members')
    .join('entities', 'entity_members.entity_id', 'entities.id')
    .where('entity_members.user_id', req.user!.id)
    .where('entities.type', 'CORP')
    .where('entities.name', 'Platform Operator')
    .first();

  if (!membership) {
    res.status(403).json({ error: 'Operator access required' });
    return;
  }

  next();
}
