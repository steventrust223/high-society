// ============================================================
// Equity Exchange Expo - Database Model Interfaces
// Spec Section 35: Database Schema
// ============================================================

import {
  UserStatus, EntityType, EntityRole, InvestorTier, EntityMemberRole,
  PropertyType, ListingStatus, ListingSource, OfferTemplateType, OfferStatus,
  FinancingType, OfferTermCreator, DealStatus, DealFailureReason, FeeStatus,
  DisputeType, DisputeStatus, DisputeResolution, DocumentType, DocumentStatus,
  NegotiationThreadStatus, AlertFrequency, FeeType, FeeCollectionMethod,
  FeeTransactionStatus, MarketPosition, ConfidenceLevel,
} from './enums';

// 35.1 users
export interface User {
  id: string;
  email: string;
  phone: string;
  password_hash: string;
  first_name: string;
  last_name: string;
  status: UserStatus;
  identity_verified: boolean;
  created_at: Date;
  updated_at: Date;
}

// 35.2 entities
export interface Entity {
  id: string;
  name: string;
  type: EntityType;
  entity_role: EntityRole;
  tier: InvestorTier;
  reputation_score: number; // DECIMAL(3,2), default 3.00
  deals_closed: number;
  emd_reliability_pct: number; // DECIMAL(5,2)
  created_at: Date;
}

// 35.3 entity_members
export interface EntityMember {
  id: string;
  entity_id: string;
  user_id: string;
  role: EntityMemberRole;
  invited_at: Date;
  accepted_at: Date | null;
}

// 35.4 listings
export interface Listing {
  id: string;
  seller_entity_id: string;
  title: string;
  description: string;
  property_type: PropertyType;
  address: string;
  city: string;
  state: string;
  zip: string;
  asking_price: number; // BIGINT cents
  status: ListingStatus;
  source: ListingSource;
  claimed_at: Date | null;
  allow_operator_offers: boolean;
  created_at: Date;
  updated_at: Date;
}

// 35.5 listing_constraints
export interface ListingConstraint {
  id: string;
  listing_id: string;
  min_offer_price: number; // BIGINT cents
  min_deposit: number; // BIGINT cents
  max_verification_period_days: number;
  max_close_window_days: number;
  assignment_allowed: boolean;
  pof_required: boolean;
  allowed_templates: OfferTemplateType[];
}

// 35.6 offers
export interface Offer {
  id: string;
  listing_id: string;
  investor_entity_id: string;
  submitted_by_user_id: string;
  template_type: OfferTemplateType;
  status: OfferStatus;
  version: number;
  is_operator_offer: boolean;
  rank_score: number; // DECIMAL(10,4)
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
}

// 35.7 offer_terms
export interface OfferTerm {
  id: string;
  offer_id: string;
  version: number;
  offer_price: number; // BIGINT cents
  deposit_amount: number; // BIGINT cents
  verification_period_days: number;
  close_timeline_days: number;
  financing_type: FinancingType;
  additional_terms: Record<string, unknown>;
  created_by: OfferTermCreator;
  created_at: Date;
}

// 35.8 negotiation_threads
export interface NegotiationThread {
  id: string;
  offer_id: string;
  status: NegotiationThreadStatus;
  created_at: Date;
}

// 35.9 messages
export interface Message {
  id: string;
  thread_id: string;
  sender_user_id: string;
  content: string;
  flagged: boolean;
  created_at: Date;
}

// 35.10 deals
export interface Deal {
  id: string;
  offer_id: string;
  listing_id: string;
  buyer_entity_id: string;
  seller_entity_id: string;
  status: DealStatus;
  deposit_due_at: Date;
  deposit_confirmed_at: Date | null;
  contract_sent_at: Date | null;
  contract_signed_at: Date | null;
  closed_at: Date | null;
  failed_at: Date | null;
  failure_reason: DealFailureReason | null;
  platform_fee_cents: number;
  fee_status: FeeStatus;
  created_at: Date;
}

// 35.11 disputes
export interface Dispute {
  id: string;
  deal_id: string;
  listing_id: string;
  raised_by_user_id: string;
  counterparty_user_id: string;
  type: DisputeType;
  status: DisputeStatus;
  resolution: DisputeResolution | null;
  operator_notes: string | null;
  counterparty_response_due: Date;
  review_due: Date;
  created_at: Date;
  resolved_at: Date | null;
}

// 35.12 documents
export interface Document {
  id: string;
  deal_id: string | null;
  listing_id: string;
  uploaded_by_user_id: string;
  doc_type: DocumentType;
  version: number;
  file_url: string;
  signwell_id: string | null;
  status: DocumentStatus;
  created_at: Date;
}

// 35.13 audit_log
export interface AuditLog {
  id: string;
  event_type: string;
  user_id: string;
  deal_id: string | null;
  listing_id: string | null;
  offer_id: string | null;
  details: Record<string, unknown>;
  ip_address: string;
  created_at: Date;
}

// 35.14 saved_searches
export interface SavedSearch {
  id: string;
  user_id: string;
  filters: Record<string, unknown>;
  alert_frequency: AlertFrequency;
  is_active: boolean;
  created_at: Date;
}

// 35.15 fee_transactions
export interface FeeTransaction {
  id: string;
  deal_id: string;
  fee_type: FeeType;
  amount_cents: number;
  collection_method: FeeCollectionMethod;
  status: FeeTransactionStatus;
  stripe_payment_id: string | null;
  collected_at: Date | null;
  created_at: Date;
}

// 35.16 propstream_cache
export interface PropstreamCache {
  id: string;
  listing_id: string;
  raw_response: Record<string, unknown>;
  comp_count: number;
  adjusted_median_value_cents: number;
  search_radius_miles: number;
  search_months: number;
  fetched_at: Date;
  expires_at: Date;
}

// 35.17 quantum_scores
export interface QuantumScore {
  id: string;
  offer_id: string;
  listing_id: string;
  propstream_cache_id: string;
  score: number; // 0-100
  market_position: MarketPosition;
  confidence: ConfidenceLevel;
  offer_price_cents: number;
  comp_median_cents: number;
  price_to_value_pct: number;
  created_at: Date;
}
