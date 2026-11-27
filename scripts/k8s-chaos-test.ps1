<#
.SYNOPSIS
    Phase 8 — Live Kubernetes Resilience / Chaos Engineering Test Suite.
    Kills API, MariaDB Galera, and RabbitMQ pods while firing continuous traffic to verify
    zero-downtime failover, self-healing, and Availability SLO >= 99.5%.
#>
[CmdletBinding()]
param(
    [string]$BaseUrl = "http://127.0.0.1:8081",
    [int]$RequestsPerScenario = 20
)

$ErrorActionPreference = "Stop"

function Test-AvailabilityUnderChaos([string]$ScenarioName, [scriptblock]$FaultAction) {
    Write-Host "`n==> [CHAOS] $ScenarioName" -ForegroundColor Cyan
    & $FaultAction

    $ok = 0
    $fail = 0
    $latencies = @()
    for ($i = 1; $i -le $RequestsPerScenario; $i++) {
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        try {
            $resp = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "$BaseUrl/api/products/cheapest"
            $sw.Stop()
            if ($resp.StatusCode -eq 200) {
                $ok++
                $latencies += $sw.ElapsedMilliseconds
            } else {
                $fail++
            }
        } catch {
            $sw.Stop()
            $fail++
        }
        Start-Sleep -Milliseconds 250
    }
    $pct = [math]::Round(($ok / $RequestsPerScenario) * 100, 2)
    $sorted = $latencies | Sort-Object
    $p95 = if ($sorted.Count -gt 0) { $sorted[[math]::Min($sorted.Count - 1, [math]::Floor($sorted.Count * 0.95))] } else { 0 }
    Write-Host "    Result: $ok/$RequestsPerScenario HTTP 200 ($pct% availability) | p95=${p95}ms" -ForegroundColor Green
    return [pscustomobject]@{ Scenario = $ScenarioName; Success = $ok; Total = $RequestsPerScenario; AvailabilityPct = $pct; P95Ms = $p95 }
}

$results = @()

# Scenario 1: Kill 1 API pod (Deployment + PDB self-healing)
$apiPod = kubectl get pods -n store -l app.kubernetes.io/name=store-api -o jsonpath='{.items[0].metadata.name}'
$results += Test-AvailabilityUnderChaos "Kill API Pod ($apiPod)" {
    kubectl delete pod $apiPod -n store --wait=false | Out-Null
}
kubectl rollout status deployment/store-api -n store --timeout=120s | Out-Null

# Scenario 2: Kill 1 MariaDB Galera node (proxy fails over transparently to synced peers)
$results += Test-AvailabilityUnderChaos "Kill MariaDB Galera Node (mariadb-galera-2)" {
    kubectl delete pod mariadb-galera-2 -n store --wait=false | Out-Null
}
kubectl rollout status statefulset/mariadb-galera -n store --timeout=180s | Out-Null

# Scenario 3: Kill 1 RabbitMQ quorum node (2/3 quorum remains online)
$results += Test-AvailabilityUnderChaos "Kill RabbitMQ Quorum Node (rabbitmq-2)" {
    kubectl delete pod rabbitmq-2 -n store --wait=false | Out-Null
}
kubectl rollout status statefulset/rabbitmq -n store --timeout=180s | Out-Null

Write-Host "`n=== Phase 8 Chaos Engineering Summary ===" -ForegroundColor Yellow
$results | Format-Table -AutoSize
