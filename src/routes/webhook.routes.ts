/**
 * Webhook Routes
 * Spec Sections 16, 17: External integration webhooks
 *
 * SignWell: Contract signing events
 * Escrow Provider: EMD confirmation
 * Stripe: Payment events
 */

import { Router, Request, Response } from 'express';
import db from '../config/database';
import { DealStatus } from '../types/enums';
import { StateMachine } from '../models/state-machines';
import { eventBus, Events } from '../events/event-bus';

const router = Router();

/**
 * POST /api/webhooks/signwell
 * SignWell contract signing webhook (Spec Section 9)
 */
router.post('/signwell', async (req: Request, res: Response) => {
  try {
    const { event, document_id, status } = req.body;

    // Verify webhook signature in production
    // const isValid = verifySignWellSignature(req);

    if (event === 'document.completed' && status === 'signed') {
      const doc = await db('documents').where('signwell_id', document_id).first();
      if (doc && doc.deal_id) {
        await db('documents').where('id', doc.id).update({ status: 'SIGNED' });

        const deal = await db('deals').where('id', doc.deal_id).first();
        if (deal && deal.status === DealStatus.CONTRACT_SENT) {
          StateMachine.validateDealTransition(DealStatus.CONTRACT_SENT, DealStatus.CONTRACT_SIGNED);

          await db('deals').where('id', doc.deal_id).update({
            status: DealStatus.CONTRACT_SIGNED,
            contract_signed_at: new Date(),
          });

          await eventBus.emit({
            event: Events.DEAL_CONTRACT_SIGNED,
            timestamp: new Date(),
            deal_id: doc.deal_id,
            listing_id: deal.listing_id,
            offer_id: deal.offer_id,
            data: { signwell_document_id: document_id },
          });
        }
      }
    }

    res.json({ received: true });
  } catch (error) {
    console.error('SignWell webhook error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

/**
 * POST /api/webhooks/escrow
 * Escrow provider EMD confirmation webhook (Spec Section 17)
 */
router.post('/escrow', async (req: Request, res: Response) => {
  try {
    const { deal_id, status: escrowStatus, confirmation_number } = req.body;

    if (escrowStatus === 'deposit_confirmed') {
      const deal = await db('deals').where('id', deal_id).first();
      if (deal && deal.status === DealStatus.DEPOSIT_PENDING) {
        StateMachine.validateDealTransition(DealStatus.DEPOSIT_PENDING, DealStatus.DEPOSIT_CONFIRMED);

        await db('deals').where('id', deal_id).update({
          status: DealStatus.DEPOSIT_CONFIRMED,
          deposit_confirmed_at: new Date(),
        });

        await eventBus.emit({
          event: Events.DEAL_DEPOSIT_CONFIRMED,
          timestamp: new Date(),
          deal_id,
          listing_id: deal.listing_id,
          offer_id: deal.offer_id,
          data: { confirmation_number },
        });
      }
    }

    res.json({ received: true });
  } catch (error) {
    console.error('Escrow webhook error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

/**
 * POST /api/webhooks/stripe
 * Stripe payment webhook (Spec Section 28)
 */
router.post('/stripe', async (req: Request, res: Response) => {
  try {
    const { type, data } = req.body;

    if (type === 'payment_intent.succeeded') {
      const paymentId = data.object.id;
      const metadata = data.object.metadata;

      if (metadata?.fee_transaction_id) {
        await db('fee_transactions')
          .where('id', metadata.fee_transaction_id)
          .update({
            status: 'COLLECTED',
            stripe_payment_id: paymentId,
            collected_at: new Date(),
          });
      }
    }

    res.json({ received: true });
  } catch (error) {
    console.error('Stripe webhook error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

export default router;
