output "cluster_name" {
  description = "Dev K3s cluster name."
  value       = module.k3s_nodes.cluster_name
}

output "server_nodes" {
  description = "3-node K3s HA server topology."
  value       = module.k3s_nodes.server_nodes
}

output "metallb_ip_pool" {
  description = "MetalLB VIP range."
  value       = module.network.metallb_ip_pool
}

output "k3d_config_path" {
  description = "Generated k3d cluster configuration file."
  value       = module.k3s_nodes.k3d_config_path
}

output "storage_class_manifest" {
  description = "Generated StorageClass manifest."
  value       = module.storage.manifest_path
}
