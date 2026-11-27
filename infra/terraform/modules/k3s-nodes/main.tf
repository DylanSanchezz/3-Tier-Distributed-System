resource "random_password" "k3s_token" {
  length  = 40
  special = false
}

locals {
  k3s_server_flags = compact([
    "--disable=servicelb",
    "--cluster-cidr=${var.pod_cidr}",
    "--service-cidr=${var.service_cidr}",
    "--kube-apiserver-arg=default-watch-cache-size=${var.apiserver_watch_cache_size}",
    "--kube-controller-manager-arg=kube-api-qps=30",
    "--kubelet-arg=eviction-hard=memory.available<150Mi,nodefs.available<5%",
    var.enable_audit_logs ? "--kube-apiserver-arg=audit-log-path=/var/lib/rancher/k3s/server/logs/audit.log" : "",
    var.enable_audit_logs ? "--kube-apiserver-arg=audit-log-maxage=7" : "",
    var.enable_audit_logs ? "--kube-apiserver-arg=audit-log-maxbackup=3" : "",
    var.enable_audit_logs ? "--kube-apiserver-arg=audit-log-maxsize=25" : "",
  ])

  nodes = [
    for idx in range(var.server_count) : {
      index      = idx
      name       = "${var.cluster_name}-server-${idx + 1}"
      ip         = var.node_ips[idx]
      bootstrap  = idx == 0
      server_url = "https://${var.node_ips[0]}:6443"
    }
  ]
}

# Rendered k3d cluster configuration for ultra-lightweight 3-node K3s HA on Docker (dev)
resource "local_file" "k3d_config" {
  count = var.cluster_driver == "k3d" ? 1 : 0

  content = templatefile("${path.module}/templates/k3d-cluster.yaml.tftpl", {
    cluster_name = var.cluster_name
    server_count = var.server_count
    k3s_image    = var.k3s_image
    network_name = var.network_name
    http_port    = var.http_host_port
    https_port   = var.https_host_port
    api_port     = var.api_host_port
    node_memory  = var.node_memory_limit
    k3s_flags    = local.k3s_server_flags
    environment  = var.environment
  })
  filename        = "${var.output_dir}/k3d-cluster.yaml"
  file_permission = "0600"
}

# Rendered cloud-init files for 3-node K3s HA VMs (Multipass / libvirt / bare metal)
resource "local_file" "vm_cloud_init" {
  for_each = var.cluster_driver == "vm" ? { for n in local.nodes : n.name => n } : {}

  content = templatefile("${path.module}/templates/k3s-server-cloud-init.yaml.tftpl", {
    node_name    = each.value.name
    node_ip      = each.value.ip
    is_bootstrap = each.value.bootstrap
    server_url   = each.value.server_url
    k3s_version  = var.k3s_version
    k3s_token    = random_password.k3s_token.result
    k3s_flags    = join(" ", local.k3s_server_flags)
    environment  = var.environment
    cluster_name = var.cluster_name
  })
  filename        = "${var.output_dir}/cloud-init-${each.value.name}.yaml"
  file_permission = "0600"
}

# Optional live k3d cluster lifecycle managed by Terraform when apply_cluster = true
resource "terraform_data" "k3d_cluster" {
  count = var.cluster_driver == "k3d" && var.apply_cluster ? 1 : 0

  triggers_replace = {
    cluster_name = var.cluster_name
    config_sha   = sha256(local_file.k3d_config[0].content)
  }

  provisioner "local-exec" {
    command = "k3d cluster list ${var.cluster_name} >/dev/null 2>&1 || k3d cluster create --config ${local_file.k3d_config[0].filename}"
  }

  provisioner "local-exec" {
    when    = destroy
    command = "k3d cluster delete ${self.triggers_replace.cluster_name} || true"
  }
}
