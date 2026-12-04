/**
 * Applies production security headers, strict CORS, and per-IP rate limiting.
 */
export function createSecurityGuard({ allowedOrigin, rateLimitMax, rateLimitWindowMs, nodeEnv }) {
  const buckets = new Map();

  function applyHeaders(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; object-src 'none'"
    );
    if (nodeEnv === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const origin = req.headers.origin;
    if (origin && origin === allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
  }

  function checkRateLimit(req) {
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      typeof forwarded === 'string' && forwarded.length > 0
        ? forwarded.split(',')[0].trim()
        : req.socket?.remoteAddress || 'unknown';
    const key = clientIp;
    const now = Date.now();
    const entry = buckets.get(key);

    if (!entry || now - entry.windowStart >= rateLimitWindowMs) {
      buckets.set(key, { windowStart: now, count: 1 });
      return { allowed: true, remaining: rateLimitMax - 1 };
    }

    entry.count += 1;
    const remaining = Math.max(0, rateLimitMax - entry.count);
    return { allowed: entry.count <= rateLimitMax, remaining };
  }

  return { applyHeaders, checkRateLimit };
}
