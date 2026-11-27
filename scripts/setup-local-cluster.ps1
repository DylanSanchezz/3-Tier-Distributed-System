<#
.SYNOPSIS
    Helper de Fase 0 + Fase 1: prepara herramientas locales, levanta un clúster K3s HA de 3 nodos
    ultra-optimizado en RAM (k3d o minikube) y carga las imágenes de web y api construidas localmente.

.EXAMPLE
    .\scripts\setup-local-cluster.ps1 -InstallTools
    .\scripts\setup-local-cluster.ps1 -Driver k3d -BuildAndImport
    .\scripts\setup-local-cluster.ps1 -Driver minikube -BuildAndImport
    .\scripts\setup-local-cluster.ps1 -Destroy
#>
[CmdletBinding()]
param(
    [ValidateSet("k3d", "minikube")]
    [string]$Driver = "k3d",
    [string]$ClusterName = "store-k3s-dev",
    [string]$ImageTag = "v2.0.0",
    [switch]$InstallTools,
    [switch]$BuildAndImport,
    [switch]$Destroy
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$Registry = "ghcr.io/dylansanchezz/3-tier-distributed-system"

function Test-CommandExists([string]$Name) {
    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

if ($InstallTools) {
    $binDir = Join-Path $env:USERPROFILE "bin"
    New-Item -ItemType Directory -Force -Path $binDir | Out-Null
    $env:Path = "$binDir;$env:Path"

    if (Test-CommandExists "winget") {
        Write-Host "==> Instalando herramientas faltantes con winget..." -ForegroundColor Cyan
        $packages = @(
            @{ Cmd = "k3d"; Id = "k3d-io.k3d" },
            @{ Cmd = "terraform"; Id = "Hashicorp.Terraform" },
            @{ Cmd = "helm"; Id = "Helm.Helm" }
        )
        foreach ($pkg in $packages) {
            if (-not (Test-CommandExists $pkg.Cmd)) {
                Write-Host "    Instalando $($pkg.Cmd) ($($pkg.Id))..." -ForegroundColor Yellow
                winget install --exact --id $pkg.Id --accept-source-agreements --accept-package-agreements
            } else {
                Write-Host "    $($pkg.Cmd) ya está instalado." -ForegroundColor Green
            }
        }
    } else {
        Write-Host "==> winget no disponible; descargando binarios oficiales en $binDir..." -ForegroundColor Cyan
        $tmp = Join-Path $env:TEMP "k8s-tools-install"
        New-Item -ItemType Directory -Force -Path $tmp | Out-Null
        if (-not (Test-CommandExists "k3d")) {
            Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/k3d-io/k3d/releases/download/v5.8.3/k3d-windows-amd64.exe" -OutFile "$binDir\k3d.exe"
        }
        if (-not (Test-CommandExists "terraform")) {
            Invoke-WebRequest -UseBasicParsing -Uri "https://releases.hashicorp.com/terraform/1.11.4/terraform_1.11.4_windows_amd64.zip" -OutFile "$tmp\terraform.zip"
            Expand-Archive -Path "$tmp\terraform.zip" -DestinationPath $binDir -Force
        }
        if (-not (Test-CommandExists "helm")) {
            Invoke-WebRequest -UseBasicParsing -Uri "https://get.helm.sh/helm-v3.17.3-windows-amd64.zip" -OutFile "$tmp\helm.zip"
            Expand-Archive -Path "$tmp\helm.zip" -DestinationPath "$tmp\helm" -Force
            Copy-Item "$tmp\helm\windows-amd64\helm.exe" "$binDir\helm.exe" -Force
        }
        Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
        $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
        if ($userPath -notlike "*$binDir*") {
            [Environment]::SetEnvironmentVariable("Path", "$userPath;$binDir", "User")
        }
    }
    Write-Host "Herramientas listas en PATH." -ForegroundColor Cyan
    if (-not $BuildAndImport -and -not $Destroy) { return }
}

if ($Destroy) {
    if ($Driver -eq "k3d") {
        Write-Host "==> Eliminando clúster k3d '$ClusterName'..." -ForegroundColor Yellow
        k3d cluster delete $ClusterName
    } else {
        Write-Host "==> Eliminando clúster minikube '$ClusterName'..." -ForegroundColor Yellow
        minikube delete -p $ClusterName
    }
    return
}

if (-not (Test-CommandExists "docker")) {
    throw "Docker no está instalado o no está en el PATH. Abre Docker Desktop primero."
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
    throw "Docker Desktop no está ejecutándose. Inícialo antes de crear el clúster."
}

$gitSha = (git -C $RepoRoot rev-parse --short HEAD 2>$null)
if (-not $gitSha) { $gitSha = "local" }

if ($Driver -eq "k3d") {
    if (-not (Test-CommandExists "k3d")) {
        throw "k3d no está instalado. Ejecuta: .\scripts\setup-local-cluster.ps1 -InstallTools"
    }

    $k3dConfig = Join-Path $RepoRoot "infra\terraform\envs\dev\generated\k3d-cluster.yaml"
    $existing = k3d cluster list --no-headers 2>$null | Select-String -Pattern "^$ClusterName\b"

    if (-not $existing) {
        if (Test-Path $k3dConfig) {
            Write-Host "==> Creando clúster K3s HA (3 nodos) desde config generada por Terraform..." -ForegroundColor Cyan
            k3d cluster create --config $k3dConfig
        } else {
            Write-Host "==> Creando clúster K3s HA (3 nodos) con perfil ultra-ligero en RAM..." -ForegroundColor Cyan
            k3d cluster create $ClusterName `
                --servers 3 `
                --image "rancher/k3s:v1.31.6-k3s1" `
                --port "8081:80@loadbalancer" `
                --port "8443:443@loadbalancer" `
                --k3s-arg "--disable=servicelb@server:*" `
                --k3s-arg "--kube-apiserver-arg=default-watch-cache-size=50@server:*" `
                --k3s-arg "--kubelet-arg=eviction-hard=memory.available<150Mi,nodefs.available<5%@server:*"
        }
    } else {
        Write-Host "==> El clúster k3d '$ClusterName' ya existe." -ForegroundColor Green
    }
} else {
    if (-not (Test-CommandExists "minikube")) {
        throw "minikube no está instalado. Instálalo con: winget install Kubernetes.minikube"
    }
    Write-Host "==> Creando clúster Minikube de 3 nodos (alternativa local)..." -ForegroundColor Cyan
    minikube start -p $ClusterName --nodes 3 --driver=docker --cpus=2 --memory=1800mb
}

if ($BuildAndImport) {
    $apiImgVersion = "${Registry}/api:${ImageTag}"
    $apiImgSha = "${Registry}/api:sha-${gitSha}"
    $webImgVersion = "${Registry}/web:${ImageTag}"
    $webImgSha = "${Registry}/web:sha-${gitSha}"

    Write-Host "==> Construyendo imágenes mínimas non-root (Fase 0)..." -ForegroundColor Cyan
    docker build `
        --build-arg "APP_VERSION=$ImageTag" `
        --build-arg "GIT_SHA=$gitSha" `
        -t $apiImgVersion -t $apiImgSha `
        (Join-Path $RepoRoot "application")

    docker build `
        --build-arg "APP_VERSION=$ImageTag" `
        --build-arg "GIT_SHA=$gitSha" `
        -t $webImgVersion -t $webImgSha `
        (Join-Path $RepoRoot "web")

    Write-Host "==> Importando imágenes al clúster ($Driver)..." -ForegroundColor Cyan
    if ($Driver -eq "k3d") {
        k3d image import $apiImgVersion $webImgVersion -c $ClusterName
    } else {
        minikube -p $ClusterName image load $apiImgVersion
        minikube -p $ClusterName image load $webImgVersion
    }
}

Write-Host "==> Verificando nodos K3s HA:" -ForegroundColor Green
kubectl get nodes -o wide
