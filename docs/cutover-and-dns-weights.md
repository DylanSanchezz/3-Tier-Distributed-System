# Phase 8 — Cutover Strategy (Parallel Compose → K3s Traffic Shift & Decommissioning)

## 1. Parallel Operation Architecture
Because the K3s cluster (`172.32.0.0/24` / `store-k3s-dev-net` on host ports `:8081` & `:8443`) uses completely non-overlapping CIDRs and ports compared to Docker Compose (`172.30.0.0/24`, `172.31.0.0/24` on `:80`), both environments run safely in parallel during validation.

## 2. Gradual Traffic Shift via DNS Weights / Canary Ingress
Shift production traffic incrementally while monitoring Grafana (`store-red-slo` dashboard) and external Nagios (`nagios/external-k8s.cfg`):

| Stage | Compose Weight | K3s Weight | Verification Gate (30 min hold) |
|---|---:|---:|---|
| **Stage 0 (Shadow)** | 100% | 0% | Run smoke, chaos (`scripts/k8s-chaos-test.ps1`), and backup/restore tests |
| **Stage 1 (Canary)** | 90% | 10% | Verify 0 `5xx` errors, p95 < 250 ms, `reviews.dlq == 0`, Wazuh alerts clean |
| **Stage 2 (Half)** | 50% | 50% | Verify HPA scaling, Galera `wsrep_cluster_size == 3`, RabbitMQ consumer lag == 0 |
| **Stage 3 (Cutover)** | 0% | 100% | Freeze Compose writes, sync final reviews/catalog dump if needed, verify SLOs 24h |

Example weighted DNS record (Route53 / Cloudflare / ExternalDNS):
```text
store.example.com.  60  IN  A  <compose-legacy-ip>   ; weight=0   (decommissioned)
store.example.com.  60  IN  A  <k3s-metallb-vip>     ; weight=100 (active production)
```

## 3. Decommissioning Legacy HAProxy & Keepalived Containers
Once Stage 3 holds error-free for 24 hours:
1. Keep `docker-compose.yml` in Git strictly for local developer onboarding (`docker compose up`).
2. Stop and remove legacy production HAProxy/Keepalived containers from the host:
   ```powershell
   docker compose stop presentation-entry presentation-lb-master presentation-lb-backup presentation-keepalived-master presentation-keepalived-backup application-lb-master application-lb-backup application-keepalived-master application-keepalived-backup
   ```
3. Confirm external Nagios checks ([`nagios/external-k8s.cfg`](../nagios/external-k8s.cfg)) target only the K3s Ingress VIP + TLS endpoint (`:443`) and K8s API (`:6443`).
