import type { CheckStatus } from '../verification/types.js';

export const STATUS_ICON: Record<CheckStatus, string> = { PASS: '✓', FAIL: '✗', WARNING: '!' };
