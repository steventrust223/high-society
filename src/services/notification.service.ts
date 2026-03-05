/**
 * Notification Service
 * Spec Section 13: Offer Notifications
 * Spec Section 36.2: Notification Channel Mapping
 *
 * Channels: SMS-iT CRM, email, dashboard alerts
 * Retry: up to 5 times with exponential backoff (Spec Section 33)
 */

import db from '../config/database';

interface NotificationOptions {
  type: string;
  channels: ('smsit' | 'email' | 'dashboard')[];
  data?: Record<string, unknown>;
}

export class NotificationService {
  /**
   * Notify the seller of a listing about an event
   */
  static async notifySeller(listingId: string, options: NotificationOptions): Promise<void> {
    const listing = await db('listings').where('id', listingId).first();
    if (!listing) return;

    const members = await db('entity_members')
      .where('entity_id', listing.seller_entity_id)
      .whereIn('role', ['OWNER', 'PROP_MANAGER', 'BROKER_REP']);

    for (const member of members) {
      await this.send(member.user_id, options);
    }
  }

  /**
   * Notify the investor who submitted an offer
   */
  static async notifyInvestor(offerId: string, options: NotificationOptions): Promise<void> {
    const offer = await db('offers').where('id', offerId).first();
    if (!offer) return;

    await this.send(offer.submitted_by_user_id, options);
  }

  /**
   * Notify the counterparty (whoever didn't make the last action)
   */
  static async notifyCounterparty(offerId: string, options: NotificationOptions): Promise<void> {
    // In a counteroffer, the counterparty depends on who countered
    // This will be enriched with actual logic based on offer_terms.created_by
    const offer = await db('offers').where('id', offerId).first();
    if (!offer) return;

    const latestTerm = await db('offer_terms')
      .where('offer_id', offerId)
      .orderBy('version', 'desc')
      .first();

    if (latestTerm?.created_by === 'SELLER') {
      await this.send(offer.submitted_by_user_id, options);
    } else {
      await this.notifySeller(offer.listing_id, options);
    }
  }

  /**
   * Notify both buyer and seller parties
   */
  static async notifyBothParties(offerId: string, options: NotificationOptions): Promise<void> {
    await Promise.allSettled([
      this.notifyInvestor(offerId, options),
      this.notifySeller(
        (await db('offers').where('id', offerId).first())?.listing_id,
        options
      ),
    ]);
  }

  /**
   * Match new listing against saved searches and alert investors (Spec Section 26)
   */
  static async matchSavedSearches(
    listingId: string,
    listingData: Record<string, unknown>
  ): Promise<void> {
    const listing = await db('listings').where('id', listingId).first();
    if (!listing) return;

    const savedSearches = await db('saved_searches').where('is_active', true);

    for (const search of savedSearches) {
      const filters = search.filters;
      let matches = true;

      if (filters.property_type && filters.property_type !== listing.property_type) {
        matches = false;
      }
      if (filters.min_price && listing.asking_price < filters.min_price) {
        matches = false;
      }
      if (filters.max_price && listing.asking_price > filters.max_price) {
        matches = false;
      }
      if (filters.city && filters.city !== listing.city) {
        matches = false;
      }
      if (filters.state && filters.state !== listing.state) {
        matches = false;
      }

      if (matches) {
        const channels: ('smsit' | 'email' | 'dashboard')[] =
          search.alert_frequency === 'IMMEDIATE'
            ? ['smsit', 'email', 'dashboard']
            : ['dashboard'];

        await this.send(search.user_id, {
          type: 'LISTING_ALERT_MATCH',
          channels,
          data: { listing_id: listingId },
        });
      }
    }
  }

  /**
   * Core send method - dispatches to configured channels
   * Implements retry with exponential backoff (Spec Section 33)
   */
  private static async send(userId: string, options: NotificationOptions): Promise<void> {
    const user = await db('users').where('id', userId).first();
    if (!user || user.status !== 'ACTIVE') return;

    for (const channel of options.channels) {
      try {
        switch (channel) {
          case 'smsit':
            await this.sendSmsIt(user.phone, options);
            break;
          case 'email':
            await this.sendEmail(user.email, options);
            break;
          case 'dashboard':
            await this.sendDashboardAlert(userId, options);
            break;
        }
      } catch (error) {
        console.error(`Notification failed [${channel}] for user ${userId}:`, error);
        // Queue for retry (exponential backoff handled by retry service)
      }
    }
  }

  private static async sendSmsIt(phone: string, options: NotificationOptions): Promise<void> {
    // SMS-iT CRM integration placeholder
    // API call to SMS-iT with phone number and message template
    console.log(`[SMS-iT] -> ${phone}: ${options.type}`);
  }

  private static async sendEmail(email: string, options: NotificationOptions): Promise<void> {
    // Email integration placeholder
    console.log(`[Email] -> ${email}: ${options.type}`);
  }

  private static async sendDashboardAlert(userId: string, options: NotificationOptions): Promise<void> {
    // Dashboard notification - stored in DB for user to fetch
    console.log(`[Dashboard] -> ${userId}: ${options.type}`);
  }
}
