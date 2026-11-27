output "cluster_name" {
  description = "Provisioned K3s cluster name."
  value       = var.cluster_name
}

output "server_nodes" {
  description = "List of K3s HA server node names and IPs."
  value       = [for n in local.nodes : { name = n.name, ip = n.ip, bootstrap = n.bootstrap }]
}

output "k3s_token_id" {
  description = "Identifier of the generated K3s cluster token (secret value kept sensitive)."
  value       = random_password.k3s_token.id
}

output "k3d_config_path" {
  description = "Path to the generated k3d YAML config (when cluster_driver='k3d')."
  value       = var.cluster_driver == "k3d" ? local_file.k3d_config[0].filename : null
}

output "vm_cloud_init_paths" {
  description = "Paths to generated VM cloud-init manifests (when cluster_driver='vm')."
  value       = { for k, f in local_file.vm_cloud_init : k => f.filename }
}
