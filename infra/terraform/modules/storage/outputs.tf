output "storage_class_name" {
  description = "Name of the configured StorageClass."
  value       = var.storage_class_name
}

output "reclaim_policy" {
  description = "Configured PV reclaim policy."
  value       = var.reclaim_policy
}

output "manifest_path" {
  description = "Path to the rendered StorageClass YAML."
  value       = local_file.storage_class.filename
}
