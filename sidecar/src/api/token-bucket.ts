/**
 * Token bucket rate limiter per PRD §7.1.
 * Target: consume 80% of RPM quota.
 * Scheduler checks before each API request; if insufficient tokens, waits.
 */

export class TokenBucket {
  private tokens: number;
  private readonly maxTokens: number;
  private readonly refillRate: number; // tokens per ms
  private lastRefill: number;

  /**
   * @param rpm Requests per minute allowed by provider
   * @param utilizationRate Target utilization (0-1, default 0.8 = 80%)
   */
  constructor(rpm: number = 60, utilizationRate: number = 0.8) {
    const effectiveRpm = Math.max(1, Math.floor(rpm * utilizationRate));
    this.maxTokens = effectiveRpm;
    this.tokens = effectiveRpm;
    this.refillRate = effectiveRpm / 60_000; // tokens per ms
    this.lastRefill = Date.now();
  }

  /**
   * Refill tokens based on elapsed time.
   */
  private refill(): void {
    const now = Date.now();
    const elapsed = now - this.lastRefill;
    const newTokens = elapsed * this.refillRate;
    this.tokens = Math.min(this.maxTokens, this.tokens + newTokens);
    this.lastRefill = now;
  }

  /**
   * Try to consume a token. Returns true if successful, false if bucket is empty.
   */
  tryConsume(): boolean {
    this.refill();
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }

  /**
   * Wait until a token is available, then consume it.
   */
  async waitAndConsume(): Promise<void> {
    this.refill();
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return;
    }
    // Calculate wait time until 1 token is available
    const deficit = 1 - this.tokens;
    const waitMs = Math.ceil(deficit / this.refillRate);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    this.refill();
    this.tokens -= 1;
  }

  /**
   * Get current available tokens (for monitoring).
   */
  available(): number {
    this.refill();
    return Math.floor(this.tokens);
  }
}
