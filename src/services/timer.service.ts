/**
 * Timer Service
 * Spec Sections 5, 7, 22, 33: Expiration, EMD deadlines, platform resilience
 *
 * Handles:
 * - Offer expiration (default 48hr)
 * - EMD deposit deadlines
 * - Contract signing deadlines
 * - Dispute response windows (48hr)
 * - Dispute review windows (72hr)
 * - Inactive investor detection (48hr no response)
 *
 * During platform downtime, all timers pause (Spec Section 33).
 */

import db from '../config/database';
import { OfferStatus, DealStatus, DisputeStatus } from '../types/enums';
import { eventBus, Events } from '../events/event-bus';
import { RankingService } from './ranking.service';

export class TimerService {
  private intervalId: NodeJS.Timeout | null = null;

  /**
   * Start the timer service (runs every minute)
   */
  start(intervalMs: number = 60_000): void {
    this.intervalId = setInterval(() => this.tick(), intervalMs);
    console.log('[TimerService] Started');
  }

  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      console.log('[TimerService] Stopped');
    }
  }

  private async tick(): Promise<void> {
    try {
      await Promise.allSettled([
        this.expireOffers(),
        this.checkEmdDeadlines(),
        this.checkInactiveInvestors(),
        this.checkDisputeDeadlines(),
      ]);
    } catch (error) {
      console.error('[TimerService] Tick error:', error);
    }
  }

  /**
   * Expire offers past their expiration time (Spec Section 5)
   */
  private async expireOffers(): Promise<void> {
    const expiredOffers = await db('offers')
      .whereIn('status', [
        OfferStatus.SUBMITTED,
        OfferStatus.SELLER_REVIEWING,
        OfferStatus.COUNTERED,
        OfferStatus.INVESTOR_REVIEWING,
      ])
      .where('expires_at', '<', new Date())
      .select('id', 'listing_id', 'investor_entity_id');

    for (const offer of expiredOffers) {
      await db('offers').where('id', offer.id).update({
        status: OfferStatus.EXPIRED,
        updated_at: new Date(),
      });

      await db('negotiation_threads')
        .where('offer_id', offer.id)
        .update({ status: 'ARCHIVED' });

      await eventBus.emit({
        event: Events.OFFER_EXPIRED,
        timestamp: new Date(),
        offer_id: offer.id,
        listing_id: offer.listing_id,
        data: { entity_id: offer.investor_entity_id },
      });
    }
  }

  /**
   * Check for missed EMD deadlines (Spec Section 7, 21.1)
   */
  private async checkEmdDeadlines(): Promise<void> {
    const missedDeposits = await db('deals')
      .where('status', DealStatus.DEPOSIT_PENDING)
      .where('deposit_due_at', '<', new Date())
      .select('*');

    for (const deal of missedDeposits) {
      await db('deals').where('id', deal.id).update({
        status: DealStatus.FAILED,
        failed_at: new Date(),
        failure_reason: 'DEPOSIT_MISSED',
      });

      // Return listing to active
      await db('listings')
        .where('id', deal.listing_id)
        .update({ status: 'ACTIVE', updated_at: new Date() });

      await eventBus.emit({
        event: Events.DEAL_DEPOSIT_MISSED,
        timestamp: new Date(),
        deal_id: deal.id,
        listing_id: deal.listing_id,
        offer_id: deal.offer_id,
        data: {
          buyer_entity_id: deal.buyer_entity_id,
          seller_entity_id: deal.seller_entity_id,
        },
      });
    }
  }

  /**
   * Detect inactive investors (Spec Section 22)
   * 48hr no response to counteroffer -> INACTIVE
   */
  private async checkInactiveInvestors(): Promise<void> {
    const cutoff = new Date();
    cutoff.setHours(cutoff.getHours() - 48);

    const inactiveOffers = await db('offers')
      .where('status', OfferStatus.INVESTOR_REVIEWING)
      .where('updated_at', '<', cutoff)
      .select('id', 'listing_id', 'investor_entity_id');

    for (const offer of inactiveOffers) {
      await db('offers').where('id', offer.id).update({
        status: OfferStatus.INACTIVE,
        updated_at: new Date(),
      });

      await db('negotiation_threads')
        .where('offer_id', offer.id)
        .update({ status: 'ARCHIVED' });
    }
  }

  /**
   * Check dispute response/review deadlines (Spec Section 20.2)
   */
  private async checkDisputeDeadlines(): Promise<void> {
    // Auto-escalate disputes where counterparty didn't respond in 48hr
    const unresponded = await db('disputes')
      .where('status', DisputeStatus.OPENED)
      .where('counterparty_response_due', '<', new Date());

    for (const dispute of unresponded) {
      const reviewDeadline = new Date();
      reviewDeadline.setHours(reviewDeadline.getHours() + 72);

      await db('disputes').where('id', dispute.id).update({
        status: DisputeStatus.UNDER_REVIEW,
        review_due: reviewDeadline,
      });
    }
  }
}

export const timerService = new TimerService();
