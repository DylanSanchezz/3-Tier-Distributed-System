/**
 * Phase 3 — RabbitMQ Publisher with durable topic exchange, quorum queues, DLQ,
 * and W3C OpenTelemetry trace context propagation via AMQP headers.
 */
import amqplib from "amqplib";
import { injectTraceHeaders } from "./telemetry.js";

export const EXCHANGE_EVENTS = "store.events";
export const EXCHANGE_DLX = "store.events.dlx";
export const QUEUE_REVIEWS_CREATED = "reviews.created";
export const QUEUE_REVIEWS_DLQ = "reviews.dlq";
export const QUEUE_CATALOG_CHANGED = "catalog.changed";
export const QUEUE_CATALOG_REFRESH = "catalog.refresh";

export class StoreQueuePublisher {
  constructor(config) {
    this.url = config.url;
    this.queueType = config.queueType || "quorum";
    this.connection = null;
    this.channel = null;
    this.connecting = null;
  }

  get enabled() {
    return Boolean(this.url);
  }

  get isReady() {
    return Boolean(this.channel);
  }

  async ensureConnected() {
    if (!this.enabled) return false;
    if (this.channel) return true;
    if (this.connecting) return this.connecting;

    this.connecting = (async () => {
      try {
        const conn = await amqplib.connect(this.url, { timeout: 3000 });
        conn.on("error", (err) => {
          console.error("RabbitMQ connection error:", err.message);
          this.channel = null;
          this.connection = null;
        });
        conn.on("close", () => {
          this.channel = null;
          this.connection = null;
        });

        const ch = await conn.createConfirmChannel();
        ch.on("error", (err) => {
          console.error("RabbitMQ channel error:", err.message);
          this.channel = null;
        });

        await this.assertTopology(ch);
        this.connection = conn;
        this.channel = ch;
        console.log("RabbitMQ publisher connected and quorum topology asserted");
        return true;
      } catch (err) {
        console.warn("RabbitMQ connection unavailable:", err.message);
        this.channel = null;
        this.connection = null;
        return false;
      } finally {
        this.connecting = null;
      }
    })();

    return this.connecting;
  }

  async assertTopology(ch) {
    const baseArgs = this.queueType === "quorum" ? { "x-queue-type": "quorum" } : {};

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
  }

  async publish(routingKey, payload, { messageId, headers = {} } = {}) {
    const ok = await this.ensureConnected();
    if (!ok || !this.channel) {
      throw new Error("RabbitMQ publisher is not connected");
    }

    const propagatedHeaders = injectTraceHeaders({ ...headers });
    const body = Buffer.from(JSON.stringify(payload), "utf8");

    await new Promise((resolve, reject) => {
      this.channel.publish(
        EXCHANGE_EVENTS,
        routingKey,
        body,
        {
          persistent: true,
          contentType: "application/json",
          messageId: messageId || undefined,
          timestamp: Date.now(),
          headers: propagatedHeaders,
        },
        (err) => (err ? reject(err) : resolve()),
      );
    });
  }

  async close() {
    try {
      if (this.channel) await this.channel.close();
      if (this.connection) await this.connection.close();
    } catch {
      // ignore close errors during shutdown
    } finally {
      this.channel = null;
      this.connection = null;
    }
  }
}
