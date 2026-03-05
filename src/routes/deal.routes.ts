/**
 * Deal Routes
 * Spec Sections 7, 9, 17, 21, 37.2: Deal lifecycle, EMD, contracts, fallback
 */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';
import { StateMachine } from '../models/state-machines';
import { DealStatus, ListingStatus, FeeType, FeeCollectionMethod } from '../types/enums';
import { RankingService } from '../services/ranking.service';
import { eventBus, Events } from '../events/event-bus';

const router = Router();

/**
 * GET /api/deals/:id
 * Get deal details
 */
router.get('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const deal = await db('deals').where('id', req.params.id).first();
    if (!deal) {
      res.status(404).json({ error: 'Deal not found' });
      return;
    }

    // Verify user is part of the deal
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
      res.status(403).json({ error: 'Not authorized to view this deal' });
      return;
    }

    const offer = await db('offers').where('id', deal.offer_id).first();
    const terms = await db('offer_terms')
      .where('offer_id', deal.offer_id)
      .orderBy('version', 'desc')
      .first();
    const documents = await db('documents').where('deal_id', deal.id);

    res.json({ deal, offer, terms, documents });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch deal' });
  }
});

/**
 * POST /api/deals/:id/confirm-deposit
 * Confirm EMD deposit (Spec Section 7, 17)
 * Can be triggered by escrow webhook or operator manual entry
 */
router.post('/:id/confirm-deposit', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const deal = await db('deals').where('id', req.params.id).first();
    if (!deal) {
      res.status(404).json({ error: 'Deal not found' });
      return;
    }

    StateMachine.validateDealTransition(deal.status as DealStatus, DealStatus.DEPOSIT_CONFIRMED);

    const [updated] = await db('deals')
      .where('id', req.params.id)
      .update({
        status: DealStatus.DEPOSIT_CONFIRMED,
        deposit_confirmed_at: new Date(),
      })
      .returning('*');

    await eventBus.emit({
      event: Events.DEAL_DEPOSIT_CONFIRMED,
      timestamp: new Date(),
      user_id: req.user!.id,
      deal_id: req.params.id,
      listing_id: deal.listing_id,
      offer_id: deal.offer_id,
      ip_address: req.ip_address,
      data: {},
    });

    res.json(updated);
  } catch (error: any) {
    if (error.message?.includes('Invalid deal state')) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Failed to confirm deposit' });
  }
});

/**
 * POST /api/deals/:id/send-contract
 * Trigger contract generation via SignWell (Spec Section 9)
 */
router.post('/:id/send-contract', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const deal = await db('deals').where('id', req.params.id).first();
    if (!deal) {
      res.status(404).json({ error: 'Deal not found' });
      return;
    }

    StateMachine.validateDealTransition(deal.status as DealStatus, DealStatus.CONTRACT_SENT);

    // SignWell integration placeholder
    const signwellDocId = `sw_${uuidv4()}`;

    // Create document record
    await db('documents').insert({
      id: uuidv4(),
      deal_id: deal.id,
      listing_id: deal.listing_id,
      uploaded_by_user_id: req.user!.id,
      doc_type: 'CONTRACT',
      version: 1,
      file_url: `signwell://documents/${signwellDocId}`,
      signwell_id: signwellDocId,
      status: 'SENT',
    });

    const [updated] = await db('deals')
      .where('id', req.params.id)
      .update({
        status: DealStatus.CONTRACT_SENT,
        contract_sent_at: new Date(),
      })
      .returning('*');

    await eventBus.emit({
      event: Events.DEAL_CONTRACT_SENT,
      timestamp: new Date(),
      user_id: req.user!.id,
      deal_id: req.params.id,
      listing_id: deal.listing_id,
      offer_id: deal.offer_id,
      ip_address: req.ip_address,
      data: { signwell_id: signwellDocId },
    });

    res.json(updated);
  } catch (error: any) {
    if (error.message?.includes('Invalid deal state')) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Failed to send contract' });
  }
});

/**
 * POST /api/deals/:id/sign-contract
 * Mark contract as signed (triggered by SignWell webhook)
 */
router.post('/:id/sign-contract', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const deal = await db('deals').where('id', req.params.id).first();
    if (!deal) {
      res.status(404).json({ error: 'Deal not found' });
      return;
    }

    StateMachine.validateDealTransition(deal.status as DealStatus, DealStatus.CONTRACT_SIGNED);

    // Update document status
    await db('documents')
      .where('deal_id', deal.id)
      .where('doc_type', 'CONTRACT')
      .update({ status: 'SIGNED' });

    const [updated] = await db('deals')
      .where('id', req.params.id)
      .update({
        status: DealStatus.CONTRACT_SIGNED,
        contract_signed_at: new Date(),
      })
      .returning('*');

    // Generate fee instruction letter (Spec Section 28.2)
    await db('documents').insert({
      id: uuidv4(),
      deal_id: deal.id,
      listing_id: deal.listing_id,
      uploaded_by_user_id: req.user!.id,
      doc_type: 'FEE_INSTRUCTION',
      version: 1,
      file_url: `generated://fee-instruction/${deal.id}`,
      status: 'SENT',
    });

    // Create fee transaction record
    await db('fee_transactions').insert({
      id: uuidv4(),
      deal_id: deal.id,
      fee_type: FeeType.SUCCESS,
      amount_cents: deal.platform_fee_cents,
      collection_method: FeeCollectionMethod.SETTLEMENT,
      status: 'PENDING',
    });

    await eventBus.emit({
      event: Events.DEAL_CONTRACT_SIGNED,
      timestamp: new Date(),
      user_id: req.user!.id,
      deal_id: req.params.id,
      listing_id: deal.listing_id,
      offer_id: deal.offer_id,
      ip_address: req.ip_address,
      data: {},
    });

    res.json(updated);
  } catch (error: any) {
    if (error.message?.includes('Invalid deal state')) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Failed to sign contract' });
  }
});

/**
 * POST /api/deals/:id/close
 * Mark deal as closed (Spec Section 28.2)
 */
router.post('/:id/close', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const deal = await db('deals').where('id', req.params.id).first();
    if (!deal) {
      res.status(404).json({ error: 'Deal not found' });
      return;
    }

    // Must go through CLOSING first
    if (deal.status === DealStatus.CONTRACT_SIGNED) {
      StateMachine.validateDealTransition(deal.status as DealStatus, DealStatus.CLOSING);
      await db('deals').where('id', req.params.id).update({ status: DealStatus.CLOSING });
    }

    StateMachine.validateDealTransition(DealStatus.CLOSING, DealStatus.CLOSED);

    // Mark fee as collected
    await db('fee_transactions')
      .where('deal_id', deal.id)
      .update({ status: 'COLLECTED', collected_at: new Date() });

    // Close listing (Spec Section 37.3)
    await db('listings')
      .where('id', deal.listing_id)
      .update({ status: ListingStatus.CLOSED, updated_at: new Date() });

    const [updated] = await db('deals')
      .where('id', req.params.id)
      .update({
        status: DealStatus.CLOSED,
        closed_at: new Date(),
        fee_status: 'COLLECTED',
      })
      .returning('*');

    await eventBus.emit({
      event: Events.DEAL_CLOSED,
      timestamp: new Date(),
      user_id: req.user!.id,
      deal_id: req.params.id,
      listing_id: deal.listing_id,
      offer_id: deal.offer_id,
      ip_address: req.ip_address,
      data: {
        buyer_entity_id: deal.buyer_entity_id,
        seller_entity_id: deal.seller_entity_id,
      },
    });

    res.json(updated);
  } catch (error: any) {
    if (error.message?.includes('Invalid deal state')) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Failed to close deal' });
  }
});

/**
 * POST /api/deals/:id/fail
 * Mark deal as failed, trigger fallback (Spec Section 21)
 */
router.post('/:id/fail', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const deal = await db('deals').where('id', req.params.id).first();
    if (!deal) {
      res.status(404).json({ error: 'Deal not found' });
      return;
    }

    const { failure_reason } = req.body;

    StateMachine.validateDealTransition(deal.status as DealStatus, DealStatus.FAILED);

    const [updated] = await db('deals')
      .where('id', req.params.id)
      .update({
        status: DealStatus.FAILED,
        failed_at: new Date(),
        failure_reason,
      })
      .returning('*');

    // Archive negotiation thread (Spec Section 21.3)
    await db('negotiation_threads')
      .where('offer_id', deal.offer_id)
      .update({ status: 'ARCHIVED' });

    // Return listing to ACTIVE (Spec Section 37.3)
    await db('listings')
      .where('id', deal.listing_id)
      .update({ status: ListingStatus.ACTIVE, updated_at: new Date() });

    // Find next-ranked offer for fallback (Spec Section 21.2)
    const nextOffer = await RankingService.getNextRankedOffer(deal.listing_id, deal.offer_id);

    await eventBus.emit({
      event: Events.DEAL_FAILED,
      timestamp: new Date(),
      user_id: req.user!.id,
      deal_id: req.params.id,
      listing_id: deal.listing_id,
      offer_id: deal.offer_id,
      ip_address: req.ip_address,
      data: { failure_reason, next_offer_id: nextOffer?.id },
    });

    res.json({
      deal: updated,
      fallback: nextOffer
        ? { next_offer_id: nextOffer.id, message: 'Next-ranked offer available for fallback' }
        : { message: 'No eligible fallback offers. Listing returned to ACTIVE.' },
    });
  } catch (error: any) {
    if (error.message?.includes('Invalid deal state')) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Failed to mark deal as failed' });
  }
});

export default router;
