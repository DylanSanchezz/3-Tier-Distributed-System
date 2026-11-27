variable "cluster_name" {
  description = "Dev K3s cluster name."
  type        = string
  default     = "store-k3s-dev"
}

variable "cluster_driver" {
  description = "Local driver: 'k3d' (recommended low-RAM 3-node K3s HA) or 'vm' (cloud-init)."
  type        = string
  default     = "k3d"
}

variable "apply_cluster" {
  description = "Set to true to execute k3d cluster creation during terraform apply."
  type        = bool
  default     = false
}

variable "server_count" {
  description = "Number of K3s HA server nodes (embedded etcd)."
  type        = number
  default     = 3
}

variable "node_subnet_cidr" {
  description = "Non-overlapping node CIDR for dev K3s cluster."
  type        = string
  default     = "172.32.0.0/24"
}

variable "metallb_ip_pool" {
  description = "MetalLB VIP range for dev."
  type        = string
  default     = "172.32.0.240-172.32.0.250"
}

variable "http_host_port" {
  description = "Host HTTP port mapped to Traefik (8081 allows Docker Compose on :80 in parallel)."
  type        = number
  default     = 8081
}

variable "https_host_port" {
  description = "Host HTTPS port mapped to Traefik."
  type        = number
  default     = 8443
}

variable "node_memory_limit" {
  description = "Optional per-node memory ceiling in k3d (leave empty to share Docker Desktop RAM pool)."
  type        = string
  default     = ""
}
