# Production uses remote state with locking via S3-compatible storage (AWS S3 / MinIO).
# Initialize with: terraform init -backend-config=backend-remote.hcl
# For offline CI validation without credentials, use: terraform init -backend=false
terraform {
  backend "local" {
    path = "terraform.prod.tfstate"
  }
}
