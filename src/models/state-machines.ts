/**
 * State Machine Definitions
 * Spec Section 37: Enforced in code. Invalid transitions blocked and logged.
 */

import { OfferStatus, DealStatus, ListingStatus } from '../types/enums';

type TransitionMap<T extends string> = Partial<Record<T, T[]>>;

// 37.1 Offer State Machine
const OFFER_TRANSITIONS: TransitionMap<OfferStatus> = {
  [OfferStatus.DRAFT]: [OfferStatus.SUBMITTED],
  [OfferStatus.SUBMITTED]: [OfferStatus.SELLER_REVIEWING],
  [OfferStatus.SELLER_REVIEWING]: [
    OfferStatus.COUNTERED,
    OfferStatus.ACCEPTED,
    OfferStatus.REJECTED,
  ],
  [OfferStatus.COUNTERED]: [OfferStatus.INVESTOR_REVIEWING],
  [OfferStatus.INVESTOR_REVIEWING]: [
    OfferStatus.COUNTERED,
    OfferStatus.ACCEPTED,
    OfferStatus.DECLINED,
    OfferStatus.WITHDRAWN,
  ],
  // Terminal states: ACCEPTED, REJECTED, DECLINED, WITHDRAWN, EXPIRED, INACTIVE
};

// Any non-terminal offer state can transition to EXPIRED or INACTIVE
const OFFER_EXPIRABLE_STATES: OfferStatus[] = [
  OfferStatus.SUBMITTED,
  OfferStatus.SELLER_REVIEWING,
  OfferStatus.COUNTERED,
  OfferStatus.INVESTOR_REVIEWING,
];

// 37.2 Deal State Machine
const DEAL_TRANSITIONS: TransitionMap<DealStatus> = {
  [DealStatus.ACCEPTED]: [DealStatus.DEPOSIT_PENDING],
  [DealStatus.DEPOSIT_PENDING]: [DealStatus.DEPOSIT_CONFIRMED, DealStatus.FAILED],
  [DealStatus.DEPOSIT_CONFIRMED]: [DealStatus.CONTRACT_SENT],
  [DealStatus.CONTRACT_SENT]: [DealStatus.CONTRACT_SIGNED, DealStatus.FAILED],
  [DealStatus.CONTRACT_SIGNED]: [DealStatus.CLOSING],
  [DealStatus.CLOSING]: [DealStatus.CLOSED, DealStatus.FAILED],
  // CLOSED and FAILED are terminal
};

// Any state except CLOSED and FAILED can go to DISPUTE
const DEAL_DISPUTABLE_STATES: DealStatus[] = [
  DealStatus.ACCEPTED,
  DealStatus.DEPOSIT_PENDING,
  DealStatus.DEPOSIT_CONFIRMED,
  DealStatus.CONTRACT_SENT,
  DealStatus.CONTRACT_SIGNED,
  DealStatus.CLOSING,
];

// 37.3 Listing State Machine
const LISTING_TRANSITIONS: TransitionMap<ListingStatus> = {
  [ListingStatus.DRAFT]: [ListingStatus.ACTIVE],
  [ListingStatus.ACTIVE]: [
    ListingStatus.UNDER_CONTRACT,
    ListingStatus.DISPUTE_HOLD,
    ListingStatus.WITHDRAWN,
  ],
  [ListingStatus.UNDER_CONTRACT]: [
    ListingStatus.ACTIVE,
    ListingStatus.CLOSED,
    ListingStatus.DISPUTE_HOLD,
  ],
  [ListingStatus.DISPUTE_HOLD]: [
    ListingStatus.ACTIVE,
    ListingStatus.UNDER_CONTRACT,
    ListingStatus.WITHDRAWN,
  ],
  [ListingStatus.WITHDRAWN]: [ListingStatus.ACTIVE], // After 90 days
  // CLOSED is terminal
};

export class StateMachine {
  /**
   * Validate and return new offer status. Throws on invalid transition.
   */
  static validateOfferTransition(current: OfferStatus, next: OfferStatus): boolean {
    // Handle expiration transitions
    if (next === OfferStatus.EXPIRED && OFFER_EXPIRABLE_STATES.includes(current)) {
      return true;
    }
    // Handle inactive (silent investor) transitions
    if (next === OfferStatus.INACTIVE && current === OfferStatus.INVESTOR_REVIEWING) {
      return true;
    }

    const allowed = OFFER_TRANSITIONS[current];
    if (!allowed || !allowed.includes(next)) {
      throw new Error(
        `Invalid offer state transition: ${current} -> ${next}`
      );
    }
    return true;
  }

  /**
   * Validate deal state transition. Throws on invalid transition.
   */
  static validateDealTransition(current: DealStatus, next: DealStatus): boolean {
    // Any non-terminal state can go to DISPUTE
    if (next === DealStatus.DISPUTE && DEAL_DISPUTABLE_STATES.includes(current)) {
      return true;
    }
    // DISPUTE can return to any prior state or FAILED
    if (current === DealStatus.DISPUTE) {
      return true; // Operator determines valid return state
    }

    const allowed = DEAL_TRANSITIONS[current];
    if (!allowed || !allowed.includes(next)) {
      throw new Error(
        `Invalid deal state transition: ${current} -> ${next}`
      );
    }
    return true;
  }

  /**
   * Validate listing state transition. Throws on invalid transition.
   */
  static validateListingTransition(current: ListingStatus, next: ListingStatus): boolean {
    const allowed = LISTING_TRANSITIONS[current];
    if (!allowed || !allowed.includes(next)) {
      throw new Error(
        `Invalid listing state transition: ${current} -> ${next}`
      );
    }
    return true;
  }
}
