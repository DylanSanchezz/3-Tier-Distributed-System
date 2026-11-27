# Runbook 01 — Deploy & Rollback (Kustomize / CI)

## Standard Deployment
1. Validate manifests before applying:
   ```powershell
   kubectl kustomize deploy/overlays/dev | kubeconform -strict -ignore-missing-schemas -summary
   ```
2. Apply changes:
   ```powershell
   kubectl apply -k deploy/overlays/dev
   kubectl rollout status deployment/store-api deployment/store-web deployment/store-worker -n store --timeout=180s
   ```
3. Verify health & SLOs:
   * `GET /api/readyz` returns `HTTP 200` with `mariadbRead/Write`, `mongodb`, `redis`, `rabbitmq` = `ok`.
   * Check Grafana dashboard `store-red-slo` (`/grafana/`) for 5xx rate and p95 latency < 250 ms.

## Fast Rollback (< 30 seconds)
* **Immediate Kubernetes rollback:**
  ```powershell
  kubectl rollout undo deployment/store-api -n store
  kubectl rollout undo deployment/store-web -n store
  kubectl rollout undo deployment/store-worker -n store
  ```
* **Git-backed rollback:**
  ```powershell
  git revert <bad-commit-sha>
  kubectl apply -k deploy/overlays/dev
  ```
