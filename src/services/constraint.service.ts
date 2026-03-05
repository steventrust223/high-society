/**
 * Seller Constraints Engine
 * Spec Section 4: Configurable rules enforced at offer submission.
 * Offers violating any constraint are blocked.
 */

import db from '../config/database';
import { OfferTemplateType } from '../types/enums';

interface ConstraintViolation {
  field: string;
  message: string;
  constraint_value: unknown;
  offer_value: unknown;
}

export class ConstraintService {
  /**
   * Validate an offer against listing constraints
   * Returns violations array (empty = valid)
   */
  static async validateOffer(
    listingId: string,
    offerData: {
      template_type: OfferTemplateType;
      offer_price: number;
      deposit_amount: number;
      verification_period_days: number;
      close_timeline_days: number;
    }
  ): Promise<ConstraintViolation[]> {
    const constraints = await db('listing_constraints')
      .where('listing_id', listingId)
      .first();

    if (!constraints) return [];

    const violations: ConstraintViolation[] = [];

    // Check template allowed
    const allowedTemplates: string[] =
      typeof constraints.allowed_templates === 'string'
        ? JSON.parse(constraints.allowed_templates)
        : constraints.allowed_templates;

    if (!allowedTemplates.includes(offerData.template_type)) {
      violations.push({
        field: 'template_type',
        message: `Template ${offerData.template_type} is not allowed for this listing`,
        constraint_value: allowedTemplates,
        offer_value: offerData.template_type,
      });
    }

    // Check minimum offer price
    if (constraints.min_offer_price && offerData.offer_price < Number(constraints.min_offer_price)) {
      violations.push({
        field: 'offer_price',
        message: `Offer price below minimum of ${constraints.min_offer_price} cents`,
        constraint_value: constraints.min_offer_price,
        offer_value: offerData.offer_price,
      });
    }

    // Check minimum deposit (EMD)
    if (constraints.min_deposit && offerData.deposit_amount < Number(constraints.min_deposit)) {
      violations.push({
        field: 'deposit_amount',
        message: `Deposit below minimum of ${constraints.min_deposit} cents`,
        constraint_value: constraints.min_deposit,
        offer_value: offerData.deposit_amount,
      });
    }

    // Check max verification period
    if (
      constraints.max_verification_period_days &&
      offerData.verification_period_days > constraints.max_verification_period_days
    ) {
      violations.push({
        field: 'verification_period_days',
        message: `Verification period exceeds maximum of ${constraints.max_verification_period_days} days`,
        constraint_value: constraints.max_verification_period_days,
        offer_value: offerData.verification_period_days,
      });
    }

    // Check max close window
    if (
      constraints.max_close_window_days &&
      offerData.close_timeline_days > constraints.max_close_window_days
    ) {
      violations.push({
        field: 'close_timeline_days',
        message: `Close timeline exceeds maximum of ${constraints.max_close_window_days} days`,
        constraint_value: constraints.max_close_window_days,
        offer_value: offerData.close_timeline_days,
      });
    }

    return violations;
  }

  /**
   * Check if proof of funds is required for a listing
   */
  static async isPofRequired(listingId: string): Promise<boolean> {
    const constraints = await db('listing_constraints')
      .where('listing_id', listingId)
      .first();

    return constraints?.pof_required ?? true;
  }

  /**
   * Check if assignment is allowed
   */
  static async isAssignmentAllowed(listingId: string): Promise<boolean> {
    const constraints = await db('listing_constraints')
      .where('listing_id', listingId)
      .first();

    return constraints?.assignment_allowed ?? false;
  }
}
