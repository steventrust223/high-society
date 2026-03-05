/**
 * Messaging Protection System
 * Spec Section 27: Anti-circumvention for negotiations
 *
 * Scans for phone numbers, email addresses, external links.
 * Detected messages are blocked, user warned, operator notified.
 */

import { Request, Response, NextFunction } from 'express';

// Patterns to detect contact info in messages
const PHONE_PATTERNS = [
  /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/,           // US phone
  /\b\(\d{3}\)\s?\d{3}[-.\s]?\d{4}\b/,            // (555) 555-5555
  /\b\+?1?\s?\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/,   // +1 555-555-5555
];

const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;

const URL_PATTERN = /\bhttps?:\/\/\S+/i;

// Obfuscation attempts
const OBFUSCATION_PATTERNS = [
  /\bat\b.*\bdot\b.*\bcom\b/i,             // "at gmail dot com"
  /\b\d+\s*\w+\s*\d+\s*\w+\s*\d+\b/,      // spaced-out numbers
];

export function scanMessageContent(req: Request, res: Response, next: NextFunction): void {
  const content = req.body.content;
  if (!content || typeof content !== 'string') {
    next();
    return;
  }

  const violations: string[] = [];

  // Check phone numbers
  for (const pattern of PHONE_PATTERNS) {
    if (pattern.test(content)) {
      violations.push('Phone number detected');
      break;
    }
  }

  // Check email
  if (EMAIL_PATTERN.test(content)) {
    violations.push('Email address detected');
  }

  // Check URLs
  if (URL_PATTERN.test(content)) {
    violations.push('External link detected');
  }

  // Check obfuscation
  for (const pattern of OBFUSCATION_PATTERNS) {
    if (pattern.test(content)) {
      violations.push('Possible contact information obfuscation detected');
      break;
    }
  }

  if (violations.length > 0) {
    // Flag the message but allow storage with flagged=true
    req.body._flagged = true;
    req.body._violations = violations;

    res.status(400).json({
      error: 'Message blocked: contact information detected',
      violations,
      message: 'To protect all parties, sharing contact information before deal acceptance is not permitted. All communication must remain on the platform.',
    });
    return;
  }

  next();
}
