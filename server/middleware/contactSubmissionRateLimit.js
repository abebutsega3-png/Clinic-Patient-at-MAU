const windowMs = 15 * 60 * 1000;
const maxSubmissions = 5;

export function createContactSubmissionRateLimiter({
  limit = maxSubmissions,
  intervalMs = windowMs,
} = {}) {
  const clients = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [client, entry] of clients) {
      if (entry.resetAt <= now) clients.delete(client);
    }
  }, intervalMs);
  cleanup.unref?.();

  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const current = clients.get(key);
    const bucket = current && current.resetAt > now
      ? current
      : { count: 0, resetAt: now + intervalMs };

    if (bucket.count >= limit) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      return res.status(429).json({
        success: false,
        message: 'Too many messages have been submitted. Please try again later.',
      });
    }

    bucket.count += 1;
    clients.set(key, bucket);

    if (clients.size > 2000) {
      for (const [client, entry] of clients) {
        if (entry.resetAt <= now) clients.delete(client);
      }
    }

    return next();
  };
}

const contactSubmissionRateLimit = createContactSubmissionRateLimiter();
export default contactSubmissionRateLimit;
