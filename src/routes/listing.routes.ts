/**
 * Listing Routes
 * Spec Sections 4, 19, 37.3: Listings, Constraints, State Machine
 */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../config/database';
import { authenticate, AuthRequest, requireVerified } from '../middleware/auth';
import { requireEntityRole } from '../middleware/permissions';
import { StateMachine } from '../models/state-machines';
import { EntityMemberRole, ListingStatus, ListingSource } from '../types/enums';
import { eventBus, Events } from '../events/event-bus';

const router = Router();

/**
 * POST /api/listings
 * Create a new listing with constraints
 * Spec Section 19: Seller-uploaded or operator-sourced
 */
router.post('/', authenticate, requireVerified, async (req: AuthRequest, res: Response) => {
  try {
    const {
      seller_entity_id, title, description, property_type, address,
      city, state, zip, asking_price, constraints, source,
    } = req.body;

    // Verify ownership
    const membership = await db('entity_members')
      .where('entity_id', seller_entity_id)
      .where('user_id', req.user!.id)
      .whereIn('role', [EntityMemberRole.OWNER, EntityMemberRole.BROKER_REP])
      .whereNotNull('accepted_at')
      .first();

    if (!membership) {
      res.status(403).json({ error: 'Must be entity OWNER or BROKER_REP to create listings' });
      return;
    }

    const listingId = uuidv4();
    const [listing] = await db('listings')
      .insert({
        id: listingId,
        seller_entity_id,
        title,
        description,
        property_type,
        address,
        city,
        state,
        zip,
        asking_price, // cents
        status: ListingStatus.DRAFT,
        source: source || ListingSource.SELLER_UPLOADED,
      })
      .returning('*');

    // Create constraints (Spec Section 4)
    if (constraints) {
      await db('listing_constraints').insert({
        id: uuidv4(),
        listing_id: listingId,
        min_offer_price: constraints.min_offer_price || 0,
        min_deposit: constraints.min_deposit || 0,
        max_verification_period_days: constraints.max_verification_period_days || 10,
        max_close_window_days: constraints.max_close_window_days || 45,
        assignment_allowed: constraints.assignment_allowed || false,
        pof_required: constraints.pof_required !== false,
        allowed_templates: JSON.stringify(constraints.allowed_templates || ['STANDARD']),
      });
    }

    res.status(201).json(listing);
  } catch (error) {
    console.error('Create listing error:', error);
    res.status(500).json({ error: 'Failed to create listing' });
  }
});

/**
 * PATCH /api/listings/:id/publish
 * Transition listing from DRAFT to ACTIVE
 */
router.patch('/:id/publish', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const listing = await db('listings').where('id', req.params.id).first();
    if (!listing) {
      res.status(404).json({ error: 'Listing not found' });
      return;
    }

    // Operator-sourced listings must be claimed first (Spec Section 19)
    if (listing.source === ListingSource.OPERATOR_SOURCED && !listing.claimed_at) {
      res.status(400).json({ error: 'Operator-sourced listing must be claimed by seller before publishing' });
      return;
    }

    StateMachine.validateListingTransition(listing.status as ListingStatus, ListingStatus.ACTIVE);

    const [updated] = await db('listings')
      .where('id', req.params.id)
      .update({ status: ListingStatus.ACTIVE, updated_at: new Date() })
      .returning('*');

    await eventBus.emit({
      event: Events.LISTING_CREATED,
      timestamp: new Date(),
      user_id: req.user!.id,
      listing_id: req.params.id,
      ip_address: req.ip_address,
      data: { listing_id: req.params.id },
    });

    res.json(updated);
  } catch (error: any) {
    if (error.message?.includes('Invalid listing state')) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Failed to publish listing' });
  }
});

/**
 * GET /api/listings
 * Browse active listings (public for authenticated users)
 */
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { city, state, property_type, min_price, max_price, page = 1, limit = 20 } = req.query;

    let query = db('listings').where('status', ListingStatus.ACTIVE);

    if (city) query = query.where('city', city as string);
    if (state) query = query.where('state', state as string);
    if (property_type) query = query.where('property_type', property_type as string);
    if (min_price) query = query.where('asking_price', '>=', Number(min_price));
    if (max_price) query = query.where('asking_price', '<=', Number(max_price));

    const offset = (Number(page) - 1) * Number(limit);
    const listings = await query.orderBy('created_at', 'desc').limit(Number(limit)).offset(offset);

    const [{ count }] = await db('listings').where('status', ListingStatus.ACTIVE).count('id as count');

    res.json({ listings, total: Number(count), page: Number(page), limit: Number(limit) });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch listings' });
  }
});

/**
 * GET /api/listings/:id
 * Get listing detail (no investor identity shown per Spec Section 1)
 */
router.get('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const listing = await db('listings').where('id', req.params.id).first();
    if (!listing) {
      res.status(404).json({ error: 'Listing not found' });
      return;
    }

    const constraints = await db('listing_constraints')
      .where('listing_id', req.params.id)
      .first();

    res.json({ ...listing, constraints });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch listing' });
  }
});

/**
 * PATCH /api/listings/:id/withdraw
 * Seller withdraws listing (Spec Section 37.3)
 */
router.patch('/:id/withdraw', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const listing = await db('listings').where('id', req.params.id).first();
    if (!listing) {
      res.status(404).json({ error: 'Listing not found' });
      return;
    }

    StateMachine.validateListingTransition(listing.status as ListingStatus, ListingStatus.WITHDRAWN);

    // Cancel all active offers (Spec Section 21.1)
    await db('offers')
      .where('listing_id', req.params.id)
      .whereNotIn('status', ['ACCEPTED', 'REJECTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED', 'INACTIVE'])
      .update({ status: 'WITHDRAWN', updated_at: new Date() });

    const [updated] = await db('listings')
      .where('id', req.params.id)
      .update({ status: ListingStatus.WITHDRAWN, updated_at: new Date() })
      .returning('*');

    res.json(updated);
  } catch (error: any) {
    if (error.message?.includes('Invalid listing state')) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Failed to withdraw listing' });
  }
});

/**
 * PATCH /api/listings/:id/claim
 * Seller claims an operator-sourced listing (Spec Section 19)
 */
router.patch('/:id/claim', authenticate, requireVerified, async (req: AuthRequest, res: Response) => {
  try {
    const listing = await db('listings').where('id', req.params.id).first();
    if (!listing) {
      res.status(404).json({ error: 'Listing not found' });
      return;
    }

    if (listing.source !== ListingSource.OPERATOR_SOURCED) {
      res.status(400).json({ error: 'Only operator-sourced listings can be claimed' });
      return;
    }

    if (listing.claimed_at) {
      res.status(400).json({ error: 'Listing already claimed' });
      return;
    }

    const [updated] = await db('listings')
      .where('id', req.params.id)
      .update({
        seller_entity_id: req.body.seller_entity_id,
        claimed_at: new Date(),
        updated_at: new Date(),
      })
      .returning('*');

    await eventBus.emit({
      event: Events.LISTING_CLAIMED,
      timestamp: new Date(),
      user_id: req.user!.id,
      listing_id: req.params.id,
      ip_address: req.ip_address,
      data: { seller_entity_id: req.body.seller_entity_id },
    });

    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: 'Failed to claim listing' });
  }
});

export default router;
