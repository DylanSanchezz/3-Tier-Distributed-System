# Phase 1 - Dev environment (3-node K3s HA, RAM-optimized).
# NOTE: Phase 5 (FluxCD bootstrap) is intentionally omitted per course scope to conserve cluster RAM.

locals {
  environment = "dev"
  output_dir  = "${path.module}/generated"
}

module "network" {
  source = "../../modules/network"

  environment      = local.environment
  cluster_name     = var.cluster_name
  node_count       = var.server_count
  node_subnet_cidr = var.node_subnet_cidr
  metallb_ip_pool  = var.metallb_ip_pool
  admin_cidr       = var.node_subnet_cidr
  output_dir       = local.output_dir
}

module "k3s_nodes" {
  source = "../../modules/k3s-nodes"

  environment                = local.environment
  cluster_name               = var.cluster_name
  cluster_driver             = var.cluster_driver
  apply_cluster              = var.apply_cluster
  server_count               = var.server_count
  network_name               = module.network.network_name
  node_ips                   = module.network.node_ips
  pod_cidr                   = module.network.pod_cidr
  service_cidr               = module.network.service_cidr
  http_host_port             = var.http_host_port
  https_host_port            = var.https_host_port
  node_memory_limit          = var.node_memory_limit
  apiserver_watch_cache_size = 50
  enable_audit_logs          = true
  output_dir                 = local.output_dir
}

module "storage" {
  source = "../../modules/storage"

  environment        = local.environment
  storage_class_name = "store-local-path-dev"
  reclaim_policy     = "Delete"
  set_default        = false
  output_dir         = local.output_dir
}
