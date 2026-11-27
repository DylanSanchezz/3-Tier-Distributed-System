variable "environment" {
  description = "Environment name (dev or prod)."
  type        = string
}

variable "cluster_name" {
  description = "Name of the K3s cluster."
  type        = string
}

variable "cluster_driver" {
  description = "Provisioning driver: 'k3d' (lightweight 3-node K3s HA in Docker) or 'vm' (cloud-init for Multipass/libvirt/bare-metal VMs)."
  type        = string
  default     = "k3d"

  validation {
    condition     = contains(["k3d", "vm"], var.cluster_driver)
    error_message = "cluster_driver must be either 'k3d' or 'vm'."
  }
}

variable "apply_cluster" {
  description = "When true and cluster_driver='k3d', Terraform invokes k3d to create/destroy the local cluster."
  type        = bool
  default     = false
}

variable "server_count" {
  description = "Number of K3s control-plane + worker server nodes (embedded etcd HA requires >= 3 odd)."
  type        = number
  default     = 3

  validation {
    condition     = var.server_count >= 3 && var.server_count % 2 == 1
    error_message = "server_count must be an odd integer >= 3 for etcd HA quorum."
  }
}

variable "k3s_version" {
  description = "Pinned K3s release version for VM installation."
  type        = string
  default     = "v1.31.6+k3s1"
}

variable "k3s_image" {
  description = "Pinned K3s container image for k3d nodes."
  type        = string
  default     = "rancher/k3s:v1.31.6-k3s1"
}

variable "network_name" {
  description = "Virtual network name created/declared by the network module."
  type        = string
}

variable "node_ips" {
  description = "Static IPs assigned to the server nodes."
  type        = list(string)
}

variable "pod_cidr" {
  description = "Kubernetes pod CIDR."
  type        = string
}

variable "service_cidr" {
  description = "Kubernetes service CIDR."
  type        = string
}

variable "http_host_port" {
  description = "Host port forwarded to Traefik HTTP entrypoint (avoid port 80 if Compose runs in parallel)."
  type        = number
  default     = 8081
}

variable "https_host_port" {
  description = "Host port forwarded to Traefik HTTPS entrypoint."
  type        = number
  default     = 8443
}

variable "api_host_port" {
  description = "Host port for Kubernetes API server."
  type        = number
  default     = 6445
}

variable "node_memory_limit" {
  description = "Per-node soft memory ceiling in k3d (e.g. '2g' or empty for shared Docker Desktop RAM)."
  type        = string
  default     = ""
}

variable "apiserver_watch_cache_size" {
  description = "Lower kube-apiserver watch cache size to reduce idle RAM footprint on dev machines."
  type        = number
  default     = 50
}

variable "enable_audit_logs" {
  description = "Enable K3s Kubernetes API audit logging for Phase 7 Wazuh ingestion."
  type        = bool
  default     = true
}

variable "output_dir" {
  description = "Directory where generated K3s configs and cloud-init files are written."
  type        = string
}
