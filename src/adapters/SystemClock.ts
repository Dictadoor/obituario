/**
 * Default Clock implementation: delegates to the real wall clock.
 */

import type { Clock } from '../core/ports.js';

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
