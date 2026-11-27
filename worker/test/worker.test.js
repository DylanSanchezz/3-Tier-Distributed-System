import test from "node:test";
import assert from "node:assert/strict";
import {
  validateReviewCreated,
  validateCatalogChanged,
  validateCatalogRefresh,
  computeRetryDelayMs,
} from "../schemas/validate.js";

test("validateReviewCreated accepts valid events and rejects malformed payloads", () => {
  const ok = validateReviewCreated({
    idempotencyKey: "rev-12345678",
    sku: "ST-001",
    reviewer: "Dylan",
    rating: 5,
    comment: "Async RabbitMQ review works!",
    createdAt: "2026-11-27T18:00:00.000Z",
  });
  assert.equal(ok.valid, true);

  assert.equal(validateReviewCreated({ sku: "ST-001", rating: 9 }).valid, false);
  assert.equal(validateReviewCreated({ idempotencyKey: "short", sku: "ST-001" }).valid, false);
});

test("validateCatalogChanged enforces scoped store:* cache keys only", () => {
  assert.equal(
    validateCatalogChanged({
      cacheKeys: ["store:products:cheapest"],
      reason: "manual-clear",
      triggeredAt: "2026-11-27T18:00:00.000Z",
    }).valid,
    true,
  );
  assert.equal(validateCatalogChanged({ cacheKeys: ["*"], reason: "unsafe" }).valid, false);
});

test("validateCatalogRefresh and retry exponential backoff behave deterministically", () => {
  assert.equal(validateCatalogRefresh({ cacheKey: "store:products:cheapest" }).valid, true);
  assert.equal(validateCatalogRefresh({ cacheKey: "other:key" }).valid, false);

  assert.equal(computeRetryDelayMs(0, 500), 500);
  assert.equal(computeRetryDelayMs(1, 500), 1000);
  assert.equal(computeRetryDelayMs(2, 500), 2000);
  assert.equal(computeRetryDelayMs(10, 500, 5000), 5000);
});
