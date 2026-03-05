/**
 * Event Bus - Core Event System
 * Spec Section 36: Event System Architecture
 *
 * Every state change emits an event. Events trigger:
 * - Notifications (SMS-iT, email, dashboard)
 * - Audit logging
 * - Analytics tracking
 * - Integration webhooks
 */

type EventHandler = (payload: EventPayload) => Promise<void>;

export interface EventPayload {
  event: string;
  timestamp: Date;
  user_id?: string;
  deal_id?: string;
  listing_id?: string;
  offer_id?: string;
  ip_address?: string;
  data: Record<string, unknown>;
}

class EventBus {
  private handlers: Map<string, EventHandler[]> = new Map();

  on(event: string, handler: EventHandler): void {
    const existing = this.handlers.get(event) || [];
    existing.push(handler);
    this.handlers.set(event, existing);
  }

  off(event: string, handler: EventHandler): void {
    const existing = this.handlers.get(event) || [];
    this.handlers.set(event, existing.filter((h) => h !== handler));
  }

  async emit(payload: EventPayload): Promise<void> {
    const handlers = this.handlers.get(payload.event) || [];
    const wildcardHandlers = this.handlers.get('*') || [];

    const allHandlers = [...handlers, ...wildcardHandlers];

    await Promise.allSettled(
      allHandlers.map((handler) => handler(payload))
    );
  }
}

// Singleton event bus
export const eventBus = new EventBus();

// Spec Section 36.1: Core Event Constants
export const Events = {
  // Offer events
  OFFER_SUBMITTED: 'offer.submitted',
  OFFER_COUNTERED: 'offer.countered',
  OFFER_ACCEPTED: 'offer.accepted',
  OFFER_REJECTED: 'offer.rejected',
  OFFER_EXPIRED: 'offer.expired',
  OFFER_WITHDRAWN: 'offer.withdrawn',

  // Deal events
  DEAL_DEPOSIT_CONFIRMED: 'deal.deposit_confirmed',
  DEAL_DEPOSIT_MISSED: 'deal.deposit_missed',
  DEAL_CONTRACT_SENT: 'deal.contract_sent',
  DEAL_CONTRACT_SIGNED: 'deal.contract_signed',
  DEAL_CLOSED: 'deal.closed',
  DEAL_FAILED: 'deal.failed',

  // Dispute events
  DISPUTE_OPENED: 'dispute.opened',
  DISPUTE_RESOLVED: 'dispute.resolved',

  // Listing events
  LISTING_CREATED: 'listing.created',
  LISTING_CLAIMED: 'listing.claimed',

  // Quantum Score events
  QUANTUM_SCORED: 'quantum.scored',
  QUANTUM_FAILED: 'quantum.failed',
} as const;
