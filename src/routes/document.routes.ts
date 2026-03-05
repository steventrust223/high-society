/**
 * Document Routes
 * Spec Sections 9, 32: Document management, versioning, Deal Room docs
 */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();

/**
 * POST /api/documents
 * Upload a document (POF, inspection report, etc.)
 */
router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { deal_id, listing_id, doc_type, file_url } = req.body;

    // Get current version for this doc type in this context
    const existingDocs = await db('documents')
      .where(function () {
        if (deal_id) this.where('deal_id', deal_id);
        if (listing_id) this.where('listing_id', listing_id);
      })
      .where('doc_type', doc_type)
      .orderBy('version', 'desc')
      .first();

    const version = existingDocs ? existingDocs.version + 1 : 1;

    const [doc] = await db('documents')
      .insert({
        id: uuidv4(),
        deal_id: deal_id || null,
        listing_id,
        uploaded_by_user_id: req.user!.id,
        doc_type,
        version,
        file_url,
        status: 'UPLOADED',
      })
      .returning('*');

    res.status(201).json(doc);
  } catch (error) {
    res.status(500).json({ error: 'Failed to upload document' });
  }
});

/**
 * GET /api/documents/deal/:dealId
 * Get all documents for a deal (Deal Room document hub)
 */
router.get('/deal/:dealId', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const deal = await db('deals').where('id', req.params.dealId).first();
    if (!deal) {
      res.status(404).json({ error: 'Deal not found' });
      return;
    }

    // Verify access (parties + deal room third parties)
    const isBuyer = await db('entity_members')
      .where('entity_id', deal.buyer_entity_id)
      .where('user_id', req.user!.id)
      .whereNotNull('accepted_at')
      .first();

    const isSeller = await db('entity_members')
      .where('entity_id', deal.seller_entity_id)
      .where('user_id', req.user!.id)
      .whereNotNull('accepted_at')
      .first();

    if (!isBuyer && !isSeller) {
      res.status(403).json({ error: 'Not authorized to view deal documents' });
      return;
    }

    const documents = await db('documents')
      .where('deal_id', req.params.dealId)
      .orderBy('doc_type')
      .orderBy('version', 'desc');

    res.json(documents);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch documents' });
  }
});

/**
 * GET /api/documents/listing/:listingId
 * Get listing-level documents (POF, etc.)
 */
router.get('/listing/:listingId', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const documents = await db('documents')
      .where('listing_id', req.params.listingId)
      .whereNull('deal_id')
      .orderBy('created_at', 'desc');

    res.json(documents);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch documents' });
  }
});

export default router;
