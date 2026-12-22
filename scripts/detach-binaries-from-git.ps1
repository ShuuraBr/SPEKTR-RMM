# scripts/detach-binaries-from-git.ps1
# Remove binários compilados (.exe / .apk) do índice do Git mantendo os arquivos locais.
# PRÉ-REQUISITO: publique os artefatos em GitHub Releases (ou R2/S3) e configure no servidor:
#   AGENT_RELEASE_URL, AGENT_RELEASE_SHA256, DESKTOP_RELEASE_URL
# Uso:
#   .\scripts\detach-binaries-from-git.ps1          # Dry-run (mostra hashes SHA-256 e comandos)
#   .\scripts\detach-binaries-from-git.ps1 -Apply   # Executa git rm --cached

param(
  [switch]$Apply
)

$ErrorActionPreference = 'Stop'
$tracked = @(
  'backend/agent-binary/spektr-agent.exe',
  'backend/agent-binary/spektr-mobile.apk',
  'backend/desktop-binary/spektr-desktop.exe',
  'frontend/public/spektr-desktop.exe'
)

Write-Host "=== Spektr RMM — Desacoplamento de Binários do Git ===" -ForegroundColor Cyan
foreach ($f in $tracked) {
  if (Test-Path $f) {
    $hash = (Get-FileHash -Path $f -Algorithm SHA256).Hash.ToLower()
    $sizeMb = [math]::Round((Get-Item $f).Length / 1MB, 2)
    Write-Host "  $f ($sizeMb MB) -> SHA256=$hash"
  } else {
    Write-Host "  $f (ausente localmente)" -ForegroundColor Yellow
  }
}

if (-not $Apply) {
  Write-Host "`nModo dry-run. Após subir os arquivos no GitHub Releases e definir AGENT_RELEASE_URL/AGENT_RELEASE_SHA256/DESKTOP_RELEASE_URL, execute com -Apply." -ForegroundColor Yellow
  exit 0
}

foreach ($f in $tracked) {
  git rm --cached --ignore-unmatch $f
}
Write-Host "`nBinários removidos do índice Git (arquivos locais preservados). Adicione os caminhos ao .gitignore e commite." -ForegroundColor Green
