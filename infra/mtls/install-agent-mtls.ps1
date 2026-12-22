<#
.SYNOPSIS
  Instala certificado mTLS no agente Windows do Spektr RMM com ACL restrita.

.DESCRIPTION
  Copia certificado e chave privada do endpoint para C:\ProgramData\SpektrRMM\certs,
  restringe permissões NTFS (apenas SYSTEM e Administrators), define as variáveis de
  ambiente de máquina SPEKTR_TLS_CERT / SPEKTR_TLS_KEY (/ SPEKTR_TLS_CA) e reinicia
  o serviço SpektrAgent se instalado.

.EXAMPLE
  .\install-agent-mtls.ps1 -CertPath .\machine-01.crt -KeyPath .\machine-01.key -CaPath .\ca.crt
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$CertPath,

  [Parameter(Mandatory = $true)]
  [string]$KeyPath,

  [string]$CaPath = '',

  [string]$TargetDir = 'C:\ProgramData\SpektrRMM\certs',

  [string]$ServiceName = 'SpektrAgent'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if (-not (Test-Path $CertPath)) { throw "Certificado não encontrado: $CertPath" }
if (-not (Test-Path $KeyPath))  { throw "Chave privada não encontrada: $KeyPath" }

New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null

$dstCert = Join-Path $TargetDir 'agent.crt'
$dstKey  = Join-Path $TargetDir 'agent.key'
Copy-Item -Path $CertPath -Destination $dstCert -Force
Copy-Item -Path $KeyPath  -Destination $dstKey  -Force

# Endurece ACL NTFS da chave privada (somente SYSTEM e Administrators)
icacls $dstKey /inheritance:r /grant:r "SYSTEM:(F)" "Administrators:(F)" | Out-Null

[Environment]::SetEnvironmentVariable('SPEKTR_TLS_CERT', $dstCert, 'Machine')
[Environment]::SetEnvironmentVariable('SPEKTR_TLS_KEY',  $dstKey,  'Machine')

if (-not [string]::IsNullOrWhiteSpace($CaPath) -and (Test-Path $CaPath)) {
  $dstCa = Join-Path $TargetDir 'ca.crt'
  Copy-Item -Path $CaPath -Destination $dstCa -Force
  [Environment]::SetEnvironmentVariable('SPEKTR_TLS_CA', $dstCa, 'Machine')
}

Write-Host "[OK] Certificados mTLS instalados em $TargetDir" -ForegroundColor Green

$svc = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($svc) {
  Restart-Service -Name $ServiceName -Force
  Write-Host "[OK] Serviço $ServiceName reiniciado para carregar novas variáveis." -ForegroundColor Green
} else {
  Write-Host "[INFO] Serviço '$ServiceName' não encontrado; o agente lerá SPEKTR_TLS_CERT/KEY na próxima reconexão." -ForegroundColor Yellow
}
