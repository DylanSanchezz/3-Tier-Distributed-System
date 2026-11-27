cluster_name     = "store-k3s-prod"
cluster_driver   = "vm"
server_count     = 3
node_subnet_cidr = "10.20.0.0/24"
admin_cidr       = "10.20.0.0/24"
metallb_ip_pool  = "10.20.0.240-10.20.0.250"
