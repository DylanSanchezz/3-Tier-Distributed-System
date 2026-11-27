variable "environment" {
  description = "Environment name (dev or prod)."
  type        = string
}

variable "storage_class_name" {
  description = "Name of the Kubernetes StorageClass."
  type        = string
  default     = "store-local-path"
}

variable "provisioner" {
  description = "CSI or local-path provisioner (K3s ships rancher.io/local-path built-in)."
  type        = string
  default     = "rancher.io/local-path"
}

variable "reclaim_policy" {
  description = "PV reclaim policy: Delete in dev to save disk space, Retain in prod to protect data."
  type        = string
  default     = "Delete"

  validation {
    condition     = contains(["Delete", "Retain"], var.reclaim_policy)
    error_message = "reclaim_policy must be 'Delete' or 'Retain'."
  }
}

variable "set_default" {
  description = "Whether to mark this StorageClass as default."
  type        = bool
  default     = false
}

variable "output_dir" {
  description = "Directory where generated storage manifests are written."
  type        = string
}
