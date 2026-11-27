# Dev uses local state by default so students can run offline without cloud billing.
# For shared remote state with locking (S3 / MinIO / Cloudflare R2), replace this block
# with `backend "s3" {}` and initialize via:
#   terraform init -reconfigure -backend-config=backend-remote.hcl.example
terraform {
  backend "local" {
    path = "terraform.dev.tfstate"
  }
}
