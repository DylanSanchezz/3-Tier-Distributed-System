import { context, metrics, propagation, trace, SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";
import { MySQL2Instrumentation } from "@opentelemetry/instrumentation-mysql2";
import { MongoDBInstrumentation } from "@opentelemetry/instrumentation-mongodb";
import { RedisInstrumentation } from "@opentelemetry/instrumentation-redis";
import { AmqplibInstrumentation } from "@opentelemetry/instrumentation-amqplib";

let sdk = null;

export const initWorkerTelemetry = (serviceName = process.env.OTEL_SERVICE_NAME || "store-catalog-worker") => {
  const enabled = (process.env.OTEL_ENABLED || "false").toLowerCase() === "true";
  if (!enabled || sdk) return null;

  const endpoint = (process.env.OTEL_EXPORTER_OTLP_ENDPOINT || "http://otel-collector.observability.svc.cluster.local:4318").replace(/\/$/, "");
  sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: serviceName,
      [ATTR_SERVICE_VERSION]: process.env.APP_VERSION || "2.1.0",
      "deployment.environment": process.env.DEPLOY_ENV || "dev",
      "service.instance.id": process.env.POD_NAME || process.env.HOSTNAME || "worker-local",
    }),
    traceExporter: new OTLPTraceExporter({ url: `${endpoint}/v1/traces`, timeoutMillis: 4000 }),
    metricReader: new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({ url: `${endpoint}/v1/metrics`, timeoutMillis: 4000 }),
      exportIntervalMillis: Number(process.env.OTEL_METRIC_EXPORT_INTERVAL_MS || 15000),
    }),
    instrumentations: [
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
    console.warn("Worker OTel startup warning:", err.message);
  }
  return sdk;
};

export const shutdownWorkerTelemetry = async () => {
  if (!sdk) return;
  await sdk.shutdown().catch(() => {});
  sdk = null;
};

export const createWorkerMetrics = () => {
  const meter = metrics.getMeter("store-catalog-worker");
  return {
    processed: meter.createCounter("store_worker_messages_processed_total", {
      description: "Messages processed by queue and status",
    }),
    dlqRouted: meter.createCounter("store_worker_dlq_total", {
      description: "Messages routed to Dead Letter Queue",
    }),
    cacheRefreshes: meter.createCounter("store_worker_cache_refreshes_total", {
      description: "Cache warm-up refreshes completed by single-flight worker",
    }),
  };
};

export const withExtractedTrace = async (spanName, headers, attributes, fn) => {
  const parentCtx = propagation.extract(context.active(), headers || {});
  const tracer = trace.getTracer("store-catalog-worker");
  return context.with(parentCtx, () =>
    tracer.startActiveSpan(spanName, { kind: SpanKind.CONSUMER, attributes }, async (span) => {
      try {
        const res = await fn(span);
        span.setStatus({ code: SpanStatusCode.OK });
        return res;
      } catch (err) {
        span.recordException(err);
        span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
        throw err;
      } finally {
        span.end();
      }
    }),
  );
};
