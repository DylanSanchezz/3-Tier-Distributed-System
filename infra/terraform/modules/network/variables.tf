variable "environment" {
  description = "Deployment environment name (dev or prod)."
  type        = string
}

variable "cluster_name" {
  description = "Base name for the K3s cluster and its virtual network."
  type        = string
}

variable "node_count" {
  description = "Number of K3s server nodes to assign static IPs for."
  type        = number
  default     = 3

  validation {
    condition     = var.node_count >= 3 && var.node_count % 2 == 1
    error_message = "Embedded etcd HA requires an odd number of server nodes (at least 3)."
  }
}

variable "node_subnet_cidr" {
  description = "CIDR block for K3s nodes (chosen not to overlap Docker Compose 172.30/172.31 subnets)."
  type        = string
  default     = "172.32.0.0/24"
}

variable "pod_cidr" {
  description = "CIDR block for Kubernetes pods."
  type        = string
  default     = "10.42.0.0/16"
}

variable "service_cidr" {
  description = "CIDR block for Kubernetes ClusterIP services."
  type        = string
  default     = "10.43.0.0/16"
}

variable "metallb_ip_pool" {
  description = "Reserved VIP address pool for MetalLB bare-metal LoadBalancer services."
  type        = string
  default     = "172.32.0.240-172.32.0.250"
}

variable "admin_cidr" {
  description = "CIDR block allowed to reach Kubernetes API port 6443."
  type        = string
  default     = "172.32.0.0/24"
}

variable "output_dir" {
  description = "Directory where generated network topology artifacts are stored."
  type        = string
}
