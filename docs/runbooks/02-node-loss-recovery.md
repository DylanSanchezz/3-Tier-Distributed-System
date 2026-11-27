# Runbook 02 — K3s Node Loss & Quorum Recovery

## Symptoms
* `kubectl get nodes` reports a node `NotReady`.
* External Nagios or Grafana alerts on reduced pod capacity.

## Immediate Assessment
1. Verify etcd & Kubernetes API quorum (requires 2 of 3 K3s server nodes):
   ```powershell
   kubectl get nodes -o wide
   kubectl get pods -n store -o wide
   ```
2. Confirm PodDisruptionBudgets and stateless failover:
   * `store-web` and `store-api` spread across remaining nodes; Traefik DaemonSet continues serving on healthy nodes.
3. Confirm data-tier quorum:
   * **MariaDB Galera:** `SHOW STATUS LIKE 'wsrep_cluster_size';` must be `>= 2` (proxy fails writes over automatically `galera-0 -> galera-1 -> galera-2`).
   * **MongoDB `rs0`:** `rs.status()` confirms 1 `PRIMARY` + 1 `SECONDARY` (2/3 majority).
   * **RabbitMQ:** `rabbitmqctl cluster_status` confirms 2/3 running nodes (quorum queues remain writable).

## Recovery Steps
1. Reprovision the failed node via Terraform (`infra/terraform/envs/<env>`).
2. Drain and delete the dead node object if it will not return:
   ```powershell
   kubectl drain <failed-node> --ignore-daemonsets --delete-emptydir-data --force
   kubectl delete node <failed-node>
   ```
3. Verify StatefulSet pods (`mariadb-galera`, `mongodb`, `rabbitmq`) rejoin and sync cleanly (IST/SST, oplog sync, quorum rejoin).
