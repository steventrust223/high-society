// ============================================================
// Equity Exchange Expo - Platform Enums
// Spec Sections: 35 (Database Schema), 37 (State Machines)
// ============================================================

// --- User & Entity ---

export enum UserStatus {
  PENDING = 'PENDING',
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
  DELETED = 'DELETED',
}

export enum EntityType {
  INDIVIDUAL = 'INDIVIDUAL',
  LLC = 'LLC',
  CORP = 'CORP',
  TRUST = 'TRUST',
}

export enum EntityRole {
  INVESTOR = 'INVESTOR',
  SELLER = 'SELLER',
  BOTH = 'BOTH',
}

export enum InvestorTier {
  FOUNDING = 'FOUNDING',
  BRONZE = 'BRONZE',
  SILVER = 'SILVER',
  GOLD = 'GOLD',
  PLATINUM = 'PLATINUM',
}

export enum EntityMemberRole {
  OWNER = 'OWNER',
  ANALYST = 'ANALYST',
  ACQ_MANAGER = 'ACQ_MANAGER',
  PROP_MANAGER = 'PROP_MANAGER',
  BROKER_REP = 'BROKER_REP',
}

// --- Listings ---

export enum PropertyType {
  MULTIFAMILY = 'MULTIFAMILY',
  COMMERCIAL = 'COMMERCIAL',
  INDUSTRIAL = 'INDUSTRIAL',
  LAND = 'LAND',
  SFR = 'SFR',
  OTHER = 'OTHER',
}

export enum ListingStatus {
  DRAFT = 'DRAFT',
  ACTIVE = 'ACTIVE',
  UNDER_CONTRACT = 'UNDER_CONTRACT',
  DISPUTE_HOLD = 'DISPUTE_HOLD',
  WITHDRAWN = 'WITHDRAWN',
  CLOSED = 'CLOSED',
}

export enum ListingSource {
  SELLER_UPLOADED = 'SELLER_UPLOADED',
  OPERATOR_SOURCED = 'OPERATOR_SOURCED',
}

// --- Offers (Spec Section 37.1) ---

export enum OfferTemplateType {
  STANDARD = 'STANDARD',
  LOI = 'LOI',
  CREATIVE = 'CREATIVE',
  JV_EQUITY = 'JV_EQUITY',
}

export enum OfferStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
  SELLER_REVIEWING = 'SELLER_REVIEWING',
  COUNTERED = 'COUNTERED',
  INVESTOR_REVIEWING = 'INVESTOR_REVIEWING',
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
  DECLINED = 'DECLINED',
  WITHDRAWN = 'WITHDRAWN',
  EXPIRED = 'EXPIRED',
  INACTIVE = 'INACTIVE',
}

export enum FinancingType {
  CASH = 'CASH',
  CONVENTIONAL = 'CONVENTIONAL',
  HARD_MONEY = 'HARD_MONEY',
  SELLER_FINANCE = 'SELLER_FINANCE',
  SUBJECT_TO = 'SUBJECT_TO',
  OTHER = 'OTHER',
}

export enum OfferTermCreator {
  INVESTOR = 'INVESTOR',
  SELLER = 'SELLER',
}

// --- Deals (Spec Section 37.2) ---

export enum DealStatus {
  ACCEPTED = 'ACCEPTED',
  DEPOSIT_PENDING = 'DEPOSIT_PENDING',
  DEPOSIT_CONFIRMED = 'DEPOSIT_CONFIRMED',
  CONTRACT_SENT = 'CONTRACT_SENT',
  CONTRACT_SIGNED = 'CONTRACT_SIGNED',
  CLOSING = 'CLOSING',
  CLOSED = 'CLOSED',
  FAILED = 'FAILED',
  DISPUTE = 'DISPUTE',
}

export enum DealFailureReason {
  DEPOSIT_MISSED = 'DEPOSIT_MISSED',
  BUYER_WITHDREW = 'BUYER_WITHDREW',
  SELLER_WITHDREW = 'SELLER_WITHDREW',
  FINANCING = 'FINANCING',
  INSPECTION = 'INSPECTION',
  CONTRACT_UNSIGNED = 'CONTRACT_UNSIGNED',
}

export enum FeeStatus {
  PENDING = 'PENDING',
  INVOICED = 'INVOICED',
  COLLECTED = 'COLLECTED',
  WAIVED = 'WAIVED',
  DISPUTED = 'DISPUTED',
}

// --- Disputes (Spec Section 20) ---

export enum DisputeType {
  EMD_VERIFICATION = 'EMD_VERIFICATION',
  SELLER_WITHDRAWAL = 'SELLER_WITHDRAWAL',
  BUYER_WITHDRAWAL = 'BUYER_WITHDRAWAL',
  INSPECTION = 'INSPECTION',
  MISREPRESENTATION = 'MISREPRESENTATION',
  FEE = 'FEE',
}

export enum DisputeStatus {
  OPENED = 'OPENED',
  COUNTERPARTY_RESPONSE = 'COUNTERPARTY_RESPONSE',
  UNDER_REVIEW = 'UNDER_REVIEW',
  RESOLVED = 'RESOLVED',
  APPEAL_PENDING = 'APPEAL_PENDING',
  FINAL_REVIEW = 'FINAL_REVIEW',
  CLOSED = 'CLOSED',
}

export enum DisputeResolution {
  DEAL_CONTINUES = 'DEAL_CONTINUES',
  VOIDED_BUYER_FAULT = 'VOIDED_BUYER_FAULT',
  VOIDED_SELLER_FAULT = 'VOIDED_SELLER_FAULT',
  MUTUAL_RELEASE = 'MUTUAL_RELEASE',
  FEE_ADJUSTED = 'FEE_ADJUSTED',
}

// --- Documents ---

export enum DocumentType {
  POF = 'POF',
  CONTRACT = 'CONTRACT',
  LOI = 'LOI',
  ASSIGNMENT = 'ASSIGNMENT',
  JV_AGREEMENT = 'JV_AGREEMENT',
  INSPECTION = 'INSPECTION',
  AMENDMENT = 'AMENDMENT',
  FEE_INSTRUCTION = 'FEE_INSTRUCTION',
  OTHER = 'OTHER',
}

export enum DocumentStatus {
  UPLOADED = 'UPLOADED',
  SENT = 'SENT',
  SIGNED = 'SIGNED',
  EXPIRED = 'EXPIRED',
}

// --- Negotiation ---

export enum NegotiationThreadStatus {
  ACTIVE = 'ACTIVE',
  ARCHIVED = 'ARCHIVED',
  DISPUTE_HOLD = 'DISPUTE_HOLD',
}

// --- Saved Searches ---

export enum AlertFrequency {
  IMMEDIATE = 'IMMEDIATE',
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
}

// --- Fee Transactions (Spec Section 28) ---

export enum FeeType {
  SUCCESS = 'SUCCESS',
  MANAGED_LISTING = 'MANAGED_LISTING',
  LISTING_UPGRADE = 'LISTING_UPGRADE',
  SUBSCRIPTION = 'SUBSCRIPTION',
  ASSIGNMENT = 'ASSIGNMENT',
}

export enum FeeCollectionMethod {
  SETTLEMENT = 'SETTLEMENT',
  STRIPE = 'STRIPE',
  INVOICE = 'INVOICE',
}

export enum FeeTransactionStatus {
  PENDING = 'PENDING',
  INVOICED = 'INVOICED',
  COLLECTED = 'COLLECTED',
  REFUNDED = 'REFUNDED',
  WAIVED = 'WAIVED',
}

// --- Quantum Score (Spec Section 15.1) ---

export enum MarketPosition {
  STRONG = 'STRONG',
  FAIR = 'FAIR',
  BELOW_MARKET = 'BELOW_MARKET',
  AGGRESSIVE = 'AGGRESSIVE',
}

export enum ConfidenceLevel {
  HIGH = 'HIGH',
  MEDIUM = 'MEDIUM',
  LOW = 'LOW',
  INSUFFICIENT = 'INSUFFICIENT',
}

// --- Operator Modes (Spec Section 14.1) ---

export enum OperatorMode {
  OBSERVER = 'OBSERVER',
  BROKER = 'BROKER',
  PARTICIPANT = 'PARTICIPANT',
}
