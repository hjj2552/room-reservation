import type { RateLimiter, RateLimitRequest } from "../core/rate-limit";

interface CloudflareRateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export class CloudflareRateLimiter implements RateLimiter {
  constructor(
    private readonly ingressBinding: CloudflareRateLimitBinding,
    private readonly readBinding: CloudflareRateLimitBinding,
    private readonly writeBinding: CloudflareRateLimitBinding,
  ) {}

  async check(request: RateLimitRequest): Promise<{ allowed: boolean }> {
    const binding = request.policy === "INGRESS"
      ? this.ingressBinding
      : request.policy === "READ"
        ? this.readBinding
        : this.writeBinding;
    // Reuse WRITE's 24/60s configuration with a separate, endpoint-independent budget.
    const key = request.policy === "SESSION_CREATE" ? `session-create:${request.actorKey}` : request.actorKey;
    const outcome = await binding.limit({ key });
    return { allowed: outcome.success };
  }
}
