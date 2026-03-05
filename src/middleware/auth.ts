/**
 * Authentication Middleware
 * JWT-based auth for all protected routes
 */

import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import db from '../config/database';

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    status: string;
    identity_verified: boolean;
  };
  ip_address?: string;
}

export function authenticate(req: AuthRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const token = authHeader.substring(7);
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'dev-secret') as {
      userId: string;
      email: string;
    };

    db('users')
      .where('id', decoded.userId)
      .where('status', 'ACTIVE')
      .first()
      .then((user) => {
        if (!user) {
          res.status(401).json({ error: 'User not found or inactive' });
          return;
        }
        req.user = {
          id: user.id,
          email: user.email,
          status: user.status,
          identity_verified: user.identity_verified,
        };
        req.ip_address = req.ip || req.socket.remoteAddress || '0.0.0.0';
        next();
      })
      .catch(() => {
        res.status(500).json({ error: 'Authentication error' });
      });
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/**
 * Require identity verification for sensitive operations
 * Spec Section 2: Pre-submission verification
 */
export function requireVerified(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user?.identity_verified) {
    res.status(403).json({ error: 'Identity verification required' });
    return;
  }
  next();
}
