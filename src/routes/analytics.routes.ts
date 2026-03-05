/**
 * Analytics & Reporting Routes
 * Spec Section 24: Operator Dashboard Metrics
 */

import { Router, Response } from 'express';
import db from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';
import { requireOperator } from '../middleware/permissions';

const router = Router();

/**
 * GET /api/analytics/dashboard
 * Operator dashboard metrics (Spec Section 24)
 */
router.get('/dashboard', authenticate, requireOperator, async (req: AuthRequest, res: Response) => {
  try {
    // Listing-to-first-offer days
    const listingToOffer = await db.raw(`
      SELECT AVG(EXTRACT(EPOCH FROM (o.created_at - l.created_at)) / 86400) as avg_days
      FROM listings l
      INNER JOIN (
        SELECT listing_id, MIN(created_at) as created_at
        FROM offers GROUP BY listing_id
      ) o ON l.id = o.listing_id
    `);

    // Offer-to-acceptance rate
    const totalOffers = await db('offers').count('id as count').first();
    const acceptedOffers = await db('offers').where('status', 'ACCEPTED').count('id as count').first();

    // Acceptance-to-close rate
    const totalDeals = await db('deals').count('id as count').first();
    const closedDeals = await db('deals').where('status', 'CLOSED').count('id as count').first();

    // Average negotiation rounds
    const avgRounds = await db('offers')
      .where('status', 'ACCEPTED')
      .avg('version as avg_rounds')
      .first();

    // Investor activity rate
    const totalInvestors = await db('entities')
      .whereIn('entity_role', ['INVESTOR', 'BOTH'])
      .count('id as count')
      .first();
    const activeInvestors = await db('offers')
      .distinct('investor_entity_id')
      .where('created_at', '>=', db.raw("NOW() - INTERVAL '30 days'"))
      .then((rows: any[]) => rows.length);

    // Revenue per deal
    const totalRevenue = await db('fee_transactions')
      .where('status', 'COLLECTED')
      .sum('amount_cents as total')
      .first();

    // Funnel metrics
    const listingViews = 0; // Would come from analytics tracking
    const offerDrafts = await db('offers').where('status', 'DRAFT').count('id as count').first();
    const offersSubmitted = await db('offers').whereNot('status', 'DRAFT').count('id as count').first();
    const depositConfirmed = await db('deals').whereNotNull('deposit_confirmed_at').count('id as count').first();
    const contractsSigned = await db('deals').whereNotNull('contract_signed_at').count('id as count').first();

    res.json({
      metrics: {
        listing_to_first_offer_days: Number(listingToOffer.rows?.[0]?.avg_days || 0).toFixed(1),
        offer_to_acceptance_rate: Number(totalOffers?.count) > 0
          ? (Number(acceptedOffers?.count) / Number(totalOffers?.count) * 100).toFixed(1) + '%'
          : '0%',
        acceptance_to_close_rate: Number(totalDeals?.count) > 0
          ? (Number(closedDeals?.count) / Number(totalDeals?.count) * 100).toFixed(1) + '%'
          : '0%',
        avg_negotiation_rounds: Number(avgRounds?.avg_rounds || 0).toFixed(1),
        investor_activity_rate: Number(totalInvestors?.count) > 0
          ? (activeInvestors / Number(totalInvestors?.count) * 100).toFixed(1) + '%'
          : '0%',
        revenue_per_deal: Number(closedDeals?.count) > 0
          ? Math.round(Number(totalRevenue?.total || 0) / Number(closedDeals?.count))
          : 0,
      },
      funnel: {
        listing_views: listingViews,
        offer_drafts: Number(offerDrafts?.count || 0),
        offers_submitted: Number(offersSubmitted?.count || 0),
        offers_accepted: Number(acceptedOffers?.count || 0),
        deposit_confirmed: Number(depositConfirmed?.count || 0),
        contracts_signed: Number(contractsSigned?.count || 0),
        deals_closed: Number(closedDeals?.count || 0),
      },
    });
  } catch (error) {
    console.error('Analytics error:', error);
    res.status(500).json({ error: 'Failed to fetch analytics' });
  }
});

export default router;
