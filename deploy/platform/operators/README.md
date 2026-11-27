# Data-Tier & Messaging Kubernetes Operators (Phase 2 & Phase 3)

Este directorio contiene las definiciones de los **Operadores de Kubernetes** para la capa de datos y mensajería:

| Operador | Helm Chart / Manifiesto | CRs incluidos | Uso |
|---|---|---|---|
| **MetalLB** | `metallb/metallb` | [`metallb/vip-pool-dev.yaml`](../metallb/vip-pool-dev.yaml) | Reemplaza Keepalived con VIPs bare-metal (`dev` + `prod`) |
| **MariaDB Operator** | `mariadb-operator/mariadb-operator` | [`mariadb-galera-maxscale.yaml`](./mariadb-operator/mariadb-galera-maxscale.yaml) | Galera 3 nodos + MaxScale Read/Write Split (`prod`) |
| **MongoDB Community Operator** | `mongodb/community-operator` | [`mongodb-community-rs.yaml`](./mongodb-operator/mongodb-community-rs.yaml) | Replica Set 3 nodos + usuario mínimo privilegio (`prod`) |
| **Redis Operator** | `ot-helm/redis-operator` | [`redis-sentinel.yaml`](./redis-operator/redis-sentinel.yaml) | Redis Replication + Sentinel HA (`prod`) |
| **RabbitMQ Cluster Operator** | `rabbitmq/cluster-operator` | Fase 3 (`deploy/platform/rabbitmq/`) | Colas Quorum HA (`dev` + `prod`) |

> **Optimización de RAM (`dev` vs `prod`):**
> En `overlays/dev` se ejecutan StatefulSets HA nativos de 3 nodos Galera + Proxy RW, 3 nodos MongoDB `rs0` y Redis HA + Sentinel con límites de caché acotados (~900 MB totales en vez de ~2.8 GB con los 4 operadores + sidecars), manteniendo la misma arquitectura distribuida dentro de 7.48 GB de Docker Desktop. En `overlays/prod` se activan los CRs completos de los operadores.
