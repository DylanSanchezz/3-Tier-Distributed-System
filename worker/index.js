import { initWorkerTelemetry, shutdownWorkerTelemetry, createWorkerMetrics, withExtractedTrace } from "./telemetry.js";
initWorkerTelemetry(process.env.OTEL_SERVICE_NAME || "store-catalog-worker");

import { createServer } from "node:http";
import amqplib from "amqplib";
import { MongoClient } from "mongodb";
import mysql from "mysql2/promise";
import { createClient } from "redis";
import { loadWorkerConfig } from "./config.js";
import {
  validateReviewCreated,
  validateCatalogChanged,
  validateCatalogRefresh,
  computeRetryDelayMs,
} from "./schemas/validate.js";

const EXCHANGE_EVENTS = "store.events";
const EXCHANGE_DLX = "store.events.dlx";
const QUEUE_REVIEWS_CREATED = "reviews.created";
const QUEUE_REVIEWS_DLQ = "reviews.dlq";
const QUEUE_CATALOG_CHANGED = "catalog.changed";
const QUEUE_CATALOG_REFRESH = "catalog.refresh";

const config = loadWorkerConfig();
const workerMetrics = createWorkerMetrics();

const readPool = mysql.createPool({
  host: config.mariadb.host,
  port: config.mariadb.port,
  database: config.mariadb.database,
  user: config.mariadb.user,
  password: config.mariadb.password,
  connectionLimit: config.mariadb.poolLimit,
  waitForConnections: true,
  queueLimit: 20,
  connectTimeout: 5000,
});

const mongoOptions = { serverSelectionTimeoutMS: 3000, maxPoolSize: 5 };
if (config.mongodb.username && config.mongodb.password) {
  mongoOptions.auth = { username: config.mongodb.username, password: config.mongodb.password };
  mongoOptions.authSource = config.mongodb.authSource;
}
const mongo = new MongoClient(config.mongodb.uri, mongoOptions);

const redisOptions = {
  disableOfflineQueue: true,
  socket: {
    host: config.redis.host,
    port: config.redis.port,
    connectTimeout: 1500,
    reconnectStrategy: (r) => Math.min(r * 200, 1500),
  },
};
if (config.redis.username) redisOptions.username = config.redis.username;
if (config.redis.password) redisOptions.password = config.redis.password;
const redis = createClient(redisOptions);
redis.on("error", (err) => console.error("Worker Redis error:", err.message));

let isShuttingDown = false;
let rabbitConnected = false;
let mongoConnected = false;
let rabbitConn = null;
let rabbitCh = null;
let stats = { reviewsPersisted: 0, reviewsDeduped: 0, dlqCount: 0, cacheInvalidations: 0, cacheRefreshes: 0 };

const ensureMongo = async () => {
  if (mongoConnected) return;
  await mongo.connect();
  mongoConnected = true;
};

const handleReviewMessage = async (ch, msg) => {
  const headers = msg.properties.headers || {};
  const retryCount = Number(headers["x-retry-count"] || 0);

  await withExtractedTrace(
    `consume ${QUEUE_REVIEWS_CREATED}`,
    headers,
    { "messaging.system": "rabbitmq", "messaging.destination.name": QUEUE_REVIEWS_CREATED, "messaging.retry": retryCount },
    async () => {
      let payload;
      try {
        payload = JSON.parse(msg.content.toString("utf8"));
      } catch {
        // Malformed JSON is non-retryable -> send straight to DLQ
        stats.dlqCount += 1;
        workerMetrics.dlqRouted.add(1, { queue: QUEUE_REVIEWS_CREATED, reason: "invalid-json" });
        ch.nack(msg, false, false);
        return;
      }

      const check = validateReviewCreated(payload);
      if (!check.valid) {
        console.warn(`Invalid review schema -> DLQ: ${check.error}`);
        stats.dlqCount += 1;
        workerMetrics.dlqRouted.add(1, { queue: QUEUE_REVIEWS_CREATED, reason: "schema-invalid" });
        ch.nack(msg, false, false);
        return;
      }

      try {
        await ensureMongo();
        const reviews = mongo.db(config.mongodb.database).collection("product_reviews");
        const doc = {
          idempotencyKey: payload.idempotencyKey,
          sku: payload.sku,
          reviewer: payload.reviewer.trim(),
          rating: payload.rating,
          comment: payload.comment.trim(),
          createdAt: new Date(payload.createdAt),
          processedBy: config.nodeName,
        };
        const result = await reviews.updateOne(
          { idempotencyKey: payload.idempotencyKey },
          { $setOnInsert: doc },
          { upsert: true },
        );
        if (result.upsertedCount > 0) {
          stats.reviewsPersisted += 1;
        } else {
          stats.reviewsDeduped += 1;
        }
        workerMetrics.processed.add(1, { queue: QUEUE_REVIEWS_CREATED, status: "ok" });
        ch.ack(msg);
      } catch (err) {
        if (retryCount < config.rabbitmq.maxRetries) {
          const delayMs = computeRetryDelayMs(retryCount, config.rabbitmq.retryBaseMs);
          console.warn(`Transient review error (attempt ${retryCount + 1}/${config.rabbitmq.maxRetries}), retrying in ${delayMs}ms: ${err.message}`);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          ch.publish(EXCHANGE_EVENTS, QUEUE_REVIEWS_CREATED, msg.content, {
            persistent: true,
            contentType: "application/json",
            messageId: msg.properties.messageId,
            headers: { ...headers, "x-retry-count": retryCount + 1 },
          });
          ch.ack(msg);
        } else {
          console.error(`Review exhausted retries -> DLQ (${payload.idempotencyKey}): ${err.message}`);
          stats.dlqCount += 1;
          workerMetrics.dlqRouted.add(1, { queue: QUEUE_REVIEWS_CREATED, reason: "retries-exhausted" });
          ch.nack(msg, false, false);
        }
      }
    },
  );
};

const handleCatalogChanged = async (ch, msg) => {
  const headers = msg.properties.headers || {};
  await withExtractedTrace(
    `consume ${QUEUE_CATALOG_CHANGED}`,
    headers,
    { "messaging.system": "rabbitmq", "messaging.destination.name": QUEUE_CATALOG_CHANGED },
    async () => {
      try {
        const payload = JSON.parse(msg.content.toString("utf8"));
        const check = validateCatalogChanged(payload);
        if (!check.valid) {
          ch.ack(msg);
          return;
        }
        if (redis.isReady) {
          await redis.del(payload.cacheKeys);
          stats.cacheInvalidations += payload.cacheKeys.length;
        }
        workerMetrics.processed.add(1, { queue: QUEUE_CATALOG_CHANGED, status: "ok" });
        ch.ack(msg);
      } catch (err) {
        console.warn("catalog.changed handler warning:", err.message);
        ch.ack(msg);
      }
    },
  );
};

const handleCatalogRefresh = async (ch, msg) => {
  const headers = msg.properties.headers || {};
  await withExtractedTrace(
    `consume ${QUEUE_CATALOG_REFRESH}`,
    headers,
    { "messaging.system": "rabbitmq", "messaging.destination.name": QUEUE_CATALOG_REFRESH },
    async () => {
      try {
        const payload = JSON.parse(msg.content.toString("utf8"));
        const check = validateCatalogRefresh(payload);
        if (!check.valid || !redis.isReady) {
          ch.ack(msg);
          return;
        }
        // Single-flight distributed Redis lock prevents stampede refreshes across worker replicas
        const lockKey = `lock:${payload.cacheKey}`;
        const acquired = await redis.set(lockKey, config.nodeName, { NX: true, EX: 5 });
        if (acquired) {
          const [rows] = await readPool.execute(
            "SELECT id, sku, name, description, price FROM products ORDER BY price ASC, id ASC LIMIT 10",
          );
          await redis.set(payload.cacheKey, JSON.stringify(rows), {
            EX: config.redis.productsCacheTtlSeconds,
          });
          stats.cacheRefreshes += 1;
          workerMetrics.cacheRefreshes.add(1, { key: payload.cacheKey });
        }
        workerMetrics.processed.add(1, { queue: QUEUE_CATALOG_REFRESH, status: "ok" });
        ch.ack(msg);
      } catch (err) {
        console.warn("catalog.refresh handler warning:", err.message);
        ch.ack(msg);
      }
    },
  );
};

const connectRabbitLoop = async () => {
  while (!isShuttingDown) {
    try {
      const conn = await amqplib.connect(config.rabbitmq.url, { timeout: 5000 });
      rabbitConn = conn;
      conn.on("error", (err) => {
        console.error("Worker RabbitMQ connection error:", err.message);
        rabbitConnected = false;
      });
      conn.on("close", () => {
        rabbitConnected = false;
        rabbitCh = null;
        rabbitConn = null;
        if (!isShuttingDown) {
          setTimeout(() => void connectRabbitLoop(), 3000);
        }
      });

      const ch = await conn.createChannel();
      rabbitCh = ch;
      await ch.prefetch(config.rabbitmq.prefetch);

      const baseArgs = config.rabbitmq.queueType === "quorum" ? { "x-queue-type": "quorum" } : {};
      await ch.assertExchange(EXCHANGE_EVENTS, "topic", { durable: true });
      await ch.assertExchange(EXCHANGE_DLX, "direct", { durable: true });
      await ch.assertQueue(QUEUE_REVIEWS_DLQ, { durable: true, arguments: baseArgs });
      await ch.bindQueue(QUEUE_REVIEWS_DLQ, EXCHANGE_DLX, QUEUE_REVIEWS_DLQ);
      await ch.assertQueue(QUEUE_REVIEWS_CREATED, {
        durable: true,
        arguments: {
          ...baseArgs,
          "x-dead-letter-exchange": EXCHANGE_DLX,
          "x-dead-letter-routing-key": QUEUE_REVIEWS_DLQ,
        },
      });
      await ch.bindQueue(QUEUE_REVIEWS_CREATED, EXCHANGE_EVENTS, QUEUE_REVIEWS_CREATED);
      await ch.assertQueue(QUEUE_CATALOG_CHANGED, { durable: true, arguments: baseArgs });
      await ch.bindQueue(QUEUE_CATALOG_CHANGED, EXCHANGE_EVENTS, QUEUE_CATALOG_CHANGED);
      await ch.assertQueue(QUEUE_CATALOG_REFRESH, { durable: true, arguments: baseArgs });
      await ch.bindQueue(QUEUE_CATALOG_REFRESH, EXCHANGE_EVENTS, QUEUE_CATALOG_REFRESH);

      await ch.consume(QUEUE_REVIEWS_CREATED, (m) => m && void handleReviewMessage(ch, m));
      await ch.consume(QUEUE_CATALOG_CHANGED, (m) => m && void handleCatalogChanged(ch, m));
      await ch.consume(QUEUE_CATALOG_REFRESH, (m) => m && void handleCatalogRefresh(ch, m));

      rabbitConnected = true;
      console.log(`Worker ${config.nodeName} consuming queues (${QUEUE_REVIEWS_CREATED}, ${QUEUE_CATALOG_CHANGED}, ${QUEUE_CATALOG_REFRESH})`);
      return;
    } catch (err) {
      rabbitConnected = false;
      console.warn("Worker waiting for RabbitMQ:", err.message);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
};

const start = async () => {
  void ensureMongo().catch((err) => console.warn("Worker MongoDB initial warning:", err.message));
  void redis.connect().catch((err) => console.warn("Worker Redis initial warning:", err.message));
  void connectRabbitLoop();

  const healthServer = createServer((req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    if (pathname === "/healthz") {
      res.writeHead(isShuttingDown ? 503 : 200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: isShuttingDown ? "shutting-down" : "alive", node: config.nodeName, stats }));
      return;
    }
    if (pathname === "/readyz") {
      const ready = !isShuttingDown && rabbitConnected && mongoConnected;
      res.writeHead(ready ? 200 : 503, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: ready ? "ready" : "not-ready", rabbitConnected, mongoConnected, redisReady: redis.isReady, stats }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  healthServer.listen(config.healthPort, "0.0.0.0", () => {
    console.log(`Store worker v${config.version} health server on :${config.healthPort}`);
  });

  const shutdown = (signal) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`Worker received ${signal}; shutting down...`);
    healthServer.close(() => {
      void Promise.all([
        rabbitCh?.close().catch(() => {}),
        rabbitConn?.close().catch(() => {}),
        readPool.end().catch(() => {}),
        mongo.close().catch(() => {}),
        redis.isOpen ? redis.quit().catch(() => {}) : Promise.resolve(),
        shutdownWorkerTelemetry(),
      ]).then(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
};

start().catch((err) => {
  console.error("Worker startup failed:", err);
  process.exitCode = 1;
});
