# Estado de Implementación — `PLATFORM-MIGRATION-PLAN.md`

> **Alcance acordado en clase:** Se implementan todas las fases del plan **excepto la Fase 5 (FluxCD / GitOps)**, omitida intencionalmente para ahorrar memoria RAM en equipos locales. Todo el stack está optimizado para bajo consumo de memoria sin sacrificar la arquitectura distribuida de producción.

## Registro de imágenes (GHCR)

* **Registry:** `ghcr.io/dylansanchezz/3-tier-distributed-system`
* **Imágenes:**
  * `ghcr.io/dylansanchezz/3-tier-distributed-system/web`
  * `ghcr.io/dylansanchezz/3-tier-distributed-system/api`
  * `ghcr.io/dylansanchezz/3-tier-distributed-system/worker` *(Fase 3)*
* **Etiquetado:** `sha-<commit-corto>` (inmutable) + `v<semver>` (ej. `v2.0.0`).

## Avance por bloques (de 2 en 2 fases)

| Bloque | Fases | Estado | Resumen de optimización |
|---|---|---|---|
| **Bloque 1** | **Fase 0** (Prerrequisitos 12-factor + imágenes) + **Fase 1** (IaC Terraform K3s 3 nodos) | ✅ Implementado | Imágenes Alpine non-root (`NODE_OPTIONS=--max-old-space-size=128`), K3s HA 3 nodos vía `k3d` (~750 MB–1 GB RAM total vs ~5 GB en VMs), `docker-compose.yml` intacto |
| **Bloque 2** | **Fase 2** (Workloads K8s + Operadores/Datos optimizados + MetalLB + NetworkPolicies) + **Fase 4** (CI/CD GitHub Actions) | ✅ Implementado y probado | 14 pods HA + Traefik DaemonSet x3 + MetalLB (sin FRR/BGP) + NetworkPolicies default-deny → **3.94 GiB / 7.48 GiB** totales (~3.54 GiB libres) |
| **Bloque 3** | **Fase 6** (OpenTelemetry + Grafana LGTM + Nagios externo) + **Fase 3** (RabbitMQ HA x3 + `worker/`) | ✅ Implementado y probado | `grafana/otel-lgtm` (288 MiB) + OTel Collector (34 MiB) + RabbitMQ HA x3 (+S 2:2, 466 MiB) + `worker` (68 MiB) → **4.65 GiB / 7.48 GiB** totales (~2.83 GiB libres) |
| **Bloque 4** | **Fase 7** (Wazuh + cert-manager TLS + RBAC/RateLimit/Mongo mínimo privilegio/CIS/Kyverno) + **Fase 8** (Cutover, Chaos K8s, Backup/Restore y Runbooks) | ✅ Implementado y probado | `cert-manager` (59 MiB) + `wazuh-manager` (284 MiB) + 3 `wazuh-agent` (64 MiB); HTTPS TLS `:8443`, CIS `kube-bench`, Backup/Restore 3/3 y Chaos 100% disponibilidad (`p95 ≤ 235 ms`) |
| *(Omitida)* | **Fase 5** (FluxCD / GitOps) | ⛔ Omitida por clase | Ahorra ~500–800 MB RAM de controladores Flux; despliegue vía `kubectl apply -k` / GitHub Actions |

## 📊 Ranking real de consumo de RAM por fase (medido en este equipo)

| Puesto | Fase / Componente | Sin optimizar (stock) | Optimizado (este repo) |
|---|---|---:|---:|
| **1.º (Más RAM)** | **Fase 7 — Wazuh completo** *(Indexer OpenSearch JVM + Dashboard + Manager + 3 Agents)* | ~3.0 – 3.5 GiB | **~348 MiB activos** *(Manager + 3 Agents; Indexer+Dashboard ~1.8 GiB en `replicas: 0` para hosts ≤8 GiB)* |
| **2.º** | **Fase 1 — Clúster K3s HA (3 nodos + etcd + Traefik + MetalLB)** | ~4.0 – 6.0 GiB *(3 VMs)* | **~1.49 GiB** *(`k3d` kernel compartido + MetalLB sin FRR/BGP)* |
| **3.º** | **Fase 2 — Capa de Datos HA (Galera x3, Mongo `rs0` x3, Redis HA, Proxy) + Web/API** | ~2.5 – 3.0 GiB *(4 Operadores)* | **~1.25 GiB** *(StatefulSets tunados + probes `tcpSocket` + `nbthread 2`)* |
| **4.º** | **Fase 3 — RabbitMQ HA (3 nodos Quorum) + `worker/`** | ~850 – 950 MiB | **~480 MiB** *(Erlang `+S 2:2 +SDio 2`)* |
| **5.º** | **Fase 6 — Observabilidad (OpenTelemetry + Grafana LGTM)** | ~2.0 – 2.8 GiB *(LGTM distribuido)* | **~252 – 322 MiB** *(`grafana/otel-lgtm` all-in-one + `memory_limiter`)* |
| **6.º** | **Fase 7 — `cert-manager` TLS PKI** | ~180 MiB | **~59 MiB** |
| **7.º** | **Fases 0, 4 y 8** *(Imágenes, GitHub Actions, Scripts Chaos/Backup/Runbooks)* | 0 MiB permanentes | **0 MiB permanentes** |

> **Total del stack completo corriendo a la vez en tu PC (7.48 GiB en Docker Desktop):** **~4.59 GiB / 7.48 GiB** (~2.89 GiB libres) frente a los **~13–17 GiB** que consumiría la implementación sin optimizar.

## Verificación del Bloque 1 (Fase 0 + Fase 1)

1. **Probar lógica y configuración 12-factor de la API (sin levantar bases de datos):**
   ```powershell
   cd application
   npm run lint
   npm test
   ```
2. **Instalar herramientas locales (solo la primera vez, requiere Docker Desktop encendido):**
   ```powershell
   .\scripts\setup-local-cluster.ps1 -InstallTools
   ```
3. **Validar Terraform (Fase 1):**
   ```powershell
   cd infra/terraform/envs/dev
   terraform init
   terraform fmt -check -recursive ../..
   terraform validate
   terraform apply -auto-approve
   ```
4. **Levantar clúster K3s HA de 3 nodos y construir/importar imágenes (Fase 0 + 1):**
   ```powershell
   .\scripts\setup-local-cluster.ps1 -Driver k3d -BuildAndImport
   ```
5. **Confirmar que tu `docker-compose.yml` sigue funcionando igual para desarrollo local:**
   ```powershell
   docker compose config -q
   ```
