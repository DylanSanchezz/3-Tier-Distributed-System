# Phase 1 — Infrastructure as Code (Terraform / OpenTofu)

Provisiona un clúster **K3s de 3 nodos en Alta Disponibilidad (embedded etcd)** optimizado para bajo consumo de RAM, con separación de entornos `dev` y `prod`.

> **Alcance del curso:** La **Fase 5 (FluxCD)** se omite intencionalmente por instrucción de clase para reducir el consumo de memoria RAM. Los manifiestos de Kubernetes (Fase 2+) se aplican directamente vía `kubectl apply -k` o GitHub Actions.

## Módulos

* [`modules/network`](./modules/network): Define subredes que no chocan con Docker Compose (`172.32.0.0/24` en `dev`), CIDRs de pods/servicios, pool VIP de MetalLB y matriz de firewall.
* [`modules/k3s-nodes`](./modules/k3s-nodes): Provisiona 3 nodos servidor K3s (`--cluster-init` / embedded etcd HA) con flags de ahorro de RAM (`--disable=servicelb`, watch-cache acotado, eviction thresholds) y logs de auditoría habilitados para Wazuh (Fase 7).
  * `dev`: Usa `k3d` (3 nodos K3s reales compartiendo el kernel de Docker Desktop → ~750 MB–1 GB RAM total).
  * `prod`: Genera archivos `cloud-init` para 3 VMs Multipass / libvirt / bare metal.
* [`modules/storage`](./modules/storage): Genera `StorageClass` (`reclaimPolicy: Delete` en `dev`, `Retain` en `prod`) sobre `rancher.io/local-path` con `WaitForFirstConsumer`.

## Uso rápido

```powershell
# Validar formato y sintaxis (Terraform u OpenTofu)
cd infra/terraform/envs/dev
terraform init
terraform fmt -check -recursive ../..
terraform validate
terraform plan

# Generar configuración del clúster dev (sin crearlo aún)
terraform apply -auto-approve

# Crear el clúster K3s HA de 3 nodos en local usando Terraform + k3d
terraform apply -var="apply_cluster=true" -auto-approve
```

## Estado remoto con bloqueo (Remote State Locking)

Ver `backend-remote.hcl.example` en `envs/dev/` y `envs/prod/` para configurar S3/MinIO con `encrypt = true`, `use_lockfile = true` / DynamoDB locking.
