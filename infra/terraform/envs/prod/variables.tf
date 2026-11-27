variable "cluster_name" {
  description = "Production K3s HA cluster name."
  type        = string
  default     = "store-k3s-prod"
}

variable "cluster_driver" {
  description = "Production driver: 'vm' generates cloud-init manifests for 3 Multipass/libvirt/bare-metal nodes."
  type        = string
  default     = "vm"
}

variable "server_count" {
  description = "Number of K3s HA server nodes with embedded etcd."
  type        = number
  default     = 3
}

variable "node_subnet_cidr" {
  description = "Production node subnet CIDR."
  type        = string
  default     = "10.20.0.0/24"
}

variable "admin_cidr" {
  description = "Restricted management CIDR allowed to access Kubernetes API (:6443)."
  type        = string
  default     = "10.20.0.0/24"
}

variable "metallb_ip_pool" {
  description = "MetalLB VIP range for production ingress."
  type        = string
  default     = "10.20.0.240-10.20.0.250"
}
