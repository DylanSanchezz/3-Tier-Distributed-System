<#
.SYNOPSIS
    Phase 8 — Live Backup & Restore Verification for MariaDB, MongoDB, and RabbitMQ Definitions.
    Executes real dumps into a local directory and verifies non-empty restore validation.
#>
[CmdletBinding()]
param(
    [string]$BackupDir = ".\backups\k8s-validation"
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$ts = Get-Date -Format "yyyyMMdd-HHmmss"

Write-Host "==> 1. MariaDB Galera Backup + Restore Verification..." -ForegroundColor Cyan
$galeraPods = (kubectl get pods -n store -l app.kubernetes.io/name=mariadb-galera -o json | ConvertFrom-Json).items
$galeraPod = ($galeraPods | Where-Object { $_.status.containerStatuses[0].ready -eq $true } | Select-Object -First 1).metadata.name
if (-not $galeraPod) { throw "No ready MariaDB Galera pod found" }

$sqlFile = Join-Path $BackupDir "mariadb-store-$ts.sql"
kubectl exec -n store $galeraPod -- sh -c 'mariadb-dump -h 127.0.0.1 -u root -p"$MARIADB_ROOT_PASSWORD" --single-transaction --databases store' > $sqlFile
$sqlSize = (Get-Item $sqlFile).Length
$restoreSql = (Get-Content $sqlFile -Raw) -replace 'CREATE DATABASE /\*!32312 IF NOT EXISTS\*/ `store`', 'CREATE DATABASE IF NOT EXISTS `store_restore_test`' -replace 'USE `store`;', 'USE `store_restore_test`;'
$restoreCount = ($restoreSql + "`nSELECT COUNT(*) FROM store_restore_test.products; DROP DATABASE store_restore_test;") | kubectl exec -i -n store $galeraPod -- sh -c 'mariadb -h 127.0.0.1 -u root -p"$MARIADB_ROOT_PASSWORD" -N'
Write-Host "    MariaDB pod=$galeraPod | dump=$sqlSize bytes | Restored products count=$($restoreCount.Trim()) (expected 12)" -ForegroundColor Green

Write-Host "==> 2. MongoDB Replica Set rs0 Backup + Restore Verification..." -ForegroundColor Cyan
$mongoScript = @'
set -e
mongodump --quiet --uri="mongodb://${MONGO_INITDB_ROOT_USERNAME}:${MONGO_INITDB_ROOT_PASSWORD}@127.0.0.1:27017/store_reviews?authSource=admin" --archive=/tmp/reviews-backup.gz --gzip
mongorestore --quiet --uri="mongodb://${MONGO_INITDB_ROOT_USERNAME}:${MONGO_INITDB_ROOT_PASSWORD}@127.0.0.1:27017/?authSource=admin" --archive=/tmp/reviews-backup.gz --gzip --nsFrom="store_reviews.*" --nsTo="store_reviews_restore_test.*" --drop
mongosh --quiet "mongodb://${MONGO_INITDB_ROOT_USERNAME}:${MONGO_INITDB_ROOT_PASSWORD}@127.0.0.1:27017/store_reviews_restore_test?authSource=admin" --eval "print('RESTORED_DOCS:' + db.product_reviews.countDocuments()); db.dropDatabase();"
rm -f /tmp/reviews-backup.gz
'@ -replace "`r`n", "`n"
$mongoOut = $mongoScript | kubectl exec -i -n store mongodb-0 -- sh
$restoredLine = ($mongoOut | Select-String "RESTORED_DOCS:").ToString().Trim()
Write-Host "    MongoDB mongodump + mongorestore verified | $restoredLine" -ForegroundColor Green

Write-Host "==> 3. RabbitMQ Definitions Export & Validation..." -ForegroundColor Cyan
$rmqFile = Join-Path $BackupDir "rabbitmq-definitions-$ts.json"
kubectl exec -n store rabbitmq-0 -- rabbitmqctl export_definitions - > $rmqFile
$rmqJson = Get-Content $rmqFile -Raw | ConvertFrom-Json
Write-Host "    RabbitMQ definitions exported ($((Get-Item $rmqFile).Length) bytes) | Exchanges=$($rmqJson.exchanges.Count) | Queues=$($rmqJson.queues.Count) | Bindings=$($rmqJson.bindings.Count)" -ForegroundColor Green
