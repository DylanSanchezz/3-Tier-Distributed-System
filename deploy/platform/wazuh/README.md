# Phase 7 — Wazuh IDS/FIM/Vulnerability Detection on K3s (RAM-Optimized)

## Arquitectura desplegada en el namespace `wazuh`
* **`wazuh-manager`** *(activo por defecto, ~320 MiB RAM)*: motor de análisis OSSEC, reglas de auditoría K3s ([`k3s_audit_rules.xml`](./wazuh-manager.yaml)), FIM (`syscheck`), `rootcheck`, detección de vulnerabilidades y REST API (`:55000`).
* **`wazuh-agent` DaemonSet** *(activo en los 3 nodos K3s `server-0/1/2`, ~30 MiB por nodo)*: recolecta FIM de `/etc/rancher`, `/etc/passwd`, `/etc/group` y reenvía `/var/lib/rancher/k3s/server/logs/audit.log` al Manager.
* **`wazuh-indexer` + `wazuh-dashboard`** *(manifiestos completos + certificados `cert-manager` incluidos; `replicas: 0` en perfil `dev` de 8 GiB Docker Desktop)*: OpenSearch JVM + Dashboards suman ~1.8 GiB adicionales, lo que saturaría el techo de 7.48 GiB cuando corren a la vez Galera (x3) + MongoDB (x3) + RabbitMQ (x3) + Grafana LGTM. En equipos con ≥ 12 GiB asignados a Docker (o en producción), actívalos con:

```powershell
kubectl scale sts/wazuh-indexer deploy/wazuh-dashboard -n wazuh --replicas=1
```
