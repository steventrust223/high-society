/**
 * Reputation Service
 * Spec Section 12: Reputation System
 *
 * Scores based on: deals closed, EMD reliability, offer follow-through, response speed.
 * Initial score: 3.0 / 5.0. Updates after each transaction.
 */

import db from '../config/database';

export class ReputationService {
  /**
   * Apply a reputation penalty to an entity
   * Spec Section 22: -0.5 for post-acceptance withdrawal
   * Spec Section 21.1: -0.3 for missed EMD
   */
  static async applyPenalty(entityId: string, delta: number, reason: string): Promise<void> {
    const entity = await db('entities').where('id', entityId).first();
    if (!entity) return;

    const newScore = Math.max(0, Math.min(5, Number(entity.reputation_score) + delta));

    await db('entities')
      .where('id', entityId)
      .update({ reputation_score: newScore });

    console.log(`[Reputation] Entity ${entityId}: ${delta} (${reason}). New: ${newScore}`);
  }

  /**
   * Update reputation on successful deal close
   * Spec Section 12: Score updates after each completed transaction
   */
  static async updateOnDealClose(buyerEntityId: string, sellerEntityId: string): Promise<void> {
    // Increment deals_closed for both parties
    await db('entities')
      .where('id', buyerEntityId)
      .increment('deals_closed', 1);

    await db('entities')
      .where('id', sellerEntityId)
      .increment('deals_closed', 1);

    // Boost reputation for successful close
    await this.applyPenalty(buyerEntityId, 0.1, 'Deal closed successfully');
    await this.applyPenalty(sellerEntityId, 0.1, 'Deal closed successfully');

    // Update EMD reliability percentage for buyer
    await this.recalculateEmdReliability(buyerEntityId);

    // Check tier upgrades
    await this.checkTierUpgrade(buyerEntityId);
  }

  /**
   * Recalculate EMD reliability as % of on-time deposits
   */
  static async recalculateEmdReliability(entityId: string): Promise<void> {
    const deals = await db('deals')
      .where('buyer_entity_id', entityId)
      .whereNotNull('deposit_due_at');

    if (deals.length === 0) return;

    const onTime = deals.filter(
      (d: { deposit_confirmed_at: Date | null; deposit_due_at: Date }) =>
        d.deposit_confirmed_at && new Date(d.deposit_confirmed_at) <= new Date(d.deposit_due_at)
    ).length;

    const pct = (onTime / deals.length) * 100;

    await db('entities')
      .where('id', entityId)
      .update({ emd_reliability_pct: pct });
  }

  /**
   * Check and auto-upgrade investor tier based on criteria
   * Spec Section 15.2: Tiered Investor Access
   */
  static async checkTierUpgrade(entityId: string): Promise<void> {
    const entity = await db('entities').where('id', entityId).first();
    if (!entity || entity.tier === 'FOUNDING' || entity.tier === 'PLATINUM') return;

    const score = Number(entity.reputation_score);
    const deals = entity.deals_closed;

    if (deals >= 3 && score >= 4.5 && entity.tier !== 'GOLD') {
      await db('entities').where('id', entityId).update({ tier: 'GOLD' });
    } else if (deals >= 1 && entity.tier === 'BRONZE') {
      await db('entities').where('id', entityId).update({ tier: 'SILVER' });
    }
  }
}
