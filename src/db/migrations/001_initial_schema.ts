/**
 * Equity Exchange Expo - Initial Database Schema
 * Spec Section 35: Database Schema (tables 35.1 - 35.17)
 *
 * All tables use UUID primary keys. Timestamps in UTC.
 * Monetary values stored as BIGINT cents to avoid float issues.
 */
import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // Enable UUID extension
  await knex.raw('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');

  // 35.1 users
  await knex.schema.createTable('users', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.string('email', 255).notNullable().unique();
    t.string('phone', 20).notNullable().unique();
    t.string('password_hash', 255).notNullable();
    t.string('first_name', 100).notNullable();
    t.string('last_name', 100).notNullable();
    t.enum('status', ['PENDING', 'ACTIVE', 'SUSPENDED', 'DELETED'])
      .notNullable().defaultTo('PENDING');
    t.boolean('identity_verified').notNullable().defaultTo(false);
    t.timestamps(true, true); // created_at, updated_at
    t.index('email');
  });

  // 35.2 entities
  await knex.schema.createTable('entities', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.string('name', 255).notNullable();
    t.enum('type', ['INDIVIDUAL', 'LLC', 'CORP', 'TRUST']).notNullable();
    t.enum('entity_role', ['INVESTOR', 'SELLER', 'BOTH']).notNullable();
    t.enum('tier', ['FOUNDING', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM'])
      .notNullable().defaultTo('BRONZE');
    t.decimal('reputation_score', 3, 2).notNullable().defaultTo(3.00);
    t.integer('deals_closed').notNullable().defaultTo(0);
    t.decimal('emd_reliability_pct', 5, 2).notNullable().defaultTo(100.00);
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  // 35.3 entity_members
  await knex.schema.createTable('entity_members', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('entity_id').notNullable().references('id').inTable('entities').onDelete('CASCADE');
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.enum('role', ['OWNER', 'ANALYST', 'ACQ_MANAGER', 'PROP_MANAGER', 'BROKER_REP'])
      .notNullable();
    t.timestamp('invited_at').defaultTo(knex.fn.now());
    t.timestamp('accepted_at').nullable();
    t.unique(['entity_id', 'user_id']);
  });

  // 35.4 listings
  await knex.schema.createTable('listings', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('seller_entity_id').notNullable().references('id').inTable('entities');
    t.string('title', 255).notNullable();
    t.text('description');
    t.enum('property_type', ['MULTIFAMILY', 'COMMERCIAL', 'INDUSTRIAL', 'LAND', 'SFR', 'OTHER'])
      .notNullable();
    t.text('address').notNullable();
    t.string('city', 100).notNullable();
    t.string('state', 2).notNullable();
    t.string('zip', 10).notNullable();
    t.bigInteger('asking_price').notNullable(); // cents
    t.enum('status', ['DRAFT', 'ACTIVE', 'UNDER_CONTRACT', 'DISPUTE_HOLD', 'WITHDRAWN', 'CLOSED'])
      .notNullable().defaultTo('DRAFT');
    t.enum('source', ['SELLER_UPLOADED', 'OPERATOR_SOURCED'])
      .notNullable().defaultTo('SELLER_UPLOADED');
    t.timestamp('claimed_at').nullable();
    t.boolean('allow_operator_offers').notNullable().defaultTo(true);
    t.timestamps(true, true);
    t.index('city');
    t.index('state');
    t.index('status');
  });

  // 35.5 listing_constraints
  await knex.schema.createTable('listing_constraints', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('listing_id').notNullable().references('id').inTable('listings').onDelete('CASCADE');
    t.bigInteger('min_offer_price').notNullable().defaultTo(0);
    t.bigInteger('min_deposit').notNullable().defaultTo(0);
    t.integer('max_verification_period_days').notNullable().defaultTo(10);
    t.integer('max_close_window_days').notNullable().defaultTo(45);
    t.boolean('assignment_allowed').notNullable().defaultTo(false);
    t.boolean('pof_required').notNullable().defaultTo(true);
    t.jsonb('allowed_templates').notNullable().defaultTo('["STANDARD"]');
    t.unique(['listing_id']);
  });

  // 35.6 offers
  await knex.schema.createTable('offers', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('listing_id').notNullable().references('id').inTable('listings');
    t.uuid('investor_entity_id').notNullable().references('id').inTable('entities');
    t.uuid('submitted_by_user_id').notNullable().references('id').inTable('users');
    t.enum('template_type', ['STANDARD', 'LOI', 'CREATIVE', 'JV_EQUITY'])
      .notNullable().defaultTo('STANDARD');
    t.enum('status', [
      'DRAFT', 'SUBMITTED', 'SELLER_REVIEWING', 'COUNTERED', 'INVESTOR_REVIEWING',
      'ACCEPTED', 'REJECTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED', 'INACTIVE',
    ]).notNullable().defaultTo('DRAFT');
    t.integer('version').notNullable().defaultTo(1);
    t.boolean('is_operator_offer').notNullable().defaultTo(false);
    t.decimal('rank_score', 10, 4).nullable();
    t.timestamp('expires_at').nullable();
    t.timestamps(true, true);
    t.index('listing_id');
    t.index('investor_entity_id');
    t.index('status');
  });

  // 35.7 offer_terms
  await knex.schema.createTable('offer_terms', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('offer_id').notNullable().references('id').inTable('offers').onDelete('CASCADE');
    t.integer('version').notNullable();
    t.bigInteger('offer_price').notNullable();
    t.bigInteger('deposit_amount').notNullable();
    t.integer('verification_period_days').notNullable();
    t.integer('close_timeline_days').notNullable();
    t.enum('financing_type', ['CASH', 'CONVENTIONAL', 'HARD_MONEY', 'SELLER_FINANCE', 'SUBJECT_TO', 'OTHER'])
      .notNullable();
    t.jsonb('additional_terms').defaultTo('{}');
    t.enum('created_by', ['INVESTOR', 'SELLER']).notNullable();
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.unique(['offer_id', 'version']);
  });

  // 35.8 negotiation_threads
  await knex.schema.createTable('negotiation_threads', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('offer_id').notNullable().references('id').inTable('offers');
    t.enum('status', ['ACTIVE', 'ARCHIVED', 'DISPUTE_HOLD'])
      .notNullable().defaultTo('ACTIVE');
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  // 35.9 messages
  await knex.schema.createTable('messages', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('thread_id').notNullable().references('id').inTable('negotiation_threads').onDelete('CASCADE');
    t.uuid('sender_user_id').notNullable().references('id').inTable('users');
    t.text('content').notNullable();
    t.boolean('flagged').notNullable().defaultTo(false);
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index('thread_id');
  });

  // 35.10 deals
  await knex.schema.createTable('deals', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('offer_id').notNullable().references('id').inTable('offers');
    t.uuid('listing_id').notNullable().references('id').inTable('listings');
    t.uuid('buyer_entity_id').notNullable().references('id').inTable('entities');
    t.uuid('seller_entity_id').notNullable().references('id').inTable('entities');
    t.enum('status', [
      'ACCEPTED', 'DEPOSIT_PENDING', 'DEPOSIT_CONFIRMED', 'CONTRACT_SENT',
      'CONTRACT_SIGNED', 'CLOSING', 'CLOSED', 'FAILED', 'DISPUTE',
    ]).notNullable().defaultTo('ACCEPTED');
    t.timestamp('deposit_due_at').nullable();
    t.timestamp('deposit_confirmed_at').nullable();
    t.timestamp('contract_sent_at').nullable();
    t.timestamp('contract_signed_at').nullable();
    t.timestamp('closed_at').nullable();
    t.timestamp('failed_at').nullable();
    t.enum('failure_reason', [
      'DEPOSIT_MISSED', 'BUYER_WITHDREW', 'SELLER_WITHDREW',
      'FINANCING', 'INSPECTION', 'CONTRACT_UNSIGNED',
    ]).nullable();
    t.bigInteger('platform_fee_cents').notNullable().defaultTo(0);
    t.enum('fee_status', ['PENDING', 'INVOICED', 'COLLECTED', 'WAIVED', 'DISPUTED'])
      .notNullable().defaultTo('PENDING');
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index('listing_id');
    t.index('status');
  });

  // 35.11 disputes
  await knex.schema.createTable('disputes', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('deal_id').notNullable().references('id').inTable('deals');
    t.uuid('listing_id').notNullable().references('id').inTable('listings');
    t.uuid('raised_by_user_id').notNullable().references('id').inTable('users');
    t.uuid('counterparty_user_id').notNullable().references('id').inTable('users');
    t.enum('type', [
      'EMD_VERIFICATION', 'SELLER_WITHDRAWAL', 'BUYER_WITHDRAWAL',
      'INSPECTION', 'MISREPRESENTATION', 'FEE',
    ]).notNullable();
    t.enum('status', [
      'OPENED', 'COUNTERPARTY_RESPONSE', 'UNDER_REVIEW',
      'RESOLVED', 'APPEAL_PENDING', 'FINAL_REVIEW', 'CLOSED',
    ]).notNullable().defaultTo('OPENED');
    t.enum('resolution', [
      'DEAL_CONTINUES', 'VOIDED_BUYER_FAULT', 'VOIDED_SELLER_FAULT',
      'MUTUAL_RELEASE', 'FEE_ADJUSTED',
    ]).nullable();
    t.text('operator_notes').nullable();
    t.timestamp('counterparty_response_due').nullable();
    t.timestamp('review_due').nullable();
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.timestamp('resolved_at').nullable();
    t.index('deal_id');
    t.index('status');
  });

  // 35.12 documents
  await knex.schema.createTable('documents', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('deal_id').nullable().references('id').inTable('deals');
    t.uuid('listing_id').references('id').inTable('listings');
    t.uuid('uploaded_by_user_id').notNullable().references('id').inTable('users');
    t.enum('doc_type', [
      'POF', 'CONTRACT', 'LOI', 'ASSIGNMENT', 'JV_AGREEMENT',
      'INSPECTION', 'AMENDMENT', 'FEE_INSTRUCTION', 'OTHER',
    ]).notNullable();
    t.integer('version').notNullable().defaultTo(1);
    t.string('file_url', 500).notNullable();
    t.string('signwell_id', 255).nullable();
    t.enum('status', ['UPLOADED', 'SENT', 'SIGNED', 'EXPIRED'])
      .notNullable().defaultTo('UPLOADED');
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  // 35.13 audit_log (immutable)
  await knex.schema.createTable('audit_log', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.string('event_type', 100).notNullable();
    t.uuid('user_id').notNullable().references('id').inTable('users');
    t.uuid('deal_id').nullable();
    t.uuid('listing_id').nullable();
    t.uuid('offer_id').nullable();
    t.jsonb('details').defaultTo('{}');
    t.string('ip_address', 45).notNullable();
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index('event_type');
    t.index('user_id');
    t.index('created_at');
  });

  // 35.14 saved_searches
  await knex.schema.createTable('saved_searches', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.jsonb('filters').notNullable().defaultTo('{}');
    t.enum('alert_frequency', ['IMMEDIATE', 'DAILY', 'WEEKLY'])
      .notNullable().defaultTo('DAILY');
    t.boolean('is_active').notNullable().defaultTo(true);
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  // 35.15 fee_transactions
  await knex.schema.createTable('fee_transactions', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('deal_id').notNullable().references('id').inTable('deals');
    t.enum('fee_type', ['SUCCESS', 'MANAGED_LISTING', 'LISTING_UPGRADE', 'SUBSCRIPTION', 'ASSIGNMENT'])
      .notNullable();
    t.bigInteger('amount_cents').notNullable();
    t.enum('collection_method', ['SETTLEMENT', 'STRIPE', 'INVOICE']).notNullable();
    t.enum('status', ['PENDING', 'INVOICED', 'COLLECTED', 'REFUNDED', 'WAIVED'])
      .notNullable().defaultTo('PENDING');
    t.string('stripe_payment_id', 255).nullable();
    t.timestamp('collected_at').nullable();
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  // 35.16 propstream_cache
  await knex.schema.createTable('propstream_cache', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('listing_id').notNullable().references('id').inTable('listings');
    t.jsonb('raw_response').notNullable();
    t.integer('comp_count').notNullable().defaultTo(0);
    t.bigInteger('adjusted_median_value_cents').notNullable().defaultTo(0);
    t.decimal('search_radius_miles', 4, 2).notNullable().defaultTo(1.00);
    t.integer('search_months').notNullable().defaultTo(6);
    t.timestamp('fetched_at').defaultTo(knex.fn.now());
    t.timestamp('expires_at').notNullable();
    t.index('listing_id');
  });

  // 35.17 quantum_scores
  await knex.schema.createTable('quantum_scores', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('uuid_generate_v4()'));
    t.uuid('offer_id').notNullable().references('id').inTable('offers');
    t.uuid('listing_id').notNullable().references('id').inTable('listings');
    t.uuid('propstream_cache_id').notNullable().references('id').inTable('propstream_cache');
    t.integer('score').notNullable(); // 0-100
    t.enum('market_position', ['STRONG', 'FAIR', 'BELOW_MARKET', 'AGGRESSIVE']).notNullable();
    t.enum('confidence', ['HIGH', 'MEDIUM', 'LOW', 'INSUFFICIENT']).notNullable();
    t.bigInteger('offer_price_cents').notNullable();
    t.bigInteger('comp_median_cents').notNullable();
    t.decimal('price_to_value_pct', 6, 2).notNullable();
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index('offer_id');
  });
}

export async function down(knex: Knex): Promise<void> {
  const tables = [
    'quantum_scores', 'propstream_cache', 'fee_transactions', 'saved_searches',
    'audit_log', 'documents', 'disputes', 'deals', 'messages',
    'negotiation_threads', 'offer_terms', 'offers', 'listing_constraints',
    'listings', 'entity_members', 'entities', 'users',
  ];
  for (const table of tables) {
    await knex.schema.dropTableIfExists(table);
  }
}
