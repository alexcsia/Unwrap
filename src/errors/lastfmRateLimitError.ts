export class LastfmRateLimitError extends Error {
  public readonly retryAfter: number;

  constructor(retryAfter?: number | string) {
    super("Last.fm rate limit exceeded");
    this.name = "LastfmRateLimitError";
    const n = Number(retryAfter);
    this.retryAfter = Number.isFinite(n) && n > 0 ? n : 60;
  }
}
