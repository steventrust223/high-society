/**
 * Offer Ranking Engine
 * Spec Section 11: Weighted scoring for offers
 *
 * Default weights:
 *   Offer price: 40%, EMD amount: 20%, Close speed: 15%,
 *   Financing risk: 15%, Buyer reputation: 10%
 */

import db from '../config/database';
import { FinancingType } from '../types/enums';

// Financing risk scores (lower = lower risk = better score)
const FINANCING_RISK: Record<string, number> = {
  [FinancingType.CASH]: 1.0,
  [FinancingType.CONVENTIONAL]: 0.75,
  [FinancingType.HARD_MONEY]: 0.6,
  [FinancingType.SELLER_FINANCE]: 0.5,
  [FinancingType.SUBJECT_TO]: 0.4,
  [FinancingType.OTHER]: 0.3,
};

const WEIGHTS = {
  price: 0.40,
  deposit: 0.20,
  close_speed: 0.15,
  financing_risk: 0.15,
  reputation: 0.10,
};

export class RankingService {
  /**
   * Calculate and store rank score for an offer
   */
  static async scoreOffer(offerId: string): Promise<number> {
    const offer = await db('offers').where('id', offerId).first();
    if (!offer) throw new Error('Offer not found');

    const terms = await db('offer_terms')
      .where('offer_id', offerId)
      .orderBy('version', 'desc')
      .first();
    if (!terms) throw new Error('Offer terms not found');

    const listing = await db('listings').where('id', offer.listing_id).first();
    if (!listing) throw new Error('Listing not found');

    const entity = await db('entities').where('id', offer.investor_entity_id).first();
    if (!entity) throw new Error('Entity not found');

    // Normalize each factor to 0-1 scale
    const askingPrice = Number(listing.asking_price);

    // Price: higher offer relative to asking = better
    const priceScore = askingPrice > 0
      ? Math.min(Number(terms.offer_price) / askingPrice, 1.5)
      : 0.5;

    // Deposit: higher deposit relative to asking = better
    const depositScore = askingPrice > 0
      ? Math.min(Number(terms.deposit_amount) / (askingPrice * 0.1), 1.0) // 10% as benchmark
      : 0.5;

    // Close speed: faster = better (inverse, capped at 90 days)
    const closeScore = Math.max(0, 1 - (terms.close_timeline_days / 90));

    // Financing risk
    const financingScore = FINANCING_RISK[terms.financing_type] || 0.3;

    // Buyer reputation (0-5 scale, normalize to 0-1)
    const reputationScore = Number(entity.reputation_score) / 5;

    const compositeScore =
      (priceScore * WEIGHTS.price) +
      (depositScore * WEIGHTS.deposit) +
      (closeScore * WEIGHTS.close_speed) +
      (financingScore * WEIGHTS.financing_risk) +
      (reputationScore * WEIGHTS.reputation);

    // Scale to 0-10000 for DECIMAL(10,4) storage
    const finalScore = Math.round(compositeScore * 10000) / 10000;

    await db('offers')
      .where('id', offerId)
      .update({ rank_score: finalScore });

    return finalScore;
  }

  /**
   * Get ranked offers for a listing
   * Spec Section 11: Sellers sort by price, speed, or composite
   */
  static async getRankedOffers(
    listingId: string,
    sortBy: 'rank_score' | 'offer_price' | 'close_timeline_days' = 'rank_score'
  ) {
    const query = db('offers')
      .join('offer_terms', function () {
        this.on('offers.id', '=', 'offer_terms.offer_id')
          .andOn('offers.version', '=', 'offer_terms.version');
      })
      .join('entities', 'offers.investor_entity_id', 'entities.id')
      .where('offers.listing_id', listingId)
      .whereIn('offers.status', ['SELLER_REVIEWING', 'COUNTERED', 'INVESTOR_REVIEWING'])
      .select(
        'offers.*',
        'offer_terms.offer_price',
        'offer_terms.deposit_amount',
        'offer_terms.close_timeline_days',
        'offer_terms.financing_type',
        'entities.reputation_score',
        'entities.tier'
      );

    if (sortBy === 'offer_price') {
      query.orderBy('offer_terms.offer_price', 'desc');
    } else if (sortBy === 'close_timeline_days') {
      query.orderBy('offer_terms.close_timeline_days', 'asc');
    } else {
      query.orderBy('offers.rank_score', 'desc');
    }

    return query;
  }

  /**
   * Get next-ranked offer for fallback process
   * Spec Section 21.2: Automatic Fallback
   */
  static async getNextRankedOffer(listingId: string, excludeOfferId?: string) {
    const query = db('offers')
      .where('listing_id', listingId)
      .whereIn('status', ['SELLER_REVIEWING', 'INVESTOR_REVIEWING'])
      .where('expires_at', '>', new Date())
      .orderBy('rank_score', 'desc');

    if (excludeOfferId) {
      query.whereNot('id', excludeOfferId);
    }

    return query.first();
  }
}
