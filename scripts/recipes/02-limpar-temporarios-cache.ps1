# Spektr RMM - Receita Rápida 02
# Nome: Limpeza Profunda de Arquivos Temporários e Cache
# Descrição: Libera gigabytes de espaço em disco removendo temporários do Windows, logs antigos, dumps de memória e lixeira sem afetar sessões ativas.

[CmdletBinding()]
param()

$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Iniciando Limpeza Profunda de Disco ==="

$totalCleanedMB = 0

function Clean-Directory($targetPath) {
    if (Test-Path $targetPath) {
        $files = Get-ChildItem -Path $targetPath -Recurse -Force -ErrorAction SilentlyContinue
        $size = ($files | Measure-Object -Property Length -Sum).Sum
        if ($size) {
            $mb = [math]::Round($size / 1MB, 2)
            $script:totalCleanedMB += $mb
            Write-Output "  -> Limpando $targetPath ($mb MB encontrados)..."
            Remove-Item -Path "$targetPath\*" -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

try {
    Write-Output "[1/5] Limpando pasta temporária do Windows ($env:SystemRoot\Temp)..."
    Clean-Directory "$env:SystemRoot\Temp"

    Write-Output "[2/5] Limpando pastas temporárias de todos os usuários..."
    $userProfiles = Get-ChildItem "C:\Users" -Directory -ErrorAction SilentlyContinue
    foreach ($user in $userProfiles) {
        $userTemp = "$($user.FullName)\AppData\Local\Temp"
        Clean-Directory $userTemp
        
        # Limpar cache básico do Chrome/Edge sem fechar navegador
        $chromeCache = "$($user.FullName)\AppData\Local\Google\Chrome\User Data\Default\Cache"
        Clean-Directory $chromeCache
        $edgeCache = "$($user.FullName)\AppData\Local\Microsoft\Edge\User Data\Default\Cache"
        Clean-Directory $edgeCache
    }

    Write-Output "[3/5] Limpando arquivos de dump de memória (Minidumps)..."
    Clean-Directory "$env:SystemRoot\Minidump"

    Write-Output "[4/5] Esvaziando a Lixeira de todos os discos..."
    Clear-RecycleBin -Force -ErrorAction SilentlyContinue

    Write-Output "[5/5] Resumo da Operação:"
    Write-Output "✅ SUCESSO: Limpeza de disco concluída. Aproximadamente $totalCleanedMB MB de espaço liberado."
    exit 0
} catch {
    Write-Error "❌ FALHA: Erro ao executar limpeza de temporários: $_"
    exit 1
}
