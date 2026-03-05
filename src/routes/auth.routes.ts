/**
 * Authentication Routes
 * Spec Section 18: Compliance Layer - terms acceptance at account creation
 */

import { Router, Request, Response } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import db from '../config/database';
import { AuditService } from '../services/audit.service';
import { authLimiter } from '../middleware/rate-limiter';

const router = Router();

/**
 * POST /api/auth/register
 * Create new user account. Terms acceptance required (Spec Section 18).
 */
router.post('/register', authLimiter, async (req: Request, res: Response) => {
  try {
    const { email, phone, password, first_name, last_name, terms_accepted } = req.body;

    if (!terms_accepted) {
      res.status(400).json({ error: 'Terms acceptance required at account creation' });
      return;
    }

    if (!email || !phone || !password || !first_name || !last_name) {
      res.status(400).json({ error: 'All fields required: email, phone, password, first_name, last_name' });
      return;
    }

    // Check for existing account (Spec Section 31: duplicate detection)
    const existing = await db('users')
      .where('email', email)
      .orWhere('phone', phone)
      .first();

    if (existing) {
      res.status(409).json({ error: 'Account with this email or phone already exists' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const userId = uuidv4();

    const [user] = await db('users')
      .insert({
        id: userId,
        email,
        phone,
        password_hash: passwordHash,
        first_name,
        last_name,
        status: 'PENDING',
        identity_verified: false,
      })
      .returning(['id', 'email', 'first_name', 'last_name', 'status']);

    await AuditService.log({
      event_type: 'USER_REGISTERED',
      user_id: userId,
      deal_id: null,
      listing_id: null,
      offer_id: null,
      details: { email, terms_accepted: true, terms_accepted_at: new Date().toISOString() },
      ip_address: req.ip || '0.0.0.0',
    });

    const token = jwt.sign(
      { userId: user.id, email: user.email },
      process.env.JWT_SECRET || 'dev-secret',
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    res.status(201).json({ user, token });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Registration failed' });
  }
});

/**
 * POST /api/auth/login
 */
router.post('/login', authLimiter, async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    const user = await db('users').where('email', email).first();
    if (!user) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    if (user.status === 'SUSPENDED' || user.status === 'DELETED') {
      res.status(403).json({ error: 'Account is suspended or deleted' });
      return;
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const token = jwt.sign(
      { userId: user.id, email: user.email },
      process.env.JWT_SECRET || 'dev-secret',
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    await AuditService.log({
      event_type: 'USER_LOGIN',
      user_id: user.id,
      deal_id: null,
      listing_id: null,
      offer_id: null,
      details: {},
      ip_address: req.ip || '0.0.0.0',
    });

    res.json({
      user: { id: user.id, email: user.email, first_name: user.first_name, last_name: user.last_name, status: user.status },
      token,
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

export default router;
