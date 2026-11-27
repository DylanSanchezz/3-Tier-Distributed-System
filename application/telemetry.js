/**
 * Phase 6 — OpenTelemetry instrumentation for Node.js (API & Worker).
 * Uses lightweight targeted instrumentations (HTTP, MySQL2, MongoDB, Redis, AMQP)
 * to minimize container image size and pod RAM overhead.
 * Gracefully no-ops when OTEL_ENABLED=false (e.g. unit tests or bare Compose).
 */
import { context, metrics, propagation, trace, SpanStatusCode } from "@opentelemetry/api";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { MySQL2Instrumentation } from "@opentelemetry/instrumentation-mysql2";
import { MongoDBInstrumentation } from "@opentelemetry/instrumentation-mongodb";
import { RedisInstrumentation } from "@opentelemetry/instrumentation-redis";
import { AmqplibInstrumentation } from "@opentelemetry/instrumentation-amqplib";

let sdk = null;

export const initTelemetry = (serviceName = process.env.OTEL_SERVICE_NAME || "store-catalog-api") => {
  const enabled = (process.env.OTEL_ENABLED || "false").toLowerCase() === "true";
  if (!enabled || sdk) {
    return null;
  }

  const endpoint = (process.env.OTEL_EXPORTER_OTLP_ENDPOINT || "http://otel-collector.observability.svc.cluster.local:4318").replace(/\/$/, "");
  const serviceVersion = process.env.APP_VERSION || "2.0.0";

  sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: serviceName,
      [ATTR_SERVICE_VERSION]: serviceVersion,
      "deployment.environment": process.env.DEPLOY_ENV || "dev",
      "service.instance.id": process.env.POD_NAME || process.env.APPLICATION_NODE || process.env.HOSTNAME || "local",
    }),
    traceExporter: new OTLPTraceExporter({
      url: `${endpoint}/v1/traces`,
      timeoutMillis: 4000,
    }),
    metricReader: new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({
        url: `${endpoint}/v1/metrics`,
        timeoutMillis: 4000,
      }),
      exportIntervalMillis: Number(process.env.OTEL_METRIC_EXPORT_INTERVAL_MS || 15000),
    }),
    instrumentations: [
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (req) => req.url === "/healthz" || req.url === "/readyz",
      }),
      new MySQL2Instrumentation(),
      new MongoDBInstrumentation(),
      new RedisInstrumentation(),
      new AmqplibInstrumentation(),
    ],
  });

  try {
    sdk.start();
    console.log(`OpenTelemetry enabled for ${serviceName} -> ${endpoint}`);
  } catch (err) {
    console.warn("OpenTelemetry initialization warning:", err.message);
  }

  return sdk;
};

export const shutdownTelemetry = async () => {
  if (!sdk) return;
  await sdk.shutdown().catch((err) => console.warn("OTel shutdown warning:", err.message));
  sdk = null;
};

export const createStoreMetrics = (meterName = "store-catalog-api") => {
  const meter = metrics.getMeter(meterName);
  return {
    cacheHits: meter.createCounter("store_cache_hits_total", {
      description: "Total Redis catalog cache hits",
    }),
    cacheMisses: meter.createCounter("store_cache_misses_total", {
      description: "Total Redis catalog cache misses",
    }),
    reviewsQueued: meter.createCounter("store_reviews_queued_total", {
      description: "Total review writes published asynchronously to RabbitMQ",
    }),
    reviewsDirect: meter.createCounter("store_reviews_direct_total", {
      description: "Total review writes persisted synchronously to MongoDB",
    }),
    httpDurationMs: meter.createHistogram("store_http_request_duration_ms", {
      description: "HTTP request duration in milliseconds",
      unit: "ms",
    }),
  };
};

export const injectTraceHeaders = (carrier = {}) => {
  propagation.inject(context.active(), carrier);
  return carrier;
};

export const getActiveTraceId = () => {
  const span = trace.getSpan(context.active());
  return span ? span.spanContext().traceId : null;
};

export { context, propagation, trace, SpanStatusCode };
