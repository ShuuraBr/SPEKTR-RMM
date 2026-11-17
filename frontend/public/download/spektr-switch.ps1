<#
.SYNOPSIS
    Spektr Switch - Script Oficial de Migração e Troca Automatizada de RMM
    Spektr RMM v2.50+ | Objetiva Atacadista da Construção

.DESCRIPTION
    Realiza a detecção e desinstalação silenciosa de agentes de monitoramento concorrentes
    (NinjaOne, Datto RMM, Atera, ManageEngine, AnyDesk, TeamViewer, Pulseway) e efetua a
    instalação, registro e inicialização imediata do Spektr Agent (Zero-Reboot).

.PARAMETER ServerUrl
    URL do servidor central da API Spektr RMM.
    Padrão: https://api-spektr.objetivaatacadista.com.br

.PARAMETER TenantToken
    Chave ou Token de registro do cliente (tenant) para vincular a máquina automaticamente.

.PARAMETER AgentDownloadUrl
    URL direta para download do binário spektr-agent.exe.
    Padrão: https://spektr.objetivaatacadista.com.br/download/spektr-agent.exe

.PARAMETER KeepCompetitors
    Se especificado, instala o Spektr RMM em paralelo sem remover os concorrentes legados.

.EXAMPLE
    powershell.exe -ExecutionPolicy Bypass -File spektr-switch.ps1 -TenantToken "SEU_TOKEN_CLIENTE"

.EXAMPLE
    irm https://spektr.objetivaatacadista.com.br/download/spektr-switch.ps1 | iex
#>

[CmdletBinding()]
param(
    [string]$ServerUrl = "https://api-spektr.objetivaatacadista.com.br",
    [string]$TenantToken = "agent",
    [string]$AgentDownloadUrl = "https://spektr.objetivaatacadista.com.br/download/spektr-agent.exe",
    [switch]$KeepCompetitors = $false
)

$ErrorActionPreference = "SilentlyContinue"
$ProgressPreference = "SilentlyContinue"

# Forçar protocolos de segurança modernos (TLS 1.2 e TLS 1.3)
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13

# Configuração de diretórios e logs
$InstallDir = "C:\Program Files\Spektr RMM"
$DataDir = "C:\ProgramData\Spektr"
$LogFile = "$DataDir\migration_switch.log"

if (-not (Test-Path $DataDir)) {
    New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
}
if (-not (Test-Path $InstallDir)) {
    New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
}

function Write-Log {
    param([string]$Message, [string]$Level = "INFO")
    $timestamp = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "[$timestamp] [$Level] $Message"
    Add-Content -Path $LogFile -Value $line -Force
    switch ($Level) {
        "SUCCESS" { Write-Host $line -ForegroundColor Green }
        "WARN"    { Write-Host $line -ForegroundColor Yellow }
        "ERROR"   { Write-Host $line -ForegroundColor Red }
        Default   { Write-Host $line -ForegroundColor Cyan }
    }
}

Write-Log "=========================================================="
Write-Log "Iniciando Spektr Switch - Migração Corporativa Sem Reinício"
Write-Log "Servidor Alvo: $ServerUrl"
Write-Log "Token de Registro: $(if ($TenantToken -eq 'agent') { 'Padrão (agent)' } else { 'Personalizado (Tenant Definido)' })"
Write-Log "=========================================================="

# 1. Verificação de Privilégios Administrativos
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Log "ERRO CRÍTICO: Este script deve ser executado com privilégios de Administrador ou SYSTEM." "ERROR"
    exit 1
}

# 2. Desinstalação Silenciosa de Agentes Concorrentes (se não especificado -KeepCompetitors)
if (-not $KeepCompetitors) {
    Write-Log "Analisando presença de ferramentas legadas no endpoint..."

    # A. NinjaOne (NinjaRMM)
    $ninjaSvc = Get-Service -Name "NinjaRMMAgent", "NinjaRMM" -ErrorAction SilentlyContinue
    if ($ninjaSvc) {
        Write-Log "NinjaOne detectado! Parando serviço e iniciando desinstalação limpa..." "WARN"
        Stop-Service -Name $ninjaSvc.Name -Force -ErrorAction SilentlyContinue
        Get-Process -Name "ninja-agent*", "ninjarmm*" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        
        # Procura desinstalador no Registro do Windows
        $ninjaUninstall = Get-ItemProperty -Path "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*" -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -match "NinjaOne|NinjaRMM" -and $_.UninstallString }
        
        if ($ninjaUninstall) {
            $uninstCmd = $ninjaUninstall.UninstallString
            if ($uninstCmd -match "MsiExec\.exe /I(\{.*\})") {
                $guid = $matches[1]
                Start-Process "msiexec.exe" -ArgumentList "/x $guid /qn /norestart" -Wait
            } else {
                Start-Process "cmd.exe" -ArgumentList "/c $uninstCmd /quiet /norestart" -Wait
            }
            Write-Log "Desinstalação do NinjaOne concluída com sucesso." "SUCCESS"
        }
    }

    # B. Datto RMM / CentraStage
    $dattoSvc = Get-Service -Name "AEMAgent", "CentraStage" -ErrorAction SilentlyContinue
    if ($dattoSvc) {
        Write-Log "Datto RMM detectado! Parando serviço e removendo..." "WARN"
        Stop-Service -Name $dattoSvc.Name -Force -ErrorAction SilentlyContinue
        Get-Process -Name "AEMAgent*", "CentraStage*" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        
        $dattoUninstall = Get-ItemProperty -Path "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*" -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -match "Datto RMM|CentraStage" -and $_.UninstallString }
        
        if ($dattoUninstall) {
            Start-Process "cmd.exe" -ArgumentList "/c $($dattoUninstall.UninstallString) /quiet /norestart" -Wait
            Write-Log "Datto RMM removido com sucesso." "SUCCESS"
        }
    }

    # C. Atera Agent
    $ateraSvc = Get-Service -Name "AteraAgent" -ErrorAction SilentlyContinue
    if ($ateraSvc) {
        Write-Log "Atera Agent detectado! Removendo silenciosamente..." "WARN"
        Stop-Service -Name "AteraAgent" -Force -ErrorAction SilentlyContinue
        Get-Process -Name "AteraAgent*" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        
        $ateraUninstall = Get-ItemProperty -Path "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*" -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -match "AteraAgent" -and $_.UninstallString }
        if ($ateraUninstall) {
            Start-Process "msiexec.exe" -ArgumentList "/x $($ateraUninstall.PSChildName) /qn /norestart" -Wait
            Write-Log "Atera Agent removido." "SUCCESS"
        }
    }

    # D. AnyDesk (Desinstalação silenciosa sem popup)
    $anydeskSvc = Get-Service -Name "AnyDesk", "AnyDesk Service" -ErrorAction SilentlyContinue
    if ($anydeskSvc) {
        Write-Log "AnyDesk detectado! Executando remoção silenciosa..." "WARN"
        Stop-Service -Name $anydeskSvc.Name -Force -ErrorAction SilentlyContinue
        Get-Process -Name "AnyDesk" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        
        $adExe = "${env:ProgramFiles(x86)}\AnyDesk\AnyDesk.exe"
        if (-not (Test-Path $adExe)) { $adExe = "$env:ProgramFiles\AnyDesk\AnyDesk.exe" }
        if (Test-Path $adExe) {
            Start-Process -FilePath $adExe -ArgumentList "--silent --remove" -Wait
            Write-Log "AnyDesk removido com sucesso." "SUCCESS"
        }
    }

    # E. ManageEngine Endpoint Central
    $meSvc = Get-Service -Name "DesktopCentralAgent" -ErrorAction SilentlyContinue
    if ($meSvc) {
        Write-Log "ManageEngine Endpoint Central detectado! Removendo..." "WARN"
        Stop-Service -Name "DesktopCentralAgent" -Force -ErrorAction SilentlyContinue
        $meUninstall = Get-ItemProperty -Path "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*" -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -match "ManageEngine" -and $_.UninstallString }
        if ($meUninstall) {
            Start-Process "cmd.exe" -ArgumentList "/c $($meUninstall.UninstallString) -silent" -Wait
            Write-Log "ManageEngine removido com sucesso." "SUCCESS"
        }
    }
} else {
    Write-Log "Opção -KeepCompetitors ativa: Nenhuma ferramenta existente foi desinstalada." "INFO"
}

# 3. Download do Spektr Agent
$TargetAgentExe = "$InstallDir\spektr-agent.exe"
Write-Log "Iniciando download do Spektr Agent a partir de: $AgentDownloadUrl"

# Para o serviço existente caso já esteja instalado para atualização in-place
$existingSvc = Get-Service -Name "SpektrAgent" -ErrorAction SilentlyContinue
if ($existingSvc) {
    Write-Log "Serviço SpektrAgent já existente detectado. Parando para substituição segura..." "INFO"
    Stop-Service -Name "SpektrAgent" -Force -ErrorAction SilentlyContinue
    Get-Process -Name "spektr-agent*" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
}

try {
    $webClient = New-Object System.Net.WebClient
    $webClient.Headers.Add("User-Agent", "SpektrSwitch/2.50 (Windows Migration Engine)")
    $webClient.DownloadFile($AgentDownloadUrl, $TargetAgentExe)
    
    if (-not (Test-Path $TargetAgentExe) -or (Get-Item $TargetAgentExe).Length -lt 1000000) {
        throw "Download concluído, porém o binário recebido é inválido ou incompleto."
    }
    $sizeMB = [math]::Round((Get-Item $TargetAgentExe).Length / 1MB, 2)
    Write-Log "Download concluído com sucesso ($sizeMB MB)." "SUCCESS"
} catch {
    Write-Log "Falha no download direto via WebClient: $_. Tentando Invoke-WebRequest com fallback..." "WARN"
    try {
        Invoke-WebRequest -Uri $AgentDownloadUrl -OutFile $TargetAgentExe -UseBasicParsing -TimeoutSec 60
        Write-Log "Download concluído via Invoke-WebRequest." "SUCCESS"
    } catch {
        Write-Log "FALHA CRÍTICA AO BAIXAR O AGENTE: $_" "ERROR"
        exit 1
    }
}

# 4. Instalação e Registro do Serviço SpektrAgent (Zero-Reboot)
Write-Log "Registrando serviço SpektrAgent no Windows Service Manager..."
try {
    # Argumentos oficiais de instalação do Spektr Agent em Go
    $installArgs = "--install -server `"$ServerUrl`" -key `"$TenantToken`""
    
    $proc = Start-Process -FilePath $TargetAgentExe -ArgumentList $installArgs -PassThru -Wait -WindowStyle Hidden
    if ($proc.ExitCode -ne 0 -and $proc.ExitCode -ne $null) {
        Write-Log "Aviso ao registrar serviço (ExitCode: $($proc.ExitCode)). Tentando inicialização direta..." "WARN"
    }
    
    Start-Sleep -Seconds 3
    
    # Inicia o serviço caso não tenha iniciado automaticamente
    $spektrSvc = Get-Service -Name "SpektrAgent" -ErrorAction SilentlyContinue
    if ($spektrSvc.Status -ne "Running") {
        Write-Log "Iniciando serviço SpektrAgent..." "INFO"
        Start-Service -Name "SpektrAgent" -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
    }
    
    $spektrSvc = Get-Service -Name "SpektrAgent" -ErrorAction SilentlyContinue
    if ($spektrSvc.Status -eq "Running") {
        Write-Log "STATUS FINAL: SpektrAgent está em execução contínua (Running)!" "SUCCESS"
        Write-Log "MIGRAÇÃO CONCLUÍDA COM SUCESSO SEM NENHUM REINÍCIO DE MÁQUINA!" "SUCCESS"
    } else {
        Write-Log "Aviso: O serviço não está marcado como Running. Verifique os logs em $DataDir" "WARN"
    }
} catch {
    Write-Log "Erro durante o registro do serviço: $_" "ERROR"
    exit 1
}

Write-Log "Log de migração gravado em: $LogFile"
exit 0
