/**
 * Negotiation & Messaging Routes
 * Spec Sections 6, 21.3, 27: Private threads, message protection, archival
 */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';
import { scanMessageContent } from '../middleware/message-protection';

const router = Router();

/**
 * GET /api/negotiations/offer/:offerId
 * Get negotiation thread for an offer
 */
router.get('/offer/:offerId', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const offer = await db('offers').where('id', req.params.offerId).first();
    if (!offer) {
      res.status(404).json({ error: 'Offer not found' });
      return;
    }

    // Verify user is part of this negotiation
    const isInvestor = await db('entity_members')
      .where('entity_id', offer.investor_entity_id)
      .where('user_id', req.user!.id)
      .whereNotNull('accepted_at')
      .first();

    const listing = await db('listings').where('id', offer.listing_id).first();
    const isSeller = listing ? await db('entity_members')
      .where('entity_id', listing.seller_entity_id)
      .where('user_id', req.user!.id)
      .whereNotNull('accepted_at')
      .first() : null;

    if (!isInvestor && !isSeller) {
      res.status(403).json({ error: 'Not authorized to view this negotiation' });
      return;
    }

    const thread = await db('negotiation_threads')
      .where('offer_id', req.params.offerId)
      .first();

    if (!thread) {
      res.status(404).json({ error: 'Negotiation thread not found' });
      return;
    }

    const messages = await db('messages')
      .where('thread_id', thread.id)
      .orderBy('created_at', 'asc');

    // Get all offer term versions for context
    const termVersions = await db('offer_terms')
      .where('offer_id', req.params.offerId)
      .orderBy('version', 'asc');

    res.json({ thread, messages, term_versions: termVersions });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch negotiation' });
  }
});

/**
 * POST /api/negotiations/:threadId/messages
 * Send a message in a negotiation thread
 * Spec Section 27: Message protection scans for contact info
 */
router.post(
  '/:threadId/messages',
  authenticate,
  scanMessageContent,
  async (req: AuthRequest, res: Response) => {
    try {
      const thread = await db('negotiation_threads')
        .where('id', req.params.threadId)
        .first();

      if (!thread) {
        res.status(404).json({ error: 'Thread not found' });
        return;
      }

      if (thread.status !== 'ACTIVE') {
        res.status(400).json({ error: `Thread is ${thread.status}. Messages cannot be sent.` });
        return;
      }

      const [message] = await db('messages')
        .insert({
          id: uuidv4(),
          thread_id: req.params.threadId,
          sender_user_id: req.user!.id,
          content: req.body.content,
          flagged: false,
        })
        .returning('*');

      res.status(201).json(message);
    } catch (error) {
      res.status(500).json({ error: 'Failed to send message' });
    }
  }
);

export default router;
