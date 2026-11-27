# Runbook 03 — RabbitMQ Queue Backlog & Dead-Letter Queue (`reviews.dlq`)

## Trigger Alerts
* `RabbitMQReviewsQueueBacklog` (`reviews.created > 100` for 3m)
* `RabbitMQReviewsConsumerLag` (`consumers == 0`)
* `RabbitMQReviewsDLQNonEmpty` (`reviews.dlq > 0`)

## Triage Steps
1. Inspect queue depths and active consumers:
   ```powershell
   kubectl exec -n store rabbitmq-0 -- rabbitmqctl list_queues name type messages consumers
   ```
2. Check worker health and logs:
   ```powershell
   kubectl get pods -n store -l app.kubernetes.io/name=store-worker
   kubectl logs -n store deploy/store-worker --tail=100
   ```
3. **If backlog is growing (valid traffic spike):**
   * Scale workers immediately (or verify KEDA ScaledObject in `prod`):
     ```powershell
     kubectl scale deployment/store-worker -n store --replicas=3
     ```
   * Verify MongoDB `rs0` Primary write latency in Grafana Tempo.
4. **If messages landed in `reviews.dlq`:**
   * Inspect root cause in Grafana Tempo (`service.name="store-catalog-worker"`, status=`ERROR`) and worker logs (`Invalid review schema` vs `retries-exhausted`).
   * For transient DB outages (fixed): replay messages from `reviews.dlq` back to `store.events` (`reviews.created`) — safe because every message carries a unique `idempotencyKey`!
   * For malformed/poison payloads: archive and purge `reviews.dlq`.
