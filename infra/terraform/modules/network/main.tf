locals {
  firewall_rules = [
    {
      name        = "allow-http-ingress"
      port        = 80
      protocol    = "tcp"
      source_cidr = "0.0.0.0/0"
      description = "Public HTTP entrypoint (redirects to HTTPS when TLS is enabled)"
    },
    {
      name        = "allow-https-ingress"
      port        = 443
      protocol    = "tcp"
      source_cidr = "0.0.0.0/0"
      description = "Public HTTPS entrypoint (Traefik Ingress + cert-manager TLS)"
    },
    {
      name        = "allow-k3s-api"
      port        = 6443
      protocol    = "tcp"
      source_cidr = var.admin_cidr
      description = "Kubernetes API server restricted to admin/node subnet"
    },
    {
      name        = "allow-etcd-ha"
      port        = 2379
      protocol    = "tcp"
      source_cidr = var.node_subnet_cidr
      description = "Embedded etcd client port (internal cluster nodes only)"
    },
    {
      name        = "allow-etcd-peer"
      port        = 2380
      protocol    = "tcp"
      source_cidr = var.node_subnet_cidr
      description = "Embedded etcd peer replication (internal cluster nodes only)"
    },
    {
      name        = "allow-flannel-vxlan"
      port        = 8472
      protocol    = "udp"
      source_cidr = var.node_subnet_cidr
      description = "K3s Flannel VXLAN pod overlay network"
    },
    {
      name        = "allow-kubelet-metrics"
      port        = 10250
      protocol    = "tcp"
      source_cidr = var.node_subnet_cidr
      description = "Kubelet metrics and exec channel (internal cluster nodes only)"
    }
  ]

  network_manifest = {
    environment      = var.environment
    network_name     = "${var.cluster_name}-net"
    node_subnet_cidr = var.node_subnet_cidr
    pod_cidr         = var.pod_cidr
    service_cidr     = var.service_cidr
    metallb_ip_pool  = var.metallb_ip_pool
    node_ips = [
      for idx in range(var.node_count) : cidrhost(var.node_subnet_cidr, 10 + idx)
    ]
    firewall_rules = local.firewall_rules
  }
}

resource "local_file" "network_topology" {
  content         = yamlencode(local.network_manifest)
  filename        = "${var.output_dir}/network-topology.yaml"
  file_permission = "0600"
}
