/**
 * Event Handlers - Wires up event bus to downstream services
 * Spec Section 36: Downstream Actions per event
 */

import { eventBus, Events, EventPayload } from './event-bus';
import { AuditService } from '../services/audit.service';
import { NotificationService } from '../services/notification.service';
import { ReputationService } from '../services/reputation.service';

export function registerEventHandlers(): void {
  // Log ALL events to audit trail (Spec Section 23)
  eventBus.on('*', async (payload: EventPayload) => {
    await AuditService.log({
      event_type: payload.event,
      user_id: payload.user_id || 'SYSTEM',
      deal_id: payload.deal_id || null,
      listing_id: payload.listing_id || null,
      offer_id: payload.offer_id || null,
      details: payload.data,
      ip_address: payload.ip_address || '0.0.0.0',
    });
  });

  // offer.submitted -> Notify seller, update analytics
  eventBus.on(Events.OFFER_SUBMITTED, async (payload) => {
    await NotificationService.notifySeller(payload.listing_id!, {
      type: 'NEW_OFFER',
      channels: ['smsit', 'email', 'dashboard'],
    });
  });

  // offer.countered -> Notify counterparty, reset expiry
  eventBus.on(Events.OFFER_COUNTERED, async (payload) => {
    await NotificationService.notifyCounterparty(payload.offer_id!, {
      type: 'COUNTEROFFER',
      channels: ['smsit', 'email', 'dashboard'],
    });
  });

  // offer.accepted -> Create deal, reveal identity, trigger SignWell, start EMD timer
  eventBus.on(Events.OFFER_ACCEPTED, async (payload) => {
    await NotificationService.notifyBothParties(payload.offer_id!, {
      type: 'OFFER_ACCEPTED',
      channels: ['smsit', 'email', 'dashboard'],
    });
  });

  // offer.rejected -> Notify investor
  eventBus.on(Events.OFFER_REJECTED, async (payload) => {
    await NotificationService.notifyInvestor(payload.offer_id!, {
      type: 'OFFER_REJECTED',
      channels: ['email', 'dashboard'],
    });
  });

  // offer.expired -> Notify investor, trigger re-engagement
  eventBus.on(Events.OFFER_EXPIRED, async (payload) => {
    await NotificationService.notifyInvestor(payload.offer_id!, {
      type: 'OFFER_EXPIRED',
      channels: ['smsit', 'email', 'dashboard'],
    });
  });

  // offer.withdrawn -> Notify seller, apply reputation penalty if post-acceptance
  eventBus.on(Events.OFFER_WITHDRAWN, async (payload) => {
    if (payload.data.post_acceptance) {
      await ReputationService.applyPenalty(
        payload.data.entity_id as string,
        -0.5,
        'Post-acceptance withdrawal'
      );
    }
  });

  // deal.deposit_confirmed -> Advance milestone
  eventBus.on(Events.DEAL_DEPOSIT_CONFIRMED, async (payload) => {
    await NotificationService.notifyBothParties(payload.offer_id!, {
      type: 'DEPOSIT_CONFIRMED',
      channels: ['smsit', 'email', 'dashboard'],
    });
  });

  // deal.deposit_missed -> Cancel deal, penalize buyer, trigger fallback
  eventBus.on(Events.DEAL_DEPOSIT_MISSED, async (payload) => {
    await ReputationService.applyPenalty(
      payload.data.buyer_entity_id as string,
      -0.3,
      'EMD deposit missed'
    );
    await NotificationService.notifyBothParties(payload.offer_id!, {
      type: 'DEPOSIT_MISSED',
      channels: ['smsit', 'email', 'dashboard'],
    });
  });

  // deal.closed -> Collect fee, request reviews, update reputation
  eventBus.on(Events.DEAL_CLOSED, async (payload) => {
    await ReputationService.updateOnDealClose(
      payload.data.buyer_entity_id as string,
      payload.data.seller_entity_id as string
    );
    await NotificationService.notifyBothParties(payload.offer_id!, {
      type: 'DEAL_CLOSED',
      channels: ['smsit', 'email', 'dashboard'],
    });
  });

  // deal.failed -> Archive threads, trigger fallback
  eventBus.on(Events.DEAL_FAILED, async (payload) => {
    await NotificationService.notifyBothParties(payload.offer_id!, {
      type: 'DEAL_FAILED',
      channels: ['smsit', 'email', 'dashboard'],
    });
  });

  // dispute.opened -> Freeze deal timers, notify counterparty
  eventBus.on(Events.DISPUTE_OPENED, async (payload) => {
    await NotificationService.notifyBothParties(payload.offer_id!, {
      type: 'DISPUTE_OPENED',
      channels: ['smsit', 'email', 'dashboard'],
    });
  });

  // listing.created -> Match saved searches, send alerts (Spec Section 26)
  eventBus.on(Events.LISTING_CREATED, async (payload) => {
    await NotificationService.matchSavedSearches(payload.listing_id!, payload.data);
  });
}
