output "cluster_name" {
  description = "Production K3s cluster name."
  value       = module.k3s_nodes.cluster_name
}

output "server_nodes" {
  description = "3-node K3s HA production server topology."
  value       = module.k3s_nodes.server_nodes
}

output "vm_cloud_init_paths" {
  description = "Generated cloud-init files for Multipass/libvirt/bare-metal K3s HA servers."
  value       = module.k3s_nodes.vm_cloud_init_paths
}

output "storage_class_manifest" {
  description = "Generated production StorageClass (Retain reclaim policy)."
  value       = module.storage.manifest_path
}
