# Runbook 04 — Security Incident Response (Wazuh & Kubernetes Hardening)

## Trigger Alerts
* Wazuh Rule `100101` (Level 10): Unauthorized `secrets` access in K3s audit logs.
* Wazuh Rule `100102` (Level 12): Unexpected `kubectl exec` into a production pod.
* Wazuh FIM (`syscheck`) alert on `/etc/rancher` or container binary modification.
* Kyverno / Trivy supply-chain signature or critical CVE alert.

## Containment (< 5 minutes)
1. Inspect active Wazuh agents and recent alerts:
   ```powershell
   kubectl exec -n wazuh deploy/wazuh-manager -- /var/ossec/bin/agent_control -l
   kubectl exec -n wazuh deploy/wazuh-manager -- tail -n 50 /var/ossec/logs/alerts/alerts.json
   ```
2. Isolate a compromised pod immediately without deleting forensic evidence (remove its Service selector label or apply a quarantine NetworkPolicy):
   ```powershell
   kubectl label pod <suspect-pod> -n store app.kubernetes.io/name=quarantined --overwrite
   ```
3. Capture forensic state before terminating:
   ```powershell
   kubectl describe pod <suspect-pod> -n store > incident-pod.txt
   kubectl logs <suspect-pod> -n store > incident-logs.txt
   ```

## Eradication & Recovery
1. Rotate affected credentials in `store-db-secrets` (MariaDB, MongoDB least-privilege `store_reviews_app`, RabbitMQ, Redis) and update SOPS/External Secrets.
2. Re-run CIS benchmark (`kubectl apply -f deploy/platform/security/kube-bench-job.yaml`) and Trivy CI scan.
3. Redeploy verified, Cosign-signed images from `ghcr.io/dylansanchezz/3-tier-distributed-system/*`.
