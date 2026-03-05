/**
 * Audit Trail Service
 * Spec Section 23: Immutable audit log. Logs cannot be edited or deleted.
 * Retention: permanent.
 */

import db from '../config/database';

interface AuditEntry {
  event_type: string;
  user_id: string;
  deal_id: string | null;
  listing_id: string | null;
  offer_id: string | null;
  details: Record<string, unknown>;
  ip_address: string;
}

export class AuditService {
  static async log(entry: AuditEntry): Promise<void> {
    try {
      await db('audit_log').insert({
        event_type: entry.event_type,
        user_id: entry.user_id,
        deal_id: entry.deal_id,
        listing_id: entry.listing_id,
        offer_id: entry.offer_id,
        details: JSON.stringify(entry.details),
        ip_address: entry.ip_address,
      });
    } catch (error) {
      // Audit logging should never crash the main operation
      console.error('Audit log write failed:', error);
    }
  }

  static async getByDeal(dealId: string) {
    return db('audit_log').where('deal_id', dealId).orderBy('created_at', 'asc');
  }

  static async getByListing(listingId: string) {
    return db('audit_log').where('listing_id', listingId).orderBy('created_at', 'asc');
  }

  static async getByUser(userId: string) {
    return db('audit_log').where('user_id', userId).orderBy('created_at', 'desc');
  }

  static async getByOffer(offerId: string) {
    return db('audit_log').where('offer_id', offerId).orderBy('created_at', 'asc');
  }
}
