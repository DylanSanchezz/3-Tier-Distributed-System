output "network_name" {
  description = "Name of the cluster network."
  value       = local.network_manifest.network_name
}

output "node_ips" {
  description = "Deterministic IP addresses assigned to K3s server nodes."
  value       = local.network_manifest.node_ips
}

output "metallb_ip_pool" {
  description = "MetalLB VIP range reserved for ingress LoadBalancer."
  value       = var.metallb_ip_pool
}

output "pod_cidr" {
  description = "Cluster pod CIDR."
  value       = var.pod_cidr
}

output "service_cidr" {
  description = "Cluster service CIDR."
  value       = var.service_cidr
}

output "topology_file" {
  description = "Path to the rendered network topology YAML."
  value       = local_file.network_topology.filename
}
