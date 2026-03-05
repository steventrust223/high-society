/**
 * Offer Routes
 * Spec Sections 2-6, 11, 37.1: Offer lifecycle, constraints, ranking, state machine
 */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../config/database';
import { authenticate, AuthRequest, requireVerified } from '../middleware/auth';
import { canSubmitOffers, canAcceptOffers } from '../middleware/permissions';
import { offerSubmissionLimiter } from '../middleware/rate-limiter';
import { enforceTierLimits } from '../middleware/tier-access';
import { StateMachine } from '../models/state-machines';
import { OfferStatus, DealStatus, ListingStatus } from '../types/enums';
import { ConstraintService } from '../services/constraint.service';
import { RankingService } from '../services/ranking.service';
import { eventBus, Events } from '../events/event-bus';

const router = Router();

const DEFAULT_EXPIRATION_HOURS = 48;

/**
 * POST /api/offers
 * Submit a new offer (Spec Section 2: Offer Submission Process)
 */
router.post(
  '/',
  authenticate,
  requireVerified,
  canSubmitOffers,
  offerSubmissionLimiter,
  enforceTierLimits,
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        listing_id, investor_entity_id, template_type,
        offer_price, deposit_amount, verification_period_days,
        close_timeline_days, financing_type, additional_terms,
      } = req.body;

      // Verify listing is active
      const listing = await db('listings').where('id', listing_id).first();
      if (!listing || listing.status !== ListingStatus.ACTIVE) {
        res.status(400).json({ error: 'Listing not available for offers' });
        return;
      }

      // Operator-sourced unclaimed listings cannot receive offers (Spec Section 19)
      if (listing.source === 'OPERATOR_SOURCED' && !listing.claimed_at) {
        res.status(400).json({ error: 'Listing must be claimed before receiving offers' });
        return;
      }

      // Check if this is an operator offer (Spec Section 14.2)
      const isOperator = await db('entity_members')
        .join('entities', 'entity_members.entity_id', 'entities.id')
        .where('entity_members.user_id', req.user!.id)
        .where('entities.name', 'Platform Operator')
        .first();

      if (isOperator && !listing.allow_operator_offers) {
        res.status(403).json({ error: 'Seller has opted out of operator offers' });
        return;
      }

      // Check POF requirement (Spec Section 2)
      if (await ConstraintService.isPofRequired(listing_id)) {
        const pof = await db('documents')
          .where('listing_id', listing_id)
          .where('uploaded_by_user_id', req.user!.id)
          .where('doc_type', 'POF')
          .first();

        // POF can also be entity-level
        const entityPof = await db('documents')
          .join('entity_members', function () {
            this.on('documents.uploaded_by_user_id', '=', 'entity_members.user_id');
          })
          .where('entity_members.entity_id', investor_entity_id)
          .where('documents.doc_type', 'POF')
          .first();

        if (!pof && !entityPof) {
          res.status(400).json({ error: 'Proof of funds required for this listing' });
          return;
        }
      }

      // Validate against constraints (Spec Section 4)
      const violations = await ConstraintService.validateOffer(listing_id, {
        template_type,
        offer_price,
        deposit_amount,
        verification_period_days,
        close_timeline_days,
      });

      if (violations.length > 0) {
        res.status(400).json({ error: 'Offer violates listing constraints', violations });
        return;
      }

      const offerId = uuidv4();
      const expiresAt = new Date();
      expiresAt.setHours(expiresAt.getHours() + DEFAULT_EXPIRATION_HOURS);

      // Create offer
      const [offer] = await db('offers')
        .insert({
          id: offerId,
          listing_id,
          investor_entity_id,
          submitted_by_user_id: req.user!.id,
          template_type,
          status: OfferStatus.SELLER_REVIEWING, // Auto-transition DRAFT->SUBMITTED->SELLER_REVIEWING
          version: 1,
          is_operator_offer: !!isOperator,
          expires_at: expiresAt,
        })
        .returning('*');

      // Create initial terms (Spec Section 35.7)
      await db('offer_terms').insert({
        id: uuidv4(),
        offer_id: offerId,
        version: 1,
        offer_price,
        deposit_amount,
        verification_period_days,
        close_timeline_days,
        financing_type,
        additional_terms: JSON.stringify(additional_terms || {}),
        created_by: 'INVESTOR',
      });

      // Create negotiation thread (Spec Section 35.8)
      await db('negotiation_threads').insert({
        id: uuidv4(),
        offer_id: offerId,
        status: 'ACTIVE',
      });

      // Calculate rank score (Spec Section 11)
      await RankingService.scoreOffer(offerId);

      // Emit event
      await eventBus.emit({
        event: Events.OFFER_SUBMITTED,
        timestamp: new Date(),
        user_id: req.user!.id,
        listing_id,
        offer_id: offerId,
        ip_address: req.ip_address,
        data: { template_type, is_operator_offer: !!isOperator },
      });

      const fullOffer = await db('offers').where('id', offerId).first();
      const terms = await db('offer_terms').where('offer_id', offerId).first();

      res.status(201).json({ offer: fullOffer, terms });
    } catch (error) {
      console.error('Submit offer error:', error);
      res.status(500).json({ error: 'Failed to submit offer' });
    }
  }
);

/**
 * GET /api/offers/listing/:listingId
 * Seller views offers on their listing (blind - no investor identity, Spec Section 1)
 */
router.get('/listing/:listingId', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const listing = await db('listings').where('id', req.params.listingId).first();
    if (!listing) {
      res.status(404).json({ error: 'Listing not found' });
      return;
    }

    // Verify seller access
    const isSeller = await db('entity_members')
      .where('entity_id', listing.seller_entity_id)
      .where('user_id', req.user!.id)
      .whereNotNull('accepted_at')
      .first();

    if (!isSeller) {
      res.status(403).json({ error: 'Only the listing seller can view all offers' });
      return;
    }

    const sortBy = (req.query.sort_by as string) || 'rank_score';
    const offers = await RankingService.getRankedOffers(
      req.params.listingId,
      sortBy as 'rank_score' | 'offer_price' | 'close_timeline_days'
    );

    // Strip investor identity per Spec Section 1 (Seller View)
    const blindOffers = offers.map((o: any) => ({
      id: o.id,
      template_type: o.template_type,
      status: o.status,
      version: o.version,
      is_operator_offer: o.is_operator_offer,
      rank_score: o.rank_score,
      expires_at: o.expires_at,
      offer_price: o.offer_price,
      deposit_amount: o.deposit_amount,
      close_timeline_days: o.close_timeline_days,
      financing_type: o.financing_type,
      reputation_score: o.reputation_score,
      tier: o.tier,
      // NO investor_entity_id, NO submitted_by_user_id
    }));

    res.json(blindOffers);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch offers' });
  }
});

/**
 * GET /api/offers/my
 * Investor views their own offers (Spec Section 1: Investor View)
 */
router.get('/my', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const entityIds = await db('entity_members')
      .where('user_id', req.user!.id)
      .whereNotNull('accepted_at')
      .pluck('entity_id');

    const offers = await db('offers')
      .whereIn('investor_entity_id', entityIds)
      .join('offer_terms', function () {
        this.on('offers.id', '=', 'offer_terms.offer_id')
          .andOn('offers.version', '=', 'offer_terms.version');
      })
      .select('offers.*', 'offer_terms.*')
      .orderBy('offers.created_at', 'desc');

    res.json(offers);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch your offers' });
  }
});

/**
 * POST /api/offers/:id/counter
 * Issue a counteroffer (Spec Section 6)
 */
router.post('/:id/counter', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const offer = await db('offers').where('id', req.params.id).first();
    if (!offer) {
      res.status(404).json({ error: 'Offer not found' });
      return;
    }

    const {
      offer_price, deposit_amount, verification_period_days,
      close_timeline_days, financing_type, additional_terms,
    } = req.body;

    // Determine who is countering
    const listing = await db('listings').where('id', offer.listing_id).first();
    const isSeller = await db('entity_members')
      .where('entity_id', listing.seller_entity_id)
      .where('user_id', req.user!.id)
      .whereNotNull('accepted_at')
      .first();

    const isInvestor = await db('entity_members')
      .where('entity_id', offer.investor_entity_id)
      .where('user_id', req.user!.id)
      .whereNotNull('accepted_at')
      .first();

    // Validate state transition
    if (isSeller) {
      StateMachine.validateOfferTransition(offer.status as OfferStatus, OfferStatus.COUNTERED);
    } else if (isInvestor) {
      StateMachine.validateOfferTransition(offer.status as OfferStatus, OfferStatus.COUNTERED);
    } else {
      res.status(403).json({ error: 'Only the seller or investor can counter' });
      return;
    }

    const newVersion = offer.version + 1;
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + DEFAULT_EXPIRATION_HOURS);

    // Create new terms version (Spec Section 32: Versioning)
    await db('offer_terms').insert({
      id: uuidv4(),
      offer_id: req.params.id,
      version: newVersion,
      offer_price,
      deposit_amount,
      verification_period_days,
      close_timeline_days,
      financing_type,
      additional_terms: JSON.stringify(additional_terms || {}),
      created_by: isSeller ? 'SELLER' : 'INVESTOR',
    });

    // Update offer status (auto-transitions to reviewing state)
    const nextStatus = isSeller ? OfferStatus.INVESTOR_REVIEWING : OfferStatus.SELLER_REVIEWING;

    await db('offers')
      .where('id', req.params.id)
      .update({
        status: OfferStatus.COUNTERED,
        version: newVersion,
        expires_at: expiresAt,
        updated_at: new Date(),
      });

    // Auto-transition to reviewing state
    await db('offers')
      .where('id', req.params.id)
      .update({ status: nextStatus });

    await eventBus.emit({
      event: Events.OFFER_COUNTERED,
      timestamp: new Date(),
      user_id: req.user!.id,
      listing_id: offer.listing_id,
      offer_id: req.params.id,
      ip_address: req.ip_address,
      data: { version: newVersion, countered_by: isSeller ? 'SELLER' : 'INVESTOR' },
    });

    const updated = await db('offers').where('id', req.params.id).first();
    const terms = await db('offer_terms')
      .where('offer_id', req.params.id)
      .where('version', newVersion)
      .first();

    res.json({ offer: updated, terms });
  } catch (error: any) {
    if (error.message?.includes('Invalid offer state')) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Failed to counter offer' });
  }
});

/**
 * POST /api/offers/:id/accept
 * Accept an offer (Spec Sections 8, 9, 37.1)
 */
router.post('/:id/accept', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const offer = await db('offers').where('id', req.params.id).first();
    if (!offer) {
      res.status(404).json({ error: 'Offer not found' });
      return;
    }

    // Determine if this is seller accepting or investor accepting counteroffer
    const listing = await db('listings').where('id', offer.listing_id).first();
    const isSeller = await db('entity_members')
      .where('entity_id', listing.seller_entity_id)
      .where('user_id', req.user!.id)
      .whereIn('role', ['OWNER'])
      .whereNotNull('accepted_at')
      .first();

    const isInvestor = await db('entity_members')
      .where('entity_id', offer.investor_entity_id)
      .where('user_id', req.user!.id)
      .whereIn('role', ['OWNER'])
      .whereNotNull('accepted_at')
      .first();

    if (!isSeller && !isInvestor) {
      res.status(403).json({ error: 'Only entity owners can accept offers' });
      return;
    }

    StateMachine.validateOfferTransition(offer.status as OfferStatus, OfferStatus.ACCEPTED);

    // Update offer to ACCEPTED
    await db('offers')
      .where('id', req.params.id)
      .update({ status: OfferStatus.ACCEPTED, updated_at: new Date() });

    // Create deal record (Spec Section 35.10)
    const depositDueAt = new Date();
    depositDueAt.setHours(depositDueAt.getHours() + 48);

    const terms = await db('offer_terms')
      .where('offer_id', req.params.id)
      .orderBy('version', 'desc')
      .first();

    // Calculate platform fee (Spec Section 28: 1-3% success fee)
    const platformFee = Math.round(Number(terms.offer_price) * 0.02); // 2% default

    const dealId = uuidv4();
    const [deal] = await db('deals')
      .insert({
        id: dealId,
        offer_id: req.params.id,
        listing_id: offer.listing_id,
        buyer_entity_id: offer.investor_entity_id,
        seller_entity_id: listing.seller_entity_id,
        status: DealStatus.DEPOSIT_PENDING,
        deposit_due_at: depositDueAt,
        platform_fee_cents: platformFee,
        fee_status: 'PENDING',
      })
      .returning('*');

    // Transition listing to UNDER_CONTRACT (Spec Section 37.3)
    StateMachine.validateListingTransition(listing.status as ListingStatus, ListingStatus.UNDER_CONTRACT);
    await db('listings')
      .where('id', offer.listing_id)
      .update({ status: ListingStatus.UNDER_CONTRACT, updated_at: new Date() });

    // Identity reveal (Spec Section 8: one-way unlock)
    const buyerEntity = await db('entities').where('id', offer.investor_entity_id).first();
    const buyerUser = await db('users').where('id', offer.submitted_by_user_id).first();

    await eventBus.emit({
      event: Events.OFFER_ACCEPTED,
      timestamp: new Date(),
      user_id: req.user!.id,
      deal_id: dealId,
      listing_id: offer.listing_id,
      offer_id: req.params.id,
      ip_address: req.ip_address,
      data: {
        buyer_entity_id: offer.investor_entity_id,
        seller_entity_id: listing.seller_entity_id,
      },
    });

    res.json({
      deal,
      identity_revealed: {
        buyer_name: `${buyerUser.first_name} ${buyerUser.last_name}`,
        entity_name: buyerEntity.name,
        contact_email: buyerUser.email,
        contact_phone: buyerUser.phone,
      },
    });
  } catch (error: any) {
    if (error.message?.includes('Invalid')) {
      res.status(400).json({ error: error.message });
      return;
    }
    console.error('Accept offer error:', error);
    res.status(500).json({ error: 'Failed to accept offer' });
  }
});

/**
 * POST /api/offers/:id/reject
 */
router.post('/:id/reject', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const offer = await db('offers').where('id', req.params.id).first();
    if (!offer) {
      res.status(404).json({ error: 'Offer not found' });
      return;
    }

    StateMachine.validateOfferTransition(offer.status as OfferStatus, OfferStatus.REJECTED);

    await db('offers')
      .where('id', req.params.id)
      .update({ status: OfferStatus.REJECTED, updated_at: new Date() });

    // Archive negotiation thread
    await db('negotiation_threads')
      .where('offer_id', req.params.id)
      .update({ status: 'ARCHIVED' });

    await eventBus.emit({
      event: Events.OFFER_REJECTED,
      timestamp: new Date(),
      user_id: req.user!.id,
      listing_id: offer.listing_id,
      offer_id: req.params.id,
      ip_address: req.ip_address,
      data: {},
    });

    res.json({ status: 'rejected' });
  } catch (error: any) {
    if (error.message?.includes('Invalid')) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Failed to reject offer' });
  }
});

/**
 * POST /api/offers/:id/withdraw
 * Investor withdraws offer (Spec Section 22)
 */
router.post('/:id/withdraw', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const offer = await db('offers').where('id', req.params.id).first();
    if (!offer) {
      res.status(404).json({ error: 'Offer not found' });
      return;
    }

    // Only the investor can withdraw
    const isInvestor = await db('entity_members')
      .where('entity_id', offer.investor_entity_id)
      .where('user_id', req.user!.id)
      .whereNotNull('accepted_at')
      .first();

    if (!isInvestor) {
      res.status(403).json({ error: 'Only the investor can withdraw their offer' });
      return;
    }

    const postAcceptance = offer.status === OfferStatus.ACCEPTED;

    StateMachine.validateOfferTransition(offer.status as OfferStatus, OfferStatus.WITHDRAWN);

    await db('offers')
      .where('id', req.params.id)
      .update({ status: OfferStatus.WITHDRAWN, updated_at: new Date() });

    await db('negotiation_threads')
      .where('offer_id', req.params.id)
      .update({ status: 'ARCHIVED' });

    await eventBus.emit({
      event: Events.OFFER_WITHDRAWN,
      timestamp: new Date(),
      user_id: req.user!.id,
      listing_id: offer.listing_id,
      offer_id: req.params.id,
      ip_address: req.ip_address,
      data: {
        post_acceptance: postAcceptance,
        entity_id: offer.investor_entity_id,
      },
    });

    res.json({
      status: 'withdrawn',
      penalty_applied: postAcceptance,
      message: postAcceptance
        ? 'Post-acceptance withdrawal: reputation penalty of -0.5 applied'
        : 'Offer withdrawn successfully',
    });
  } catch (error: any) {
    if (error.message?.includes('Invalid')) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Failed to withdraw offer' });
  }
});

export default router;
