/**
 * Tiered Investor Access Middleware
 * Spec Section 15.2: Controls offer limits and template access by tier
 *
 * Bronze: 3 active offers, Standard only
 * Silver: 10 active, LOI + Creative
 * Gold/Founding: 25 active, all templates, 24hr early access
 * Platinum: Unlimited
 */

import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';
import { InvestorTier, OfferTemplateType } from '../types/enums';
import db from '../config/database';

const TIER_LIMITS: Record<string, {
  maxActiveOffers: number;
  allowedTemplates: OfferTemplateType[];
}> = {
  [InvestorTier.BRONZE]: {
    maxActiveOffers: 3,
    allowedTemplates: [OfferTemplateType.STANDARD],
  },
  [InvestorTier.SILVER]: {
    maxActiveOffers: 10,
    allowedTemplates: [OfferTemplateType.STANDARD, OfferTemplateType.LOI, OfferTemplateType.CREATIVE],
  },
  [InvestorTier.GOLD]: {
    maxActiveOffers: 25,
    allowedTemplates: [OfferTemplateType.STANDARD, OfferTemplateType.LOI, OfferTemplateType.CREATIVE, OfferTemplateType.JV_EQUITY],
  },
  [InvestorTier.FOUNDING]: {
    maxActiveOffers: 25,
    allowedTemplates: [OfferTemplateType.STANDARD, OfferTemplateType.LOI, OfferTemplateType.CREATIVE, OfferTemplateType.JV_EQUITY],
  },
  [InvestorTier.PLATINUM]: {
    maxActiveOffers: Infinity,
    allowedTemplates: [OfferTemplateType.STANDARD, OfferTemplateType.LOI, OfferTemplateType.CREATIVE, OfferTemplateType.JV_EQUITY],
  },
};

export async function enforceTierLimits(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const entityId = req.body.investor_entity_id;
  if (!entityId) {
    next();
    return;
  }

  const entity = await db('entities').where('id', entityId).first();
  if (!entity) {
    res.status(404).json({ error: 'Entity not found' });
    return;
  }

  const tierConfig = TIER_LIMITS[entity.tier];
  if (!tierConfig) {
    res.status(400).json({ error: 'Unknown investor tier' });
    return;
  }

  // Check active offer count
  const activeOffers = await db('offers')
    .where('investor_entity_id', entityId)
    .whereIn('status', ['DRAFT', 'SUBMITTED', 'SELLER_REVIEWING', 'COUNTERED', 'INVESTOR_REVIEWING'])
    .count('id as count')
    .first();

  const currentCount = Number(activeOffers?.count || 0);

  if (currentCount >= tierConfig.maxActiveOffers) {
    res.status(403).json({
      error: `${entity.tier} tier limited to ${tierConfig.maxActiveOffers} active offers`,
      current_active: currentCount,
      tier: entity.tier,
    });
    return;
  }

  // Check template access
  const templateType = req.body.template_type as OfferTemplateType;
  if (templateType && !tierConfig.allowedTemplates.includes(templateType)) {
    res.status(403).json({
      error: `${entity.tier} tier does not have access to ${templateType} template`,
      allowed_templates: tierConfig.allowedTemplates,
      tier: entity.tier,
    });
    return;
  }

  next();
}
