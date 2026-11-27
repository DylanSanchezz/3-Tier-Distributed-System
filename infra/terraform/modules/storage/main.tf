locals {
  storage_class_manifest = {
    apiVersion = "storage.k8s.io/v1"
    kind       = "StorageClass"
    metadata = {
      name = var.storage_class_name
      labels = {
        "app.kubernetes.io/managed-by" = "terraform"
        "store.distributed/env"        = var.environment
      }
      annotations = {
        "storageclass.kubernetes.io/is-default-class" = tostring(var.set_default)
      }
    }
    provisioner          = var.provisioner
    reclaimPolicy        = var.reclaim_policy
    volumeBindingMode    = "WaitForFirstConsumer"
    allowVolumeExpansion = true
  }
}

resource "local_file" "storage_class" {
  content         = yamlencode(local.storage_class_manifest)
  filename        = "${var.output_dir}/storage-class-${var.storage_class_name}.yaml"
  file_permission = "0600"
}
