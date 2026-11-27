<#
.SYNOPSIS
    Instala MetalLB y (opcionalmente) los Operadores de bases de datos y mensajería vía Helm.
.EXAMPLE
    .\deploy\platform\operators\install-operators.ps1 -MetalLBOnly
    .\deploy\platform\operators\install-operators.ps1 -AllOperators
#>
[CmdletBinding()]
param(
    [switch]$MetalLBOnly,
    [switch]$RabbitMQOperator,
    [switch]$AllOperators
)

$ErrorActionPreference = "Stop"

Write-Host "==> Instalando MetalLB (VIP bare-metal para Traefik Ingress)..." -ForegroundColor Cyan
helm repo add metallb https://metallb.github.io/metallb 2>$null | Out-Null
helm repo update metallb | Out-Null
helm upgrade --install metallb metallb/metallb `
    --namespace metallb-system --create-namespace `
    --set frrk8s.enabled=false `
    --set speaker.frr.enabled=false `
    --set controller.resources.requests.memory=32Mi `
    --set controller.resources.limits.memory=96Mi `
    --set speaker.resources.requests.memory=24Mi `
    --set speaker.resources.limits.memory=64Mi `
    --wait --timeout 180s

kubectl apply -f (Join-Path $PSScriptRoot "..\metallb\vip-pool-dev.yaml")
kubectl apply -f (Join-Path $PSScriptRoot "..\metallb\traefik-ha-config.yaml")

if ($MetalLBOnly) { return }

if ($RabbitMQOperator -or $AllOperators) {
    Write-Host "==> Instalando RabbitMQ Cluster Operator..." -ForegroundColor Cyan
    kubectl apply -f "https://github.com/rabbitmq/cluster-operator/releases/latest/download/cluster-operator.yml"
}

if ($AllOperators) {
    Write-Host "==> Instalando MariaDB Operator, MongoDB Community Operator y Redis Operator..." -ForegroundColor Cyan
    helm repo add mariadb-operator https://helm.mariadb.com/mariadb-operator 2>$null | Out-Null
    helm repo add mongodb https://mongodb.github.io/helm-charts 2>$null | Out-Null
    helm repo add ot-helm https://ot-container-kit.github.io/helm-charts 2>$null | Out-Null
    helm repo update | Out-Null

    helm upgrade --install mariadb-operator-crds mariadb-operator/mariadb-operator-crds --namespace operators --create-namespace
    helm upgrade --install mariadb-operator mariadb-operator/mariadb-operator --namespace operators --wait
    helm upgrade --install community-operator mongodb/community-operator --namespace operators --set operator.watchNamespace="*" --wait
    helm upgrade --install redis-operator ot-helm/redis-operator --namespace operators --wait
}
