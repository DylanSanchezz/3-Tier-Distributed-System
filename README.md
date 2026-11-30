# 3-Tier Distributed System — Platform Migration to Kubernetes K3s HA, RabbitMQ, OTel/LGTM, Wazuh & CI/CD (V3)

Sistema distribuido de **3 capas (Presentación, Aplicación y Datos)** evolucionado desde **Docker Compose HA (V2)** hacia una **plataforma Cloud-Native / DevSecOps en Kubernetes K3s de 3 nodos** siguiendo [`PLATFORM-MIGRATION-PLAN.md`](./MIGRATION-STATUS.md) (**Fases 0, 1, 2, 3, 4, 6, 7 y 8 implementadas y validadas en vivo**; *Fase 5 FluxCD omitida por alcance de clase para optimizar memoria RAM*). Docker Compose se conserva intacto como entorno local de desarrollo.

![Diagrama de Arquitectura V2](./ENTREGABLES/1_diagrama_arquitectura/diagrama_arquitectura_3_capas.jpg)

---

## 🚀 Plataforma Migrada — Mapa de Fases ([`MIGRATION-STATUS.md`](./MIGRATION-STATUS.md))

| Fase | Tecnología | Ubicación en el repo | Estado |
|---|---|---|---|
| **Fase 0 — Prerrequisitos** | Imágenes Alpine *non-root + read-only*, API 12-Factor, `/healthz` y `/readyz`, GHCR | [`application/`](./application/), [`web/`](./web/) | ✅ Validada |
| **Fase 1 — IaC** | Terraform / OpenTofu (`network`, `k3s-nodes`, `storage`) + K3s HA 3 nodos (`dev`/`prod`) | [`infra/terraform/`](./infra/terraform/), [`scripts/setup-local-cluster.ps1`](./scripts/setup-local-cluster.ps1) | ✅ Validada |
| **Fase 2 — Kubernetes** | Kustomize (`base`, `dev`, `prod`), Traefik HA DaemonSet, MetalLB VIP, HPAs, PDBs, NetworkPolicies *default-deny*, Operadores BD | [`deploy/base/`](./deploy/base/), [`deploy/overlays/`](./deploy/overlays/), [`deploy/platform/operators/`](./deploy/platform/operators/) | ✅ Validada |
| **Fase 3 — Colas** | RabbitMQ HA 3 nodos (*quorum queues*, DLQ `reviews.dlq`) + microservicio `worker/` + esquemas JSON + KEDA | [`worker/`](./worker/), [`deploy/platform/rabbitmq/`](./deploy/platform/rabbitmq/) | ✅ Validada |
| **Fase 4 — CI/CD** | GitHub Actions (`ci.yml` Trivy/TFLint/Checkov/kubeconform, `release.yml` GHCR+SBOM+Cosign OIDC, `terraform.yml`, Dependabot) | [`.github/workflows/`](./.github/workflows/), [`.github/dependabot.yml`](./.github/dependabot.yml) | ✅ Validada |
| **Fase 5 — GitOps (FluxCD)** | *Omitida intencionalmente por instrucción de clase (ahorro ~500–800 MiB RAM)* | — | ⛔ Omitida |
| **Fase 6 — Observabilidad** | OpenTelemetry (Browser + API + Worker + Collector `k8sattributes`) + Grafana LGTM (Loki/Tempo/Mimir/Grafana) + Nagios externo | [`deploy/platform/observability/`](./deploy/platform/observability/), [`nagios/external-k8s.cfg`](./nagios/external-k8s.cfg) | ✅ Validada |
| **Fase 7 — Seguridad** | Wazuh Manager + 3 Agents DaemonSet + reglas auditoría K3s, `cert-manager` TLS, RBAC mínimo privilegio, Rate Limiting, MongoDB `store_reviews_app`, CIS `kube-bench`, Kyverno/Cosign, SOPS/ESO | [`deploy/platform/wazuh/`](./deploy/platform/wazuh/), [`deploy/platform/cert-manager/`](./deploy/platform/cert-manager/), [`deploy/platform/security/`](./deploy/platform/security/), [`.sops.yaml`](./.sops.yaml) | ✅ Validada |
| **Fase 8 — Cutover y Caos** | Guía Cutover paralelo + pesos DNS, Chaos Mesh + pruebas en vivo (`100%` disponibilidad), Backup/Restore automatizado y 4 Runbooks | [`docs/cutover-and-dns-weights.md`](./docs/cutover-and-dns-weights.md), [`docs/runbooks/`](./docs/runbooks/), [`deploy/platform/chaos/`](./deploy/platform/chaos/), [`deploy/platform/backups/`](./deploy/platform/backups/), [`scripts/`](./scripts/) | ✅ Validada |

---

## ⚡ Despliegue Rápido en Kubernetes (K3s HA 3 nodos — ~4.6 GiB RAM)

```powershell
# 1. Crear clúster K3s HA 3 nodos + construir/importar imágenes
.\scripts\setup-local-cluster.ps1 -Driver k3d -BuildAndImport

# 2. Instalar MetalLB + Traefik HA DaemonSet
.\deploy\platform\operators\install-operators.ps1 -MetalLBOnly

# 3. Instalar cert-manager + certificados TLS
helm upgrade --install cert-manager jetstack/cert-manager --namespace cert-manager --create-namespace --set crds.enabled=true --wait
kubectl apply -f deploy/platform/cert-manager/issuers-and-certs.yaml

# 4. Desplegar aplicación, datos HA, RabbitMQ, Observabilidad (LGTM + OTel), Seguridad y Wazuh
kubectl apply -k deploy/overlays/dev
kubectl apply -k deploy/platform/wazuh

# 5. Validar Backup/Restore y Chaos Engineering en vivo
.\scripts\k8s-backup-restore.ps1
.\scripts\k8s-chaos-test.ps1
```

* **Storefront HTTP:** `http://localhost:8081/` · **HTTPS (cert-manager TLS):** `https://localhost:8443/`
* **Grafana LGTM (Dashboard `store-red-slo` + Tempo + Loki + Prometheus):** `http://localhost:8081/grafana/`
* 📸 **Evidencias reales en vivo (Screenshots Chrome + Terminal + Caos + RAM):** [`ENTREGABLES/8_evidencias_migracion_k8s/EVIDENCIAS_PLATFORM_MIGRATION.md`](./ENTREGABLES/8_evidencias_migracion_k8s/EVIDENCIAS_PLATFORM_MIGRATION.md)

---

## 📄 Documentación Anterior (V2 Docker Compose HA)

* ✅ **[ToDo.md](./ToDo.md)**: Checklist de mejoras arquitectónicas completadas (**MongoDB Replica Set `2.1`**, **Redis HA + Disposable Cache `2.2` y `2.3`**, y **Enrutamiento Cluster-Aware de Galera `3.1–3.4`**).
* 🧪 **[REPORTE_TEST_PLAN_1_AL_5.md](./ENTREGABLES/7_test_plan_completo/REPORTE_TEST_PLAN_1_AL_5.md)**: Evidencia y resultados reales medidos de los **puntos 1 al 5** de [`TEST-PLAN.md`](./TEST-PLAN.md) (*Baseline, Performance `ab`/`Siege`/`JMeter`, HA Failover, Chaos Engineering y Observabilidad*).
* 📘 **[README_TAREA_995.md](./ENTREGABLES/2_documentacion_markdown/README_TAREA_995.md)**: Documentación general del entregable, desglose de topología por capa y justificación técnica de diseño.
* ⚙️ **[EXPLICACION_IAC.md](./ENTREGABLES/3_archivos_iac_config/EXPLICACION_IAC.md)**: Detalle técnico de la Infraestructura como Código (IaC), redes aisladas, *connection pools* y orquestación.

---

## 📂 Estructura de Entregables por Carpeta ([`ENTREGABLES/`](./ENTREGABLES/))

1. 📁 **[1_diagrama_arquitectura](./ENTREGABLES/1_diagrama_arquitectura/)**: Diagrama de arquitectura V2 en formato `.jpg` (`2100x1420`) y código fuente Mermaid para Lucidchart.
2. 📁 **[2_documentacion_markdown](./ENTREGABLES/2_documentacion_markdown/)**: Documentación técnica completa del sistema distribuido (`README_TAREA_995.md`).
3. 📁 **[3_archivos_iac_config](./ENTREGABLES/3_archivos_iac_config/)**: Copia consolidada de manifiestos `docker-compose.yml`, `.env.example`, `haproxy/database-lb.cfg`, `keepalived/`, `nagios/` y `application/`.
4. 📁 **[4_poc_load_testing](./ENTREGABLES/4_poc_load_testing/)**: Pruebas de rendimiento (`Smoke`, `Load`, `Stress`, `Spike`, comparativa Con/Sin Caché Redis y capacidad por capa) con ApacheBench (`ab`) y Siege.
5. 📁 **[5_poc_simple_failover](./ENTREGABLES/5_poc_simple_failover/)**: Pruebas de conmutación automática en VIPs Keepalived, caída de `galera1`, caída de `redis-master` (y apagado total de Redis) y elección primaria en MongoDB `rs0` al caer `mongo1`.
6. 📁 **[6_poc_chaos_monkey](./ENTREGABLES/6_poc_chaos_monkey/)**: Experimentos de Ingeniería del Caos (falla compuesta de 9 contenedores simultáneos bajo carga + recuperación total en frío + script `chaos-monkey-aleatorio.ps1`).
7. 📁 **[7_test_plan_completo](./ENTREGABLES/7_test_plan_completo/)**: Reporte maestro de los puntos 1 al 5 del `TEST-PLAN.md` y archivo ejecutable de Apache JMeter (`test-plan-tarea995.jmx`).
8. 📁 **[8_evidencias_migracion_k8s](./ENTREGABLES/8_evidencias_migracion_k8s/)**: Capturas reales en Chrome (Storefront HTTP/HTTPS TLS, Reseña asíncrona RabbitMQ `HTTP 202`, Grafana LGTM Dashboard, Traza distribuida Tempo y GitHub Actions) + salidas reales de terminal en [`EVIDENCIAS_PLATFORM_MIGRATION.md`](./ENTREGABLES/8_evidencias_migracion_k8s/EVIDENCIAS_PLATFORM_MIGRATION.md).

---

## 🚀 Ejecución Rápida en Local

1. Copiar variables de entorno:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Construir y levantar los 25 contenedores:
   ```powershell
   docker compose up --build -d
   ```
3. Accesos en el navegador:
   * **Tienda Principal (VIP Presentación):** `http://localhost` *(Ruta directa backup: `http://localhost:8080`)*
   * **Health & Routing JSON:** `http://localhost/api/health`
   * **Tablero en Vivo HAProxy DB & Redis (`database-lb`):** `http://localhost:8404/stats`
   * **Nagios Core (19 Hosts / 19 Services, Hard State <= 1 min):** `http://localhost:8088/nagios` *(usuario: `nagiosadmin` / pass en `.env`)*

---

## 🛠️ Stack Tecnológico
* **Balanceo de Carga y Alta Disponibilidad:** HAProxy 3.2 + Keepalived (VRRP Unicast VIPs `172.30.0.250` y `172.31.0.250`) + `database-lb` Cluster-Aware Proxy
* **Capa de Presentación y Aplicación:** 3 Nodos Web (Nginx Alpine) + 3 Nodos API (Node.js 22 con `readPool` `:3307` y `writePool` `:3306` acotados)
* **Capa de Datos sin SPOF:** MariaDB Galera Cluster 11.4 (3 nodos), MongoDB 8 Replica Set `rs0` (3 nodos), Redis 7 Master-Replica + Sentinel HA
* **Observabilidad y Pruebas:** Nagios Core 4.5, HAProxy Stats UI, ApacheBench (`ab`), Siege, Apache JMeter y Chaos Monkey
