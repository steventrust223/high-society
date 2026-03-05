/**
 * Quantum Score Service
 * Spec Section 15.1: AI Offer Validation using PropStream
 *
 * Score: 0-100 scale
 *   85-100 = Strong Offer
 *   65-84  = Fair Offer
 *   40-64  = Below Market
 *   0-39   = Aggressive
 *
 * Confidence: based on comp count
 *   5+ = High, 3-4 = Medium, 1-2 = Low, 0 = Insufficient
 *
 * Caching: 24 hours per listing via propstream_cache table
 */

import db from '../config/database';
import { MarketPosition, ConfidenceLevel } from '../types/enums';
import { eventBus, Events } from '../events/event-bus';

export class QuantumScoreService {
  /**
   * Calculate Quantum Score for an offer
   * Called on offer.submitted event
   */
  static async scoreOffer(offerId: string): Promise<void> {
    const offer = await db('offers').where('id', offerId).first();
    if (!offer) return;

    const terms = await db('offer_terms')
      .where('offer_id', offerId)
      .orderBy('version', 'desc')
      .first();
    if (!terms) return;

    try {
      // Check cache first (24hr TTL)
      let cache = await db('propstream_cache')
        .where('listing_id', offer.listing_id)
        .where('expires_at', '>', new Date())
        .first();

      if (!cache) {
        cache = await this.fetchPropStreamData(offer.listing_id);
      }

      if (!cache || cache.comp_count === 0) {
        // Insufficient data - score unavailable but offer proceeds
        await eventBus.emit({
          event: Events.QUANTUM_FAILED,
          timestamp: new Date(),
          offer_id: offerId,
          listing_id: offer.listing_id,
          data: { reason: 'Insufficient comparable data' },
        });
        return;
      }

      const offerPrice = Number(terms.offer_price);
      const medianValue = Number(cache.adjusted_median_value_cents);

      // Calculate price-to-value percentage
      const priceToValuePct = medianValue > 0
        ? (offerPrice / medianValue) * 100
        : 0;

      // Determine score (0-100)
      const score = this.calculateScore(priceToValuePct);

      // Determine market position
      const marketPosition = this.getMarketPosition(score);

      // Determine confidence level
      const confidence = this.getConfidence(cache.comp_count);

      // Store quantum score
      await db('quantum_scores').insert({
        offer_id: offerId,
        listing_id: offer.listing_id,
        propstream_cache_id: cache.id,
        score,
        market_position: marketPosition,
        confidence,
        offer_price_cents: offerPrice,
        comp_median_cents: medianValue,
        price_to_value_pct: priceToValuePct,
      });

      await eventBus.emit({
        event: Events.QUANTUM_SCORED,
        timestamp: new Date(),
        offer_id: offerId,
        listing_id: offer.listing_id,
        data: { score, market_position: marketPosition, confidence },
      });
    } catch (error) {
      console.error('Quantum Score calculation failed:', error);
      await eventBus.emit({
        event: Events.QUANTUM_FAILED,
        timestamp: new Date(),
        offer_id: offerId,
        listing_id: offer.listing_id,
        data: { reason: 'PropStream API unavailable' },
      });
    }
  }

  /**
   * Fetch comparable sales from PropStream API
   * Spec: 1 mile radius, 6 month lookback
   */
  private static async fetchPropStreamData(listingId: string) {
    const listing = await db('listings').where('id', listingId).first();
    if (!listing) return null;

    const apiKey = process.env.PROPSTREAM_API_KEY;
    if (!apiKey) {
      console.warn('PropStream API key not configured');
      return null;
    }

    // PropStream API call placeholder
    // In production, this would call the PropStream API
    const mockResponse = {
      comps: [],
      median_value: 0,
    };

    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 24);

    const [cache] = await db('propstream_cache')
      .insert({
        listing_id: listingId,
        raw_response: JSON.stringify(mockResponse),
        comp_count: mockResponse.comps.length,
        adjusted_median_value_cents: mockResponse.median_value,
        search_radius_miles: 1.0,
        search_months: 6,
        expires_at: expiresAt,
      })
      .returning('*');

    return cache;
  }

  private static calculateScore(priceToValuePct: number): number {
    // Map price-to-value percentage to 0-100 score
    // 100% of market value = ~75 score (Fair-Strong boundary)
    // Above market = higher score, below = lower
    if (priceToValuePct >= 105) return Math.min(100, 85 + (priceToValuePct - 105));
    if (priceToValuePct >= 95) return 65 + ((priceToValuePct - 95) / 10) * 20;
    if (priceToValuePct >= 75) return 40 + ((priceToValuePct - 75) / 20) * 25;
    if (priceToValuePct >= 50) return 15 + ((priceToValuePct - 50) / 25) * 25;
    return Math.max(0, priceToValuePct / 50 * 15);
  }

  private static getMarketPosition(score: number): MarketPosition {
    if (score >= 85) return MarketPosition.STRONG;
    if (score >= 65) return MarketPosition.FAIR;
    if (score >= 40) return MarketPosition.BELOW_MARKET;
    return MarketPosition.AGGRESSIVE;
  }

  private static getConfidence(compCount: number): ConfidenceLevel {
    if (compCount >= 5) return ConfidenceLevel.HIGH;
    if (compCount >= 3) return ConfidenceLevel.MEDIUM;
    if (compCount >= 1) return ConfidenceLevel.LOW;
    return ConfidenceLevel.INSUFFICIENT;
  }

  /**
   * Get quantum score for display to seller
   * Includes disclaimer per Spec Section 29.2
   */
  static async getScoreForOffer(offerId: string) {
    const score = await db('quantum_scores').where('offer_id', offerId).first();
    if (!score) {
      return { available: false, message: 'Score Unavailable' };
    }
    return {
      available: true,
      score: score.score,
      market_position: score.market_position,
      confidence: score.confidence,
      comp_count: (await db('propstream_cache').where('id', score.propstream_cache_id).first())?.comp_count,
      disclaimer: 'Quantum Score is informational only, generated from PropStream comparable sales data. It does not constitute an appraisal or financial advice. Accuracy depends on available comparable data. Users must conduct their own due diligence.',
    };
  }
}
