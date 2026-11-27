/**
 * Lightweight runtime validators matching the version-controlled JSON schemas in worker/schemas/.
 */

const SKU_RE = /^[A-Za-z0-9-]+$/;
const CACHE_KEY_RE = /^store:[a-zA-Z0-9:_-]+$/;

export const validateReviewCreated = (msg) => {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    return { valid: false, error: "Payload must be a JSON object" };
  }
  if (typeof msg.idempotencyKey !== "string" || msg.idempotencyKey.length < 8 || msg.idempotencyKey.length > 128) {
    return { valid: false, error: "Invalid idempotencyKey" };
  }
  if (typeof msg.sku !== "string" || !SKU_RE.test(msg.sku) || msg.sku.length > 32) {
    return { valid: false, error: "Invalid sku" };
  }
  if (typeof msg.reviewer !== "string" || msg.reviewer.trim().length < 1 || msg.reviewer.length > 80) {
    return { valid: false, error: "Invalid reviewer" };
  }
  if (!Number.isInteger(msg.rating) || msg.rating < 1 || msg.rating > 5) {
    return { valid: false, error: "Invalid rating (1-5 integer)" };
  }
  if (typeof msg.comment !== "string" || msg.comment.trim().length < 1 || msg.comment.length > 1000) {
    return { valid: false, error: "Invalid comment" };
  }
  if (typeof msg.createdAt !== "string" || Number.isNaN(Date.parse(msg.createdAt))) {
    return { valid: false, error: "Invalid createdAt ISO timestamp" };
  }
  return { valid: true };
};

export const validateCatalogChanged = (msg) => {
  if (!msg || typeof msg !== "object" || !Array.isArray(msg.cacheKeys) || msg.cacheKeys.length === 0) {
    return { valid: false, error: "cacheKeys must be a non-empty array" };
  }
  for (const key of msg.cacheKeys) {
    if (typeof key !== "string" || !CACHE_KEY_RE.test(key)) {
      return { valid: false, error: `Invalid scoped cache key: ${key}` };
    }
  }
  return { valid: true };
};

export const validateCatalogRefresh = (msg) => {
  if (!msg || typeof msg !== "object" || typeof msg.cacheKey !== "string" || !CACHE_KEY_RE.test(msg.cacheKey)) {
    return { valid: false, error: "Invalid scoped cacheKey" };
  }
  return { valid: true };
};

export const computeRetryDelayMs = (retryCount, baseMs = 500, maxMs = 10_000) =>
  Math.min(baseMs * 2 ** Math.max(0, retryCount), maxMs);
