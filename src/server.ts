/**
 * Equity Exchange Expo - Platform Server
 * Version 1.1 — March 2026
 *
 * Technology platform facilitating communication between parties.
 * The platform does not provide brokerage services, real estate advice,
 * or act as an agent for any party. (Spec Section 29.1)
 */

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';

import { apiLimiter } from './middleware/rate-limiter';
import { registerEventHandlers } from './events/handlers';
import { timerService } from './services/timer.service';

// Route imports
import authRoutes from './routes/auth.routes';
import entityRoutes from './routes/entity.routes';
import listingRoutes from './routes/listing.routes';
import offerRoutes from './routes/offer.routes';
import dealRoutes from './routes/deal.routes';
import negotiationRoutes from './routes/negotiation.routes';
import disputeRoutes from './routes/dispute.routes';
import documentRoutes from './routes/document.routes';
import feeRoutes from './routes/fee.routes';
import savedSearchRoutes from './routes/saved-search.routes';
import analyticsRoutes from './routes/analytics.routes';
import auditRoutes from './routes/audit.routes';
import webhookRoutes from './routes/webhook.routes';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Security middleware
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Global rate limiting
app.use('/api/', apiLimiter);

// Health check
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    platform: 'Equity Exchange Expo',
    version: '1.1',
    disclaimer: 'Equity Exchange Expo is a technology platform that facilitates communication between parties. The platform does not provide brokerage services, real estate advice, or act as an agent for any party.',
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/entities', entityRoutes);
app.use('/api/listings', listingRoutes);
app.use('/api/offers', offerRoutes);
app.use('/api/deals', dealRoutes);
app.use('/api/negotiations', negotiationRoutes);
app.use('/api/disputes', disputeRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/fees', feeRoutes);
app.use('/api/saved-searches', savedSearchRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/webhooks', webhookRoutes);

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Global error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Register event handlers (Spec Section 36)
registerEventHandlers();

app.listen(PORT, () => {
  console.log(`Equity Exchange Expo v1.1 running on port ${PORT}`);
  console.log('Technology platform — not a brokerage (Spec Section 29.1)');

  // Start timer service for expirations, EMD deadlines, and dispute windows
  timerService.start();
});

export default app;
