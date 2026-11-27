import test from "node:test";
import assert from "node:assert/strict";
import { buildMongoUri, loadConfig, optionalInt, requiredEnv } from "../config.js";

const baseEnv = {
  DB_HOST: "mariadb-proxy",
  DB_NAME: "store",
  DB_USER: "store_app",
  DB_PASSWORD: "secret",
  MONGO_HOST: "mongo-0,mongo-1,mongo-2",
  MONGO_DB: "store_reviews",
  MONGO_USER: "reviews_app",
  MONGO_PASSWORD: "secret",
  REDIS_HOST: "redis-ha",
};

test("requiredEnv throws when variable is missing or blank", () => {
  assert.throws(() => requiredEnv("MISSING_VAR", {}), /Missing required environment variable/);
  assert.throws(() => requiredEnv("BLANK_VAR", { BLANK_VAR: "   " }), /Missing required environment variable/);
});

test("optionalInt parses valid integers and rejects invalid values", () => {
  assert.equal(optionalInt("PORT", 8080, {}), 8080);
  assert.equal(optionalInt("PORT", 8080, { PORT: "9090" }), 9090);
  assert.throws(() => optionalInt("PORT", 8080, { PORT: "abc" }), /non-negative integer/);
});

test("buildMongoUri supports multi-host replicaSet, standalone none, and MONGO_URI override", () => {
  const rsUri = buildMongoUri(baseEnv);
  assert.equal(
    rsUri,
    "mongodb://mongo-0:27017,mongo-1:27017,mongo-2:27017/store_reviews?replicaSet=rs0&readPreference=secondaryPreferred",
  );

  const standaloneUri = buildMongoUri({ ...baseEnv, MONGO_HOST: "mongo:27018", MONGO_REPLICA_SET: "none" });
  assert.equal(standaloneUri, "mongodb://mongo:27018/store_reviews?readPreference=secondaryPreferred");

  const overrideUri = buildMongoUri({ ...baseEnv, MONGO_URI: "mongodb+srv://custom/store" });
  assert.equal(overrideUri, "mongodb+srv://custom/store");
});

test("loadConfig returns 12-factor defaults and supports read/write host splitting", () => {
  const cfg = loadConfig({
    ...baseEnv,
    POD_NAME: "api-7f8b9c-xyz",
    DB_READ_HOST: "mariadb-read",
    DB_WRITE_HOST: "mariadb-write",
    DB_READ_PORT: "3306",
    DB_WRITE_PORT: "3306",
    REDIS_PASSWORD: "redis-secret",
    PRODUCTS_CACHE_TTL_SECONDS: "45",
  });

  assert.equal(cfg.server.port, 8080);
  assert.equal(cfg.server.nodeName, "api-7f8b9c-xyz");
  assert.equal(cfg.mariadb.readHost, "mariadb-read");
  assert.equal(cfg.mariadb.writeHost, "mariadb-write");
  assert.equal(cfg.mariadb.readPort, 3306);
  assert.equal(cfg.redis.password, "redis-secret");
  assert.equal(cfg.redis.productsCacheTtlSeconds, 45);

  const { REDIS_HOST: _omit, ...envWithoutRedis } = baseEnv;
  const initCfg = loadConfig(envWithoutRedis, { requireRedis: false });
  assert.equal(initCfg.redis.host, "");
  assert.equal(initCfg.rabbitmq.asyncReviews, false);

  const mqCfg = loadConfig({
    ...baseEnv,
    RABBITMQ_HOST: "rabbitmq",
    RABBITMQ_USER: "store_mq",
    RABBITMQ_PASSWORD: "mq-secret",
    OTEL_ENABLED: "true",
  });
  assert.equal(mqCfg.rabbitmq.url, "amqp://store_mq:mq-secret@rabbitmq:5672/%2F");
  assert.equal(mqCfg.rabbitmq.asyncReviews, true);
  assert.equal(mqCfg.otel.enabled, true);
});
