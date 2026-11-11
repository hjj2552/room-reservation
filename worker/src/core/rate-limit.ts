export type RateLimitPolicy = "INGRESS" | "READ" | "WRITE" | "SESSION_CREATE";

export interface RateLimitRequest {
  policy: RateLimitPolicy;
  actorKey: string;
}

export interface RateLimiter {
  check(request: RateLimitRequest): Promise<{ allowed: boolean }>;
}
