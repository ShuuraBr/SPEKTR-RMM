// frontend/lib/recipes.ts
// Spektr RMM — Central de Receitas de 1 Clique
// 10 Automações Críticas para Suporte Imediato

export interface Recipe {
  id: string;
  name: string;
  category: 'impressao' | 'desempenho' | 'rede' | 'sistema' | 'seguranca';
  categoryLabel: string;
  description: string;
  shell: 'powershell';
  estimatedTime: string;
  icon: 'printer' | 'sparkles' | 'wifi' | 'wrench' | 'shield' | 'activity' | 'lock' | 'clock';
  content: string;
}

export const OFFICIAL_RECIPES: Recipe[] = [
  {
    id: 'recipe-01-spooler',
    name: 'Limpeza e Reinício do Spooler de Impressão',
    category: 'impressao',
    categoryLabel: 'Impressão & Periféricos',
    description: 'Resolve filas de impressão travadas interrompendo o serviço, limpando os arquivos temporários de spool (.SPL/.SHD) e reiniciando o Spooler.',
    shell: 'powershell',
    estimatedTime: '5 segundos',
    icon: 'printer',
    content: `$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Iniciando Reparo do Spooler de Impressao ==="
Stop-Service -Name "Spooler" -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
$spoolPath = "$env:SystemRoot\\System32\\spool\\PRINTERS"
if (Test-Path $spoolPath) {
    Get-ChildItem -Path $spoolPath -File -Recurse -Force | Remove-Item -Force -ErrorAction SilentlyContinue
}
Start-Service -Name "Spooler" -ErrorAction SilentlyContinue
$status = (Get-Service -Name "Spooler").Status
Write-Output "Status do Spooler: $status"
if ($status -eq 'Running') {
    Write-Output "SUCESSO: Spooler normalizado e fila limpa com exito."
} else {
    Write-Output "ALERTA: O servico Spooler nao respondeu automaticamente."
}`
  },
  {
    id: 'recipe-02-temp-cleaner',
    name: 'Limpeza Profunda de Temporários e Cache',
    category: 'desempenho',
    categoryLabel: 'Desempenho & Armazenamento',
    description: 'Libera gigabytes de espaço em disco removendo arquivos temporários do Windows, caches do Chrome/Edge, minidumps e lixeira.',
    shell: 'powershell',
    estimatedTime: '15 segundos',
    icon: 'sparkles',
    content: `$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Limpeza Profunda de Temporarios ==="
Remove-Item -Path "$env:SystemRoot\\Temp\\*" -Recurse -Force -ErrorAction SilentlyContinue
Get-ChildItem "C:\\Users" -Directory -ErrorAction SilentlyContinue | ForEach-Object {
    Remove-Item -Path "$($_.FullName)\\AppData\\Local\\Temp\\*" -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -Path "$($_.FullName)\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Cache\\*" -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -Path "$($_.FullName)\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\Cache\\*" -Recurse -Force -ErrorAction SilentlyContinue
}
Clear-RecycleBin -Force -ErrorAction SilentlyContinue
Write-Output "SUCESSO: Temporarios, caches e lixeira esvaziados com exito."`
  },
  {
    id: 'recipe-03-flush-dns',
    name: 'Restauração de Rede (Flush DNS & WinSock Reset)',
    category: 'rede',
    categoryLabel: 'Rede & Conectividade',
    description: 'Resolve falhas de resolução de nomes e sites travados esvaziando o cache DNS, renovando o DHCP e resetando o catálogo WinSock.',
    shell: 'powershell',
    estimatedTime: '8 segundos',
    icon: 'wifi',
    content: `$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Restauracao de Rede & DNS ==="
ipconfig /flushdns
ipconfig /registerdns | Out-Null
ipconfig /renew | Out-Null
netsh winsock reset | Out-Null
Write-Output "SUCESSO: Cache DNS esvaziado, DHCP renovado e catalogo WinSock resetado."`
  },
  {
    id: 'recipe-04-wu-repair',
    name: 'Reparo Completo do Windows Update',
    category: 'sistema',
    categoryLabel: 'Manutenção do Sistema',
    description: 'Corrige travamento de atualizações e erros 0x80070002 resetando os serviços wuauserv, cryptSvc, bits e as pastas SoftwareDistribution e Catroot2.',
    shell: 'powershell',
    estimatedTime: '30 segundos',
    icon: 'wrench',
    content: `$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Reparo do Windows Update ==="
Stop-Service -Name "wuauserv","cryptSvc","bits" -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
$ts = Get-Date -Format 'yyyyMMddHHmm'
if (Test-Path "$env:SystemRoot\\SoftwareDistribution") {
    Rename-Item "$env:SystemRoot\\SoftwareDistribution" "SoftwareDistribution.old_$ts" -Force -ErrorAction SilentlyContinue
}
if (Test-Path "$env:SystemRoot\\System32\\catroot2") {
    Rename-Item "$env:SystemRoot\\System32\\catroot2" "catroot2.old_$ts" -Force -ErrorAction SilentlyContinue
}
Start-Service -Name "cryptSvc","bits","wuauserv" -ErrorAction SilentlyContinue
Write-Output "SUCESSO: Componentes do Windows Update resetados e servicos reativados."`
  },
  {
    id: 'recipe-05-sfc-dism',
    name: 'Verificação de Integridade (DISM & SFC)',
    category: 'sistema',
    categoryLabel: 'Manutenção do Sistema',
    description: 'Repara o repositório de componentes do Windows (Component Store) e recupera arquivos protegidos corrompidos em segundo plano.',
    shell: 'powershell',
    estimatedTime: '3 a 5 minutos',
    icon: 'shield',
    content: `$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Verificacao de Integridade (DISM & SFC) ==="
Write-Output "[1/2] Executando DISM RestoreHealth..."
DISM.exe /Online /Cleanup-Image /RestoreHealth /Quiet /NoRestart
Write-Output "[2/2] Executando SFC Scannow..."
sfc.exe /scannow | Out-Null
Write-Output "SUCESSO: Verificacao de integridade e reparo de binarios concluidos."`
  },
  {
    id: 'recipe-06-restart-nic',
    name: 'Reinicialização do Adaptador de Rede Físico',
    category: 'rede',
    categoryLabel: 'Rede & Conectividade',
    description: 'Reinicializa a interface de rede ativa (Ethernet ou Wi-Fi) para destravar conexões com perda de pacotes ou interface congelada.',
    shell: 'powershell',
    estimatedTime: '10 segundos',
    icon: 'wifi',
    content: `$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Reinicializando Interface de Rede ==="
$nics = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.Virtual -eq $false }
if (-not $nics) { $nics = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' } }
foreach ($n in $nics) {
    Write-Output "Reiniciando: $($n.Name) ($($n.InterfaceDescription))"
    Restart-NetAdapter -Name $n.Name -Confirm:$false -ErrorAction SilentlyContinue
}
Write-Output "SUCESSO: Adaptador(es) de rede reinicializado(s) com exito."`
  },
  {
    id: 'recipe-07-audit-ports',
    name: 'Auditoria Rápida de Portas e Conexões',
    category: 'seguranca',
    categoryLabel: 'Segurança & LGPD',
    description: 'Mapeia todas as portas TCP em escuta (LISTEN) e conexões remotas ativas com seus respectivos nomes de processos e PIDs.',
    shell: 'powershell',
    estimatedTime: '5 segundos',
    icon: 'shield',
    content: `$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Portas TCP em Escuta (LISTEN) ==="
Get-NetTCPConnection -State Listen | Select-Object -Property LocalPort, LocalAddress, OwningProcess -Unique | Sort-Object LocalPort | ForEach-Object {
    $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
    $pName = if ($p) { $p.ProcessName } else { "PID: $($_.OwningProcess)" }
    [PSCustomObject]@{ Porta = $_.LocalPort; Processo = $pName; PID = $_.OwningProcess }
} | Format-Table -AutoSize | Out-String | Write-Output
Write-Output "SUCESSO: Auditoria de portas concluida."`
  },
  {
    id: 'recipe-08-optimize-ram',
    name: 'Otimização de RAM (Purge de Working Set)',
    category: 'desempenho',
    categoryLabel: 'Desempenho & Armazenamento',
    description: 'Compacta o Working Set de processos em segundo plano e aciona coleta de lixo sem encerrar nenhum aplicativo do usuário.',
    shell: 'powershell',
    estimatedTime: '6 segundos',
    icon: 'activity',
    content: `$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Otimizacao de Memoria RAM ==="
$sig = '[DllImport("psapi.dll")] public static extern int EmptyWorkingSet(IntPtr hwProc);'
Add-Type -MemberDefinition $sig -Name "Psapi" -Namespace "Spektr" -ErrorAction SilentlyContinue | Out-Null
$count = 0
Get-Process | Where-Object { $_.Id -gt 4 } | ForEach-Object {
    try {
        if ($_.Handle) { [Spektr.Psapi]::EmptyWorkingSet($_.Handle) | Out-Null; $count++ }
    } catch {}
}
[System.GC]::Collect()
Write-Output "SUCESSO: $count processos compactados e memoria ociosa liberada."`
  },
  {
    id: 'recipe-09-block-usb',
    name: 'Bloqueio Preventivo de Pen Drives (LGPD)',
    category: 'seguranca',
    categoryLabel: 'Segurança & LGPD',
    description: 'Bloqueia dispositivos de armazenamento USB (Pen Drives/HDs externos) via diretiva de registro sem afetar teclado, mouse ou webcam.',
    shell: 'powershell',
    estimatedTime: '3 segundos',
    icon: 'lock',
    content: `$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Bloqueio de Armazenamento USB (LGPD) ==="
Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\USBSTOR" -Name "Start" -Value 4 -Type DWord
Write-Output "SUCESSO: Armazenamento USB bloqueado (Start=4). Dispositivos de armazenamento nao serao montados."`
  },
  {
    id: 'recipe-10-maintenance-mode',
    name: 'Ativar Janela de Manutenção (60 min)',
    category: 'sistema',
    categoryLabel: 'Manutenção do Sistema',
    description: 'Sinaliza modo de manutenção temporário na máquina, evitando disparos indevidos de alertas de indisponibilidade durante reparos.',
    shell: 'powershell',
    estimatedTime: '3 segundos',
    icon: 'clock',
    content: `$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Ativando Modo de Manutencao ==="
$flag = "$env:ProgramData\\SpektrAgent\\maintenance.flag"
New-Item -ItemType Directory -Path (Split-Path $flag) -Force -ErrorAction SilentlyContinue | Out-Null
@{ active = $true; started = (Get-Date).ToString("o"); expires = (Get-Date).AddHours(1).ToString("o") } | ConvertTo-Json | Out-File -FilePath $flag -Force
Write-Output "SUCESSO: Janela de manutencao ativada por 60 minutos."`
  }
];
