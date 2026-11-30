# Evidencias Reales en Vivo — Platform Migration Plan (V3)

Reporte de evidencias visuales (capturas reales en Google Chrome) y salidas reales de terminal del clúster **Kubernetes K3s HA (3 nodos)** ejecutando todas las fases del `PLATFORM-MIGRATION-PLAN.md` acordadas en clase (**Fases 0, 1, 2, 3, 4, 6, 7 y 8**; *Fase 5 FluxCD omitida por consumo de RAM*).

---

## 1. Storefront en Kubernetes (HTTP `:8081`) + API Explorer + Reseña Asíncrona vía RabbitMQ (`HTTP 202`)

Evidencia en vivo de:
* **Fase 0 & 2:** Storefront servida por pods `store-web` (Nginx *non-root*) detrás de **Traefik HA Ingress** + **MetalLB VIP `172.20.255.200`**.
* **API Explorer (`GET /health — HTTP 200`):** muestra `version: 2.1.0`, `otelEnabled: true`, `asyncReviews: true` y el ruteo cluster-aware a `mariadb-galera-1`.
* **Fase 3 (Colas RabbitMQ + `worker/`):** envío real de reseña de `Dylan Sanchez` (5/5) respondiendo **`HTTP 202 (queued)`** hacia `rabbitmq (reviews.created)`, consumida por el `worker` y persistida en **MongoDB Replica Set `rs0`** (visible inmediatamente en la lista *Recent product reviews*).
* **Fase 6 (OpenTelemetry):** enlaces interactivos `OTel trace ...` con tiempos de cliente y API.

![Storefront HTTP, API Explorer y reseña asíncrona vía RabbitMQ](./screenshots/01_storefront_http_async_review.png)

---

## 2. Storefront en HTTPS TLS (`https://localhost:8443/`) gestionado por `cert-manager`

Evidencia en vivo de la **Fase 7 (TLS en Ingress)**:
* Certificado X.509 real (`CN=store.local`, emitido por la CA interna `distributed-store-root-ca` de `cert-manager`, `READY: True`) terminado en Traefik (`:443` → host `:8443`).
* En la captura también se observa un **Cache Hit en Redis HA** (`client 67.4ms / api 5.97ms → redis-ha → cache hit`) y lectura de reseñas desde el secundario **`mongodb-2.mongodb-headless`**.

![Storefront HTTPS TLS con cert-manager y Redis cache hit](./screenshots/02_storefront_https_tls.png)

---

## 3. Observabilidad — Dashboard Grafana LGTM (`store-red-slo`)

Evidencia en vivo de la **Fase 6 (OpenTelemetry + Stack Grafana LGTM)**:
* Stack optimizado (`grafana/otel-lgtm` corriendo **Loki + Grafana + Tempo + Prometheus/Mimir** en **~250 MiB RAM**) + **OTel Collector Gateway** con procesador `k8sattributes` (**~61 MiB RAM**).
* Muestra en tiempo real: **Cache Hit Rate (%)**, **Async Reviews Queued / Processed (`Queued 2 / Persisted 2`)**, y la serie temporal de **Redis Cache Hits vs Misses & Worker Warm-ups**.

![Dashboard Grafana LGTM RED Metrics, Cache y RabbitMQ](./screenshots/03_grafana_dashboard_store_red_slo.png)

---

## 4. Trazabilidad Distribuida de Extremo a Extremo en Grafana Tempo

Evidencia en vivo de la **propagación de contexto W3C (`traceparent`) a través de RabbitMQ**:
* Una sola traza distribuida (`61b0cd37c2e4ac8a9726d049a56b2a3`, duración total **`301.34 ms`**) conecta dos microservicios distintos a través de los headers AMQP de RabbitMQ:
  1. **`store-catalog-api`**: `POST /products/ST-001/reviews` (`HTTP 202`, `117.88 ms`)
  2. **`store-catalog-worker`**: `consume reviews.created` (`176.34 ms`, persistencia idempotente en MongoDB `rs0`)

![Traza distribuida multi-servicio en Grafana Tempo a través de RabbitMQ](./screenshots/04_grafana_tempo_distributed_trace.png)

---

## 5. CI/CD Automatizado en GitHub Actions (Fase 4)

Evidencia real en `https://github.com/DylanSanchezz/3-Tier-Distributed-System/actions` mostrando los 4 workflows activos y ejecuciones exitosas en `main`:
* **CI — Lint, Test, Security Scan & Manifest Validation** (`ci.yml`: unit tests API/Worker, Trivy SARIF, `terraform fmt/validate/tflint/checkov`, `kubeconform -strict`)
* **Release — Build, Sign (Cosign OIDC), SBOM & Push to GHCR** (`release.yml`)
* **Terraform — Plan on PR & Gated Apply on main** (`terraform.yml`)
* **Dependabot Updates** (`.github/dependabot.yml`)

![GitHub Actions CI/CD Workflows en repositorio oficial](./screenshots/05_github_actions_cicd.png)

---

## 6. Evidencias de Terminal en Vivo (K3s HA, Seguridad, Backup/Restore, Caos y RAM)

El volcado completo en vivo se encuentra en [`evidencia-terminal-en-vivo.txt`](./evidencia-terminal-en-vivo.txt). Resumen de resultados medidos:

### Clúster K3s HA (3 nodos con `etcd` embebido) + Traefik + MetalLB + HPAs + NetworkPolicies
```text
NAME                         STATUS   ROLES                       VERSION        INTERNAL-IP
k3d-store-k3s-dev-server-0   Ready    control-plane,etcd,master   v1.31.6+k3s1   172.20.0.3
k3d-store-k3s-dev-server-1   Ready    control-plane,etcd,master   v1.31.6+k3s1   172.20.0.4
k3d-store-k3s-dev-server-2   Ready    control-plane,etcd,master   v1.31.6+k3s1   172.20.0.5

ingress.networking.k8s.io/store-ingress   traefik   *   172.20.255.200   80, 443
```
* **HPAs activos:** `store-api` (2–6), `store-web` (2–5), `store-worker` (1–4).
* **9 `NetworkPolicies`** con `default-deny-all`: prueba en vivo desde `store-web → mariadb-proxy:3306` resultó en **`BLOCKED_BY_NETPOL_AS_EXPECTED`**.

### Seguridad (Fase 7): `cert-manager`, Wazuh Agents, CIS `kube-bench` y MongoDB mínimo privilegio
* **Certificados `cert-manager`:** 6/6 en estado **`READY: True`** (`store-root-ca`, `store-ingress-tls`, `wazuh-admin-cert`, `wazuh-dashboard-cert`, `wazuh-indexer-cert`, `wazuh-manager-cert`).
* **Cabeceras de seguridad en HTTPS (`:8443`):** `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
* **Wazuh Manager + 3 Agents DaemonSet (`agent_control -l`):** los 3 nodos `k3d-store-k3s-dev-server-0`, `server-1` y `server-2` registrados con reglas de auditoría K3s (`/var/ossec/etc/rules/k3s_audit_rules.xml`).
* **CIS Benchmark (`kube-bench` K3s 1.7):** `39 PASS / 23 FAIL / 54 WARN / 15 INFO`.
* **MongoDB usuario mínimo privilegio (`store_reviews_app`):** lectura en `store_reviews` → `READ_OK: 4`; acceso a `admin.system.users` → **`ADMIN_DENIED: Unauthorized`**.

### Validación Fase 8: Backup/Restore + Chaos Engineering en Kubernetes
* **Backup & Restore (`scripts/k8s-backup-restore.ps1`):**
  * MariaDB Galera: dump `7,306 bytes` → restaurado en BD aislada con **12/12 productos**.
  * MongoDB `rs0`: `mongodump` + `mongorestore` → **4/4 reseñas restauradas**.
  * RabbitMQ: exportación JSON `3,836 bytes` (**2 exchanges, 4 quorum queues, 4 bindings**).
* **Chaos Engineering bajo tráfico continuo (`scripts/k8s-chaos-test.ps1`):**

| Escenario de fallo inyectado | Éxitos / Total | Disponibilidad (SLO ≥ 99.5%) | Latencia p95 (SLO < 250 ms) |
|---|---:|---:|---:|
| Kill pod `store-api` | 20 / 20 | **100%** | **235 ms** |
| Kill nodo `mariadb-galera-2` | 20 / 20 | **100%** | **50 ms** |
| Kill nodo quorum `rabbitmq-2` | 20 / 20 | **100%** | **155 ms** |

### Consumo Real de RAM Medido (Justificación de Optimización)
* Equipo local: **15.44 GiB RAM física** (**7.48 GiB** asignados a Docker Desktop).
* Stack sin optimizar: **~13 – 17 GiB** *(siendo **Wazuh Indexer OpenSearch JVM + Dashboard** el más pesado con ~1.8–3.5 GiB, seguido por 3 VMs K3s con 4–6 GiB y LGTM distribuido con 2–2.8 GiB)*.
* Stack optimizado corriendo completo en vivo: **~4.59 – 4.98 GiB / 7.48 GiB** (~2.5–2.9 GiB libres), manteniendo `wazuh-indexer` y `wazuh-dashboard` en `replicas: 0` en el perfil `dev` (escalables con 1 comando en hosts ≥ 12 GiB).
