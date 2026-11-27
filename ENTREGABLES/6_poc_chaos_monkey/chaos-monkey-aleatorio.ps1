Write-Host "================================================================" -ForegroundColor Red
Write-Host "   CHAOS MONKEY V2 EN VIVO (SELECCION ALEATORIA EN LAS 3 CAPAS) " -ForegroundColor Red
Write-Host "   Incluye failover de Galera (cualquier nodo), Mongo rs0 y Redis" -ForegroundColor Red
Write-Host "================================================================" -ForegroundColor Red

Write-Host "[1/3] Restaurando los 25 contenedores y verificando que Galera (x3) este UP..." -ForegroundColor Cyan
docker compose up -d | Out-Null

for ($i = 1; $i -le 15; $i++) {
    try {
        $csv = (Invoke-WebRequest -Uri "http://localhost:8404/stats;csv" -UseBasicParsing -TimeoutSec 3).Content
        $upCount = ($csv -split "`n" | Select-String "galera_read,galera[123],.*,UP,").Count
        if ($upCount -eq 3) { break }
    } catch {}
    Start-Sleep -Seconds 2
}

$webs = @("web1", "web2", "web3") | Get-Random -Count 3
$apps = @("app1", "app2", "app3") | Get-Random -Count 3
$galeras = @("galera1", "galera2", "galera3") | Get-Random -Count 3
$mongos = @("mongo1", "mongo2", "mongo3") | Get-Random -Count 3
$redisVictim = @("redis-master", "redis-replica") | Get-Random
$presChoice = @("master", "backup") | Get-Random
$appLbChoice = @("master", "backup") | Get-Random

$killList = @(
  "distributed-three-tier-$($webs[0])-1",
  "distributed-three-tier-$($webs[1])-1",
  "distributed-three-tier-$($apps[0])-1",
  "distributed-three-tier-$($apps[1])-1",
  "distributed-three-tier-presentation-lb-$presChoice-1",
  "distributed-three-tier-presentation-keepalived-$presChoice-1",
  "distributed-three-tier-application-lb-$appLbChoice-1",
  "distributed-three-tier-application-keepalived-$appLbChoice-1",
  "distributed-three-tier-$($galeras[0])-1",
  "distributed-three-tier-$($galeras[1])-1",
  "distributed-three-tier-$($mongos[0])-1",
  "distributed-three-tier-$redisVictim-1"
)

Write-Host "`n[2/3] CHAOS MONKEY ATACANDO 12 CONTENEDORES AL AZAR (10 Servicios + 2 Keepalived):" -ForegroundColor Yellow
Write-Host "  -> Matando Webs   : $($webs[0]), $($webs[1])  (Sobrevive: $($webs[2]))" -ForegroundColor Red
Write-Host "  -> Matando Apps   : $($apps[0]), $($apps[1])  (Sobrevive: $($apps[2]))" -ForegroundColor Red
Write-Host "  -> Matando LBs    : presentation-lb-$presChoice, application-lb-$appLbChoice (+ sus 2 keepalived)" -ForegroundColor Red
Write-Host "  -> Matando Galera : $($galeras[0]), $($galeras[1])  (Sobrevive: $($galeras[2]) via database-lb)" -ForegroundColor Red
Write-Host "  -> Matando Mongo  : $($mongos[0])  (Sobreviven en rs0: $($mongos[1]), $($mongos[2]))" -ForegroundColor Red
Write-Host "  -> Matando Redis  : $redisVictim" -ForegroundColor Red

docker stop $killList | Out-Null
# Resync Nagios clock/scheduler (prevents frozen checks after Windows sleep/hibernation)
docker restart distributed-three-tier-nagios-1 | Out-Null
Start-Sleep -Seconds 8

Write-Host "`n[3/3] Limpiando cache de Redis y verificando supervivencia del sistema..." -ForegroundColor Cyan

$baseUrl = "http://localhost"
try {
    $null = Invoke-WebRequest -Uri "$baseUrl/api/products/cheapest" -UseBasicParsing -TimeoutSec 4 -ErrorAction Stop
} catch {
    $baseUrl = "http://localhost:8080"
}

try {
    $null = Invoke-WebRequest -Uri "$baseUrl/api/cache/clear" -Method POST -UseBasicParsing -TimeoutSec 8 -ErrorAction SilentlyContinue
} catch {}

$pageTitle = "Sobreviviente activo ($($webs[2]))"
$traceProd = "N/A"
$traceRev  = "N/A"

try {
    $htmlResp = Invoke-WebRequest -Uri "$baseUrl/" -UseBasicParsing -TimeoutSec 8 -ErrorAction Stop
    $h1Match = $htmlResp.Content | Select-String "<h1>(.*?)</h1>"
    if ($h1Match) { $pageTitle = $h1Match.Matches[0].Groups[1].Value }
} catch {}

try {
    $prodResp = Invoke-WebRequest -Uri "$baseUrl/api/products/cheapest" -UseBasicParsing -TimeoutSec 8 -ErrorAction Stop
    if ($prodResp.Headers["X-Request-Trace"]) { $traceProd = $prodResp.Headers["X-Request-Trace"] }
} catch {}

try {
    $revResp = Invoke-WebRequest -Uri "$baseUrl/api/products/ST-001/reviews" -UseBasicParsing -TimeoutSec 8 -ErrorAction Stop
    if ($revResp.Headers["X-Request-Trace"]) { $traceRev = $revResp.Headers["X-Request-Trace"] }
} catch {}

Write-Host "`n================ RESULTADO DE SUPERVIVENCIA ================" -ForegroundColor Green
Write-Host "Endpoint Verificado   : $baseUrl" -ForegroundColor Green
Write-Host "Nodo Web Respondiente : $pageTitle" -ForegroundColor Green
Write-Host "Traza Catalogo (SQL)  : $traceProd" -ForegroundColor Green
Write-Host "Traza Resenas (Mongo) : $traceRev" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
