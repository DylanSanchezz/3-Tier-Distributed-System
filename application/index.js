// Initialize OpenTelemetry BEFORE importing HTTP/DB/Queue modules so auto-instrumentation patches cleanly.
import { initTelemetry, shutdownTelemetry, createStoreMetrics, getActiveTraceId } from "./telemetry.js";
initTelemetry(process.env.OTEL_SERVICE_NAME || "store-catalog-api");

import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { MongoClient } from "mongodb";
import mysql from "mysql2/promise";
import { createClient } from "redis";
import { loadConfig } from "./config.js";
import {
  StoreQueuePublisher,
  QUEUE_REVIEWS_CREATED,
  QUEUE_CATALOG_CHANGED,
  QUEUE_CATALOG_REFRESH,
} from "./queue.js";

const config = loadConfig();
const storeMetrics = createStoreMetrics("store-catalog-api");
const publisher = new StoreQueuePublisher(config.rabbitmq);

const sharedDbConfig = {
  database: config.mariadb.database,
  user: config.mariadb.user,
  password: config.mariadb.password,
  waitForConnections: true,
  queueLimit: config.mariadb.poolQueueLimit,
  connectTimeout: config.mariadb.connectTimeoutMs,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
};

const readPool = mysql.createPool({
  ...sharedDbConfig,
  host: config.mariadb.readHost,
  port: config.mariadb.readPort,
  connectionLimit: config.mariadb.readPoolLimit,
  maxIdle: Math.min(2, config.mariadb.readPoolLimit),
  idleTimeout: 30000,
});

const writePool = mysql.createPool({
  ...sharedDbConfig,
  host: config.mariadb.writeHost,
  port: config.mariadb.writePort,
  connectionLimit: config.mariadb.writePoolLimit,
  maxIdle: Math.min(1, config.mariadb.writePoolLimit),
  idleTimeout: 30000,
});

const mongoOptions = {
  serverSelectionTimeoutMS: config.mongodb.serverSelectionTimeoutMS,
  maxPoolSize: config.mongodb.maxPoolSize,
};
if (config.mongodb.username && config.mongodb.password) {
  mongoOptions.auth = {
    username: config.mongodb.username,
    password: config.mongodb.password,
  };
  mongoOptions.authSource = config.mongodb.authSource;
}
const mongo = new MongoClient(config.mongodb.uri, mongoOptions);

const redisOptions = {
  disableOfflineQueue: true,
  socket: {
    host: config.redis.host,
    port: config.redis.port,
    connectTimeout: config.redis.connectTimeoutMs,
    reconnectStrategy: (retries) => Math.min(retries * 200, 1500),
  },
};
if (config.redis.username) redisOptions.username = config.redis.username;
if (config.redis.password) redisOptions.password = config.redis.password;

const redis = createClient(redisOptions);
redis.on("error", (error) => console.error("Redis client error:", error.message));

const withTimeout = (promise, ms, label = "operation") =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timeout (${ms}ms)`)), ms)),
  ]);

const withCacheTimeout = (promise, ms = config.redis.opTimeoutMs) =>
  withTimeout(promise, ms, "Redis disposable cache");

class HttpError extends Error {
  constructor(statusCode, message, trace) {
    super(message);
    this.statusCode = statusCode;
    this.trace = trace;
  }
}

const readJsonBody = async (request) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16_384) {
      throw new HttpError(413, "Request body is too large");
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Request body must be valid JSON");
  }
};

const sendJson = (response, statusCode, payload, traceSteps = [], startTimeMs = null) => {
  const headers = {
    "content-type": "application/json; charset=utf-8",
  };
  if (traceSteps.length > 0) {
    headers["x-request-trace"] = traceSteps.join(" -> ");
  }
  const traceId = getActiveTraceId();
  if (traceId) {
    headers["x-trace-id"] = traceId;
  }
  if (startTimeMs !== null) {
    const durationMs = Number((performance.now() - startTimeMs).toFixed(2));
    headers["x-response-time-ms"] = String(durationMs);
    storeMetrics.httpDurationMs.record(durationMs, { status_code: statusCode });
  }
  response.writeHead(statusCode, headers);
  response.end(JSON.stringify(payload));
};

let isShuttingDown = false;
let mongoConnected = false;
let mongoConnectPromise = null;

const ensureMongoConnected = async () => {
  if (mongoConnected) return;
  if (!mongoConnectPromise) {
    mongoConnectPromise = mongo
      .connect()
      .then(() => {
        mongoConnected = true;
      })
      .catch((err) => {
        mongoConnected = false;
        throw err;
      })
      .finally(() => {
        mongoConnectPromise = null;
      });
  }
  await mongoConnectPromise;
};

const checkReadiness = async () => {
  if (isShuttingDown) {
    return { ready: false, checks: { shutdown: "in-progress" } };
  }

  const checks = {
    mariadbRead: "down",
    mariadbWrite: "down",
    mongodb: "down",
    redis: "disposable-bypass",
    rabbitmq: publisher.enabled ? "down" : "disabled",
  };

  const [readResult, writeResult, mongoResult, redisResult, rabbitResult] = await Promise.allSettled([
    withTimeout(readPool.query("SELECT 1 AS ok"), 2000, "mariadb-read"),
    withTimeout(writePool.query("SELECT 1 AS ok"), 2000, "mariadb-write"),
    withTimeout(
      ensureMongoConnected().then(() =>
        mongo.db().command({ ping: 1 }, { readPreference: "secondaryPreferred" }),
      ),
      2500,
      "mongodb",
    ),
    redis.isReady ? withCacheTimeout(redis.ping()) : Promise.reject(new Error("not-ready")),
    publisher.enabled ? publisher.ensureConnected() : Promise.resolve(false),
  ]);

  if (readResult.status === "fulfilled") checks.mariadbRead = "ok";
  if (writeResult.status === "fulfilled") checks.mariadbWrite = "ok";
  if (mongoResult.status === "fulfilled") checks.mongodb = "ok";
  if (redisResult.status === "fulfilled") checks.redis = "ok";
  if (publisher.enabled && rabbitResult.status === "fulfilled" && rabbitResult.value === true) {
    checks.rabbitmq = "ok";
  }

  const ready =
    checks.mariadbRead === "ok" &&
    checks.mariadbWrite === "ok" &&
    checks.mongodb === "ok";

  return { ready, checks };
};

// In-process single-flight promise to coalesce simultaneous cache misses within a single pod
let inflightCatalogPromise = null;

const start = async () => {
  const reviews = mongo.db(config.mongodb.database).collection("product_reviews");
  const productsCacheKey = config.redis.productsCacheKey;

  void ensureMongoConnected().catch((err) => {
    console.warn("Initial MongoDB connection warning (will retry automatically):", err.message);
  });
  void redis.connect().catch((err) => {
    console.warn("Initial Redis connection failed, continuing in disposable-cache mode:", err.message);
  });
  if (publisher.enabled) {
    void publisher.ensureConnected().catch(() => {});
  }

  const server = createServer((request, response) => {
    const startTimeMs = performance.now();
    const traceSteps = [
      request.headers["x-presentation-lb"] || "ingress",
      request.headers["x-web-node"] || "web-node",
      request.headers["x-application-lb"] || "k8s-service",
      config.server.nodeName,
    ];

    void (async () => {
      const pathname = new URL(request.url, "http://localhost").pathname;

      if (request.method === "GET" && pathname === "/healthz") {
        if (isShuttingDown) {
          sendJson(response, 503, { status: "shutting-down", node: config.server.nodeName });
          return;
        }
        sendJson(response, 200, {
          status: "alive",
          service: "store-catalog-api",
          version: config.server.version,
          node: config.server.nodeName,
          uptimeSeconds: Math.floor(process.uptime()),
        });
        return;
      }

      if (request.method === "GET" && pathname === "/readyz") {
        const readiness = await checkReadiness();
        sendJson(
          response,
          readiness.ready ? 200 : 503,
          {
            status: readiness.ready ? "ready" : "not-ready",
            node: config.server.nodeName,
            checks: readiness.checks,
          },
          traceSteps,
        );
        return;
      }

      if (request.method === "GET" && pathname === "/health") {
        const [[[readRow]], [[writeRow]]] = await Promise.all([
          readPool.query("SELECT @@hostname AS dbNode"),
          writePool.query("SELECT @@hostname AS dbNode"),
        ]);
        let mongoStatus = "mongodb-rs0";
        try {
          await ensureMongoConnected();
          await mongo.db().command({ ping: 1 }, { readPreference: "secondaryPreferred" });
        } catch {
          mongoStatus = "mongodb-rs0 (degraded)";
        }
        let redisStatus = "redis-ha";
        try {
          if (redis.isReady) await withCacheTimeout(redis.ping());
          else redisStatus = "redis (disposable bypass)";
        } catch {
          redisStatus = "redis (disposable bypass)";
        }
        const rabbitStatus = !publisher.enabled
          ? "rabbitmq (disabled)"
          : (await publisher.ensureConnected())
            ? "rabbitmq-quorum"
            : "rabbitmq (degraded)";

        sendJson(
          response,
          200,
          {
            status: "ok",
            version: config.server.version,
            node: config.server.nodeName,
            otelEnabled: config.otel.enabled,
            asyncReviews: config.rabbitmq.asyncReviews,
            routing: {
              readNode: readRow?.dbNode,
              writePrimary: writeRow?.dbNode,
              pools: {
                readPoolLimit: config.mariadb.readPoolLimit,
                writePoolLimit: config.mariadb.writePoolLimit,
                poolQueueLimit: config.mariadb.poolQueueLimit,
              },
            },
          },
          [
            ...traceSteps,
            `database-lb:read(${readRow?.dbNode || "galera"})`,
            `database-lb:write(${writeRow?.dbNode || "galera"})`,
            mongoStatus,
            redisStatus,
            rabbitStatus,
          ],
          startTimeMs,
        );
        return;
      }

      if (request.method === "GET" && pathname === "/") {
        sendJson(
          response,
          200,
          {
            service: "store-catalog-api",
            version: config.server.version,
            node: config.server.nodeName,
            otelEnabled: config.otel.enabled,
            asyncReviews: config.rabbitmq.asyncReviews,
            health: "/health",
            liveness: "/healthz",
            readiness: "/readyz",
            products: "/products/cheapest",
            reviews: "/products/{sku}/reviews",
          },
          traceSteps,
          startTimeMs,
        );
        return;
      }

      if (request.method === "GET" && pathname === "/products/cheapest") {
        traceSteps.push("redis-ha");
        let cached = null;
        let redisAvailable = false;
        try {
          if (redis.isReady) {
            cached = await withCacheTimeout(redis.get(productsCacheKey));
            redisAvailable = true;
          }
        } catch (err) {
          console.warn("Disposable Redis cache read bypass:", err.message);
        }
        if (cached) {
          storeMetrics.cacheHits.add(1, { key: productsCacheKey });
          traceSteps.push("cache hit");
          sendJson(response, 200, JSON.parse(cached), traceSteps, startTimeMs);
          return;
        }

        storeMetrics.cacheMisses.add(1, { key: productsCacheKey });
        traceSteps[traceSteps.length - 1] = redisAvailable ? "redis-ha (cache miss)" : "redis-ha (disposable fallback)";

        // Phase 3 stampede protection: trigger async single-worker cache refresh when RabbitMQ is enabled,
        // and coalesce concurrent misses inside this pod via single-flight promise.
        if (publisher.enabled && publisher.isReady) {
          void publisher
            .publish(QUEUE_CATALOG_REFRESH, {
              cacheKey: productsCacheKey,
              requestedBy: config.server.nodeName,
              requestedAt: new Date().toISOString(),
            })
            .catch(() => {});
        }

        if (!inflightCatalogPromise) {
          inflightCatalogPromise = readPool
            .execute(
              "SELECT id, sku, name, description, price, @@hostname AS dbNode FROM products ORDER BY price ASC, id ASC LIMIT 10",
            )
            .then(([rows]) => {
              const dbNode = rows[0]?.dbNode || "galera";
              const cleanProducts = rows.map(({ dbNode: _ignore, ...rest }) => rest);
              return { dbNode, cleanProducts };
            })
            .finally(() => {
              inflightCatalogPromise = null;
            });
        }

        const { dbNode, cleanProducts } = await inflightCatalogPromise;
        traceSteps.push(`database-lb:read (${dbNode})`);

        if (redisAvailable && redis.isReady) {
          try {
            await withCacheTimeout(
              redis.set(productsCacheKey, JSON.stringify(cleanProducts), {
                EX: config.redis.productsCacheTtlSeconds,
              }),
            );
            traceSteps.push("redis-ha (cache write)");
          } catch {
            traceSteps.push("redis-ha (write skipped)");
          }
        }
        sendJson(response, 200, cleanProducts, traceSteps, startTimeMs);
        return;
      }

      if (request.method === "POST" && pathname === "/cache/clear") {
        let removed = 0;
        let clearedStatus = "redis-ha (delete catalog cache)";
        try {
          if (redis.isReady) {
            removed = await withCacheTimeout(redis.del(productsCacheKey));
          } else {
            clearedStatus = "redis-ha (disposable offline)";
          }
        } catch {
          clearedStatus = "redis-ha (disposable offline)";
        }

        let eventPublished = false;
        if (publisher.enabled) {
          try {
            await publisher.publish(QUEUE_CATALOG_CHANGED, {
              cacheKeys: [productsCacheKey],
              reason: "manual-cache-clear",
              triggeredBy: config.server.nodeName,
              triggeredAt: new Date().toISOString(),
            });
            eventPublished = true;
          } catch (err) {
            console.warn("catalog.changed publish warning:", err.message);
          }
        }

        sendJson(
          response,
          200,
          { cacheKey: productsCacheKey, cacheEntryRemoved: removed === 1, eventPublished },
          [...traceSteps, clearedStatus, ...(eventPublished ? ["rabbitmq (catalog.changed)"] : [])],
          startTimeMs,
        );
        return;
      }

      const reviewMatch = pathname.match(/^\/products\/([A-Za-z0-9-]+)\/reviews$/);
      if (reviewMatch && request.method === "GET") {
        await ensureMongoConnected();
        const productSku = reviewMatch[1];
        const [helloInfo, productReviews] = await Promise.all([
          mongo
            .db()
            .command({ hello: 1 }, { readPreference: "secondaryPreferred" })
            .catch(() => ({ me: "rs0" })),
          reviews
            .find({ sku: productSku })
            .sort({ createdAt: -1 })
            .limit(50)
            .project({ _id: 0, reviewer: 1, rating: 1, comment: 1, createdAt: 1, idempotencyKey: 1 })
            .toArray(),
        ]);
        const mongoMember = (helloInfo?.me || "rs0").split(":")[0];
        sendJson(
          response,
          200,
          { sku: productSku, reviews: productReviews },
          [...traceSteps, `mongodb-rs0 (${mongoMember})`],
          startTimeMs,
        );
        return;
      }

      if (reviewMatch && request.method === "POST") {
        if (!request.headers["content-type"]?.includes("application/json")) {
          throw new HttpError(415, "Content-Type must be application/json");
        }
        const body = await readJsonBody(request);
        if (body === null || typeof body !== "object" || Array.isArray(body)) {
          throw new HttpError(400, "Request body must be a JSON object");
        }
        const reviewer = typeof body.reviewer === "string" ? body.reviewer.trim() : "";
        const comment = typeof body.comment === "string" ? body.comment.trim() : "";
        if (
          reviewer.length < 1 ||
          reviewer.length > 80 ||
          !Number.isInteger(body.rating) ||
          body.rating < 1 ||
          body.rating > 5 ||
          comment.length < 1 ||
          comment.length > 1000
        ) {
          throw new HttpError(400, "Provide reviewer, rating (1-5), and comment within the allowed lengths");
        }

        const [matches] = await writePool.execute("SELECT @@hostname AS dbNode FROM products WHERE sku = ? LIMIT 1", [
          reviewMatch[1],
        ]);
        const dbNode = matches[0]?.dbNode || "galera";
        traceSteps.push(`database-lb:write (${dbNode})`);
        if (matches.length === 0) {
          throw new HttpError(404, "Product not found", traceSteps);
        }

        const rawKey = request.headers["idempotency-key"] || body.idempotencyKey;
        const idempotencyKey =
          typeof rawKey === "string" && rawKey.trim().length >= 8 && rawKey.trim().length <= 128
            ? rawKey.trim()
            : randomUUID();

        const reviewPayload = {
          idempotencyKey,
          sku: reviewMatch[1],
          reviewer,
          rating: body.rating,
          comment,
          createdAt: new Date().toISOString(),
        };

        // Phase 3: Asynchronous review persistence via RabbitMQ (reviews.created -> worker -> MongoDB)
        if (config.rabbitmq.asyncReviews) {
          try {
            await publisher.publish(QUEUE_REVIEWS_CREATED, reviewPayload, { messageId: idempotencyKey });
            storeMetrics.reviewsQueued.add(1, { sku: reviewMatch[1] });
            sendJson(
              response,
              202,
              { status: "queued", queue: QUEUE_REVIEWS_CREATED, ...reviewPayload },
              [...traceSteps, `rabbitmq (${QUEUE_REVIEWS_CREATED})`],
              startTimeMs,
            );
            return;
          } catch (err) {
            console.warn("RabbitMQ publish failed; falling back to direct MongoDB write:", err.message);
          }
        }

        // Synchronous path (Compose mode or RabbitMQ fallback)
        await ensureMongoConnected();
        const doc = { ...reviewPayload, createdAt: new Date(reviewPayload.createdAt) };
        const result = await reviews.updateOne(
          { idempotencyKey },
          { $setOnInsert: doc },
          { upsert: true },
        );
        storeMetrics.reviewsDirect.add(1, { sku: reviewMatch[1] });
        const helloInfo = await mongo.db().command({ hello: 1 }).catch(() => ({ me: "rs0-primary" }));
        const mongoPrimary = (helloInfo?.me || "rs0-primary").split(":")[0];
        sendJson(
          response,
          201,
          { id: result.upsertedId?.toString() || idempotencyKey, ...doc },
          [...traceSteps, `mongodb-rs0:primary (${mongoPrimary})`],
          startTimeMs,
        );
        return;
      }

      sendJson(response, 404, { error: "Not found" }, traceSteps, startTimeMs);
    })().catch((error) => {
      if (!(error instanceof HttpError)) {
        console.error("Request failed:", error.message);
      }
      if (response.headersSent) {
        response.destroy();
        return;
      }
      sendJson(
        response,
        error instanceof HttpError ? error.statusCode : 503,
        { error: error instanceof HttpError ? error.message : "Service temporarily unavailable" },
        error instanceof HttpError && error.trace ? error.trace : [...traceSteps, "dependency-unavailable"],
        startTimeMs,
      );
    });
  });

  server.listen(config.server.port, config.server.host, () => {
    console.log(
      `Store catalog API v${config.server.version} listening on ${config.server.host}:${config.server.port} ` +
        `(node=${config.server.nodeName}, otel=${config.otel.enabled}, asyncReviews=${config.rabbitmq.asyncReviews})`,
    );
  });

  const shutdown = (signal) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`Received ${signal}; draining connections...`);
    server.close(() => {
      void Promise.all([
        readPool.end().catch(() => {}),
        writePool.end().catch(() => {}),
        mongo.close().catch(() => {}),
        redis.isOpen ? redis.quit().catch(() => {}) : Promise.resolve(),
        publisher.close(),
        shutdownTelemetry(),
      ]).then(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
};

start().catch((error) => {
  console.error("Application startup failed:", error);
  process.exitCode = 1;
});
