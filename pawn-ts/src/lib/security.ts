import { timingSafeEqual } from 'node:crypto';
import { AppError } from '../shared/errors.js';

/**
 * Checks the PIN asked for before sensitive actions. In production a missing ADMIN_SECURITY_PIN
 * blocks those actions instead of letting them through; in development it is optional.
 */
export function assertSecurityPin(pin: string) {
  const expected = process.env.ADMIN_SECURITY_PIN;
  if (!expected) {
    if (process.env.NODE_ENV === 'production') {
      throw new AppError(503, 'SECURITY_PIN_NOT_SET', 'Security PIN is not configured on the server');
    }
    return;
  }
  const given = Buffer.from(String(pin ?? ''));
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    throw new AppError(400, 'INVALID_SECURITY_PIN', 'Invalid security PIN');
  }
}
