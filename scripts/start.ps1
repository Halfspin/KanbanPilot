Set-Location (Join-Path $PSScriptRoot "..")
$port = if ($env:PORT) { $env:PORT } else { "8080" }
docker build --load -t pm-app .
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
docker rm -f pm-app 2>$null | Out-Null
docker run -d --name pm-app -p "127.0.0.1:${port}:8000" -v pm-data:/app/data --env-file .env pm-app
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host "Running at http://localhost:$port"
