/**
 * Phase 6 — Browser OpenTelemetry W3C Trace Context + OTLP/HTTP span exporter
 * Replaces static header-only tracing with real distributed traces (traceparent),
 * client-side span timings, and direct links to Grafana Tempo.
 */

const randomHex = (bytes) => {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
};

const exportBrowserSpan = ({ traceId, spanId, name, method, url, statusCode, startNs, endNs }) => {
  const payload = {
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: "service.name", value: { stringValue: "store-web-browser" } },
            { key: "service.version", value: { stringValue: "2.1.0" } },
          ],
        },
        scopeSpans: [
          {
            scope: { name: "store-browser-tracer", version: "1.0.0" },
            spans: [
              {
                traceId,
                spanId,
                name,
                kind: 3, // SPAN_KIND_CLIENT
                startTimeUnixNano: String(startNs),
                endTimeUnixNano: String(endNs),
                attributes: [
                  { key: "http.request.method", value: { stringValue: method } },
                  { key: "url.path", value: { stringValue: url } },
                  { key: "http.response.status_code", value: { intValue: String(statusCode || 0) } },
                ],
                status: { code: statusCode >= 500 || statusCode === 0 ? 2 : 1 },
              },
            ],
          },
        ],
      },
    ],
  };

  // Non-blocking best-effort OTLP/HTTP export (gracefully ignored in bare Compose without collector)
  fetch("/otel/v1/traces", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {});
};

const tracedFetch = async (url, options = {}) => {
  const method = (options.method || "GET").toUpperCase();
  const traceId = randomHex(16);
  const spanId = randomHex(8);
  const traceparent = `00-${traceId}-${spanId}-01`;
  const startWallMs = Date.now();
  const startPerf = performance.now();

  const headers = new Headers(options.headers || {});
  headers.set("traceparent", traceparent);

  let statusCode = 0;
  try {
    const response = await fetch(url, { ...options, headers });
    statusCode = response.status;
    const durationMs = Number((performance.now() - startPerf).toFixed(1));
    const endWallMs = startWallMs + Math.round(durationMs);

    exportBrowserSpan({
      traceId,
      spanId,
      name: `${method} ${url}`,
      method,
      url,
      statusCode,
      startNs: BigInt(startWallMs) * 1_000_000n,
      endNs: BigInt(endWallMs) * 1_000_000n,
    });

    return {
      response,
      traceMeta: {
        traceId: response.headers.get("X-Trace-Id") || traceId,
        durationMs,
        serverMs: response.headers.get("X-Response-Time-Ms"),
        pipeline: response.headers.get("X-Request-Trace"),
      },
    };
  } catch (error) {
    const durationMs = Number((performance.now() - startPerf).toFixed(1));
    exportBrowserSpan({
      traceId,
      spanId,
      name: `${method} ${url}`,
      method,
      url,
      statusCode: 0,
      startNs: BigInt(startWallMs) * 1_000_000n,
      endNs: BigInt(startWallMs + Math.round(durationMs)) * 1_000_000n,
    });
    throw error;
  }
};

const renderTrace = (listId, traceMeta) => {
  const list = document.getElementById(listId);
  if (!list) return;
  list.replaceChildren();

  if (!traceMeta) {
    const item = document.createElement("li");
    item.textContent = "Trace not available";
    list.appendChild(item);
    return;
  }

  const otelBadge = document.createElement("li");
  const timing = traceMeta.serverMs
    ? `client ${traceMeta.durationMs}ms / api ${traceMeta.serverMs}ms`
    : `${traceMeta.durationMs}ms`;
  const link = document.createElement("a");
  link.href = `/grafana/explore?left=%7B%22datasource%22:%22tempo%22,%22queries%22:%5B%7B%22query%22:%22${traceMeta.traceId}%22,%22queryType%22:%22traceql%22%7D%5D%7D`;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = `OTel trace ${traceMeta.traceId.slice(0, 12)}… (${timing})`;
  otelBadge.appendChild(link);
  list.appendChild(otelBadge);

  const steps = traceMeta.pipeline?.split(" -> ").filter(Boolean) ?? [];
  for (const step of steps) {
    const item = document.createElement("li");
    item.textContent = step;
    list.appendChild(item);
  }
};

const loadProducts = async () => {
  const status = document.getElementById("status");
  const list = document.getElementById("products");
  try {
    const { response, traceMeta } = await tracedFetch("/api/products/cheapest");
    renderTrace("products-trace", traceMeta);
    if (!response.ok) throw new Error("The catalog API is unavailable.");
    const products = await response.json();
    status.textContent = "";
    list.replaceChildren();
    for (const product of products) {
      const item = document.createElement("li");
      item.textContent = `${product.name} — $${Number(product.price).toFixed(2)}`;
      list.appendChild(item);
    }
  } catch (error) {
    status.textContent = error.message;
  }
};

const loadReviews = async () => {
  const status = document.getElementById("reviews-status");
  const list = document.getElementById("reviews");
  try {
    const { response, traceMeta } = await tracedFetch("/api/products/ST-001/reviews");
    renderTrace("reviews-trace", traceMeta);
    if (!response.ok) throw new Error("The reviews API is unavailable.");
    const { reviews } = await response.json();
    status.textContent = reviews.length === 0 ? "No reviews yet." : "";
    list.replaceChildren();
    for (const review of reviews) {
      const item = document.createElement("li");
      item.textContent = `${review.reviewer} — ${review.rating}/5: ${review.comment}`;
      list.appendChild(item);
    }
  } catch (error) {
    status.textContent = error.message;
  }
};

const queryEndpoint = async (path, method = "GET") => {
  const status = document.getElementById("api-result-status");
  const result = document.getElementById("api-result");
  status.textContent = "Request in progress...";
  result.textContent = "";
  try {
    const { response, traceMeta } = await tracedFetch(`/api${path}`, { method });
    renderTrace("api-trace", traceMeta);
    const payload = await response.json();
    result.textContent = JSON.stringify(payload, null, 2);
    status.textContent = `${method} ${path} — HTTP ${response.status}`;
  } catch (error) {
    renderTrace("api-trace", null);
    status.textContent = error.message;
  }
};

document.getElementById("query-api")?.addEventListener("click", () => {
  void queryEndpoint(document.getElementById("api-endpoint").value);
});

document.getElementById("clear-cache")?.addEventListener("click", () => {
  void queryEndpoint("/cache/clear", "POST");
});

document.getElementById("review-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.getElementById("review-submit-status");
  const reviewer = document.getElementById("reviewer-input").value.trim();
  const rating = Number(document.getElementById("rating-input").value);
  const comment = document.getElementById("comment-input").value.trim();
  status.textContent = "Publishing review...";
  try {
    const { response, traceMeta } = await tracedFetch("/api/products/ST-001/reviews", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reviewer, rating, comment }),
    });
    renderTrace("api-trace", traceMeta);
    const payload = await response.json();
    status.textContent = `HTTP ${response.status} (${payload.status || "saved"}) — trace ${traceMeta.traceId.slice(0, 12)}`;
    if (response.ok) {
      document.getElementById("comment-input").value = "";
      setTimeout(() => void loadReviews(), 800);
    }
  } catch (error) {
    status.textContent = error.message;
  }
});

void Promise.all([loadProducts(), loadReviews()]);
