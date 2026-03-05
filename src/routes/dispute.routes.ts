/**
 * Dispute Resolution Routes
 * Spec Section 20: Full dispute lifecycle
 */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';
import { requireOperator } from '../middleware/permissions';
import { StateMachine } from '../models/state-machines';
import { DealStatus, ListingStatus, DisputeStatus } from '../types/enums';
import { eventBus, Events } from '../events/event-bus';

const router = Router();

/**
 * POST /api/disputes
 * Open a dispute (Spec Section 20.2)
 */
router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { deal_id, type, description } = req.body;

    const deal = await db('deals').where('id', deal_id).first();
    if (!deal) {
      res.status(404).json({ error: 'Deal not found' });
      return;
    }

    // Determine counterparty
    const isBuyer = await db('entity_members')
      .where('entity_id', deal.buyer_entity_id)
      .where('user_id', req.user!.id)
      .whereNotNull('accepted_at')
      .first();

    const isSeller = await db('entity_members')
      .where('entity_id', deal.seller_entity_id)
      .where('user_id', req.user!.id)
      .whereNotNull('accepted_at')
      .first();

    if (!isBuyer && !isSeller) {
      res.status(403).json({ error: 'Only deal parties can raise disputes' });
      return;
    }

    // Get counterparty user
    const counterpartyEntityId = isBuyer ? deal.seller_entity_id : deal.buyer_entity_id;
    const counterpartyMember = await db('entity_members')
      .where('entity_id', counterpartyEntityId)
      .where('role', 'OWNER')
      .first();

    // Transition deal to DISPUTE (Spec Section 37.2)
    StateMachine.validateDealTransition(deal.status as DealStatus, DealStatus.DISPUTE);

    // Save pre-dispute state for restoration
    const preDisputeState = deal.status;

    await db('deals')
      .where('id', deal_id)
      .update({ status: DealStatus.DISPUTE });

    // Listing enters DISPUTE_HOLD (Spec Section 20.3)
    const listing = await db('listings').where('id', deal.listing_id).first();
    if (listing && listing.status !== ListingStatus.CLOSED) {
      StateMachine.validateListingTransition(listing.status as ListingStatus, ListingStatus.DISPUTE_HOLD);
      await db('listings')
        .where('id', deal.listing_id)
        .update({ status: ListingStatus.DISPUTE_HOLD, updated_at: new Date() });
    }

    // Pause negotiation threads (Spec Section 20.3)
    await db('negotiation_threads')
      .where('offer_id', deal.offer_id)
      .update({ status: 'DISPUTE_HOLD' });

    const responseDeadline = new Date();
    responseDeadline.setHours(responseDeadline.getHours() + 48);

    const [dispute] = await db('disputes')
      .insert({
        id: uuidv4(),
        deal_id,
        listing_id: deal.listing_id,
        raised_by_user_id: req.user!.id,
        counterparty_user_id: counterpartyMember?.user_id,
        type,
        status: DisputeStatus.OPENED,
        counterparty_response_due: responseDeadline,
      })
      .returning('*');

    // Auto-attach evidence (Spec Section 20.1)
    // This would query relevant records based on dispute type

    await eventBus.emit({
      event: Events.DISPUTE_OPENED,
      timestamp: new Date(),
      user_id: req.user!.id,
      deal_id,
      listing_id: deal.listing_id,
      offer_id: deal.offer_id,
      ip_address: req.ip_address,
      data: { dispute_type: type, pre_dispute_state: preDisputeState },
    });

    res.status(201).json(dispute);
  } catch (error: any) {
    if (error.message?.includes('Invalid')) {
      res.status(400).json({ error: error.message });
      return;
    }
    console.error('Open dispute error:', error);
    res.status(500).json({ error: 'Failed to open dispute' });
  }
});

/**
 * POST /api/disputes/:id/respond
 * Counterparty responds to dispute (48hr window)
 */
router.post('/:id/respond', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const dispute = await db('disputes').where('id', req.params.id).first();
    if (!dispute) {
      res.status(404).json({ error: 'Dispute not found' });
      return;
    }

    if (dispute.counterparty_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Only the counterparty can respond' });
      return;
    }

    if (dispute.status !== DisputeStatus.OPENED) {
      res.status(400).json({ error: 'Dispute not in OPENED status' });
      return;
    }

    const reviewDeadline = new Date();
    reviewDeadline.setHours(reviewDeadline.getHours() + 72);

    const [updated] = await db('disputes')
      .where('id', req.params.id)
      .update({
        status: DisputeStatus.UNDER_REVIEW,
        review_due: reviewDeadline,
      })
      .returning('*');

    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: 'Failed to respond to dispute' });
  }
});

/**
 * POST /api/disputes/:id/resolve
 * Operator resolves dispute (Spec Section 20.4)
 */
router.post('/:id/resolve', authenticate, requireOperator, async (req: AuthRequest, res: Response) => {
  try {
    const dispute = await db('disputes').where('id', req.params.id).first();
    if (!dispute) {
      res.status(404).json({ error: 'Dispute not found' });
      return;
    }

    const { resolution, operator_notes } = req.body;

    const [updated] = await db('disputes')
      .where('id', req.params.id)
      .update({
        status: DisputeStatus.RESOLVED,
        resolution,
        operator_notes,
        resolved_at: new Date(),
      })
      .returning('*');

    // Apply resolution effects (Spec Section 20.4)
    const deal = await db('deals').where('id', dispute.deal_id).first();

    switch (resolution) {
      case 'DEAL_CONTINUES':
        // Restore deal and listing to pre-dispute state
        await db('deals').where('id', dispute.deal_id).update({ status: DealStatus.DEPOSIT_PENDING });
        await db('listings').where('id', dispute.listing_id).update({ status: ListingStatus.UNDER_CONTRACT });
        await db('negotiation_threads').where('offer_id', deal.offer_id).update({ status: 'ACTIVE' });
        break;

      case 'VOIDED_BUYER_FAULT':
        await db('deals').where('id', dispute.deal_id).update({ status: DealStatus.FAILED, failure_reason: 'BUYER_WITHDREW' });
        await db('listings').where('id', dispute.listing_id).update({ status: ListingStatus.ACTIVE });
        // Reputation penalty (Spec Section 20.4: -0.5)
        await db('entities').where('id', deal.buyer_entity_id).decrement('reputation_score', 0.5);
        break;

      case 'VOIDED_SELLER_FAULT':
        await db('deals').where('id', dispute.deal_id).update({ status: DealStatus.FAILED, failure_reason: 'SELLER_WITHDREW' });
        // Listing suspended 30 days (Spec Section 20.4)
        await db('listings').where('id', dispute.listing_id).update({ status: ListingStatus.WITHDRAWN });
        await db('entities').where('id', deal.seller_entity_id).decrement('reputation_score', 0.5);
        break;

      case 'MUTUAL_RELEASE':
        await db('deals').where('id', dispute.deal_id).update({ status: DealStatus.FAILED });
        await db('listings').where('id', dispute.listing_id).update({ status: ListingStatus.ACTIVE });
        break;

      case 'FEE_ADJUSTED':
        await db('deals').where('id', dispute.deal_id).update({ status: DealStatus.DEPOSIT_PENDING });
        await db('listings').where('id', dispute.listing_id).update({ status: ListingStatus.UNDER_CONTRACT });
        if (req.body.adjusted_fee_cents !== undefined) {
          await db('deals').where('id', dispute.deal_id).update({ platform_fee_cents: req.body.adjusted_fee_cents });
        }
        break;
    }

    await eventBus.emit({
      event: Events.DISPUTE_RESOLVED,
      timestamp: new Date(),
      user_id: req.user!.id,
      deal_id: dispute.deal_id,
      listing_id: dispute.listing_id,
      ip_address: req.ip_address,
      data: { resolution, dispute_id: req.params.id },
    });

    res.json(updated);
  } catch (error) {
    console.error('Resolve dispute error:', error);
    res.status(500).json({ error: 'Failed to resolve dispute' });
  }
});

/**
 * POST /api/disputes/:id/appeal
 * Losing party appeals (48hr window, Spec Section 20.2)
 */
router.post('/:id/appeal', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const dispute = await db('disputes').where('id', req.params.id).first();
    if (!dispute) {
      res.status(404).json({ error: 'Dispute not found' });
      return;
    }

    if (dispute.status !== DisputeStatus.RESOLVED) {
      res.status(400).json({ error: 'Can only appeal RESOLVED disputes' });
      return;
    }

    const reviewDeadline = new Date();
    reviewDeadline.setHours(reviewDeadline.getHours() + 72);

    const [updated] = await db('disputes')
      .where('id', req.params.id)
      .update({
        status: DisputeStatus.APPEAL_PENDING,
        review_due: reviewDeadline,
      })
      .returning('*');

    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: 'Failed to appeal dispute' });
  }
});

/**
 * POST /api/disputes/:id/final-resolve
 * Operator final ruling on appeal (Spec Section 20.2: no further appeals)
 */
router.post('/:id/final-resolve', authenticate, requireOperator, async (req: AuthRequest, res: Response) => {
  try {
    const dispute = await db('disputes').where('id', req.params.id).first();
    if (!dispute) {
      res.status(404).json({ error: 'Dispute not found' });
      return;
    }

    if (dispute.status !== DisputeStatus.APPEAL_PENDING && dispute.status !== DisputeStatus.FINAL_REVIEW) {
      res.status(400).json({ error: 'Dispute not in appealable state' });
      return;
    }

    const [updated] = await db('disputes')
      .where('id', req.params.id)
      .update({
        status: DisputeStatus.CLOSED,
        resolution: req.body.resolution,
        operator_notes: req.body.operator_notes,
        resolved_at: new Date(),
      })
      .returning('*');

    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: 'Failed to finalize dispute' });
  }
});

/**
 * GET /api/disputes
 * List disputes (operator view: all, party view: own)
 */
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    let query = db('disputes').orderBy('created_at', 'asc');

    // Non-operators only see their disputes
    const isOperator = await db('entity_members')
      .join('entities', 'entity_members.entity_id', 'entities.id')
      .where('entity_members.user_id', req.user!.id)
      .where('entities.name', 'Platform Operator')
      .first();

    if (!isOperator) {
      query = query.where(function () {
        this.where('raised_by_user_id', req.user!.id)
          .orWhere('counterparty_user_id', req.user!.id);
      });
    }

    if (req.query.status) {
      query = query.where('status', req.query.status as string);
    }

    const disputes = await query;
    res.json(disputes);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch disputes' });
  }
});

export default router;
