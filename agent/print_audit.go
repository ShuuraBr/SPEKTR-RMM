package main

import (
	"encoding/json"
	"net"
	"regexp"
	"strings"
	"time"
)

type PrintJobRecord struct {
	EventRecordID int64  `json:"event_record_id"`
	PrinterName   string `json:"printer_name"`
	PrinterIP     string `json:"printer_ip"`
	UserName      string `json:"user_name"`
	SourceMachine string `json:"source_machine"`
	DocumentName  string `json:"document_name"`
	Pages         int    `json:"pages"`
	PrintedAt     string `json:"printed_at"`
}

var ipv4ExtractRe = regexp.MustCompile(`\b(\d{1,3}(?:\.\d{1,3}){3})\b`)

// isGenericPrinterName identifica nomes genéricos de fábrica (ex: BRN3C2AF45CCE63, NPI..., EPSON..., NAO-SEI)
// para que possamos priorizar o nome amigável oficial do Print Server / AD / DNS.
func isGenericPrinterName(name string) bool {
	n := strings.TrimSpace(strings.ToUpper(name))
	if n == "" || n == "NAO-SEI" || n == "DESCRICAO" || strings.HasPrefix(n, "IMPRESSORA ") {
		return true
	}
	for _, pfx := range []string{"BRN", "BRW", "NPI", "EPSON", "KM", "RICOH", "XEROX", "LEXMARK", "CANON", "HP"} {
		if strings.HasPrefix(n, pfx) && len(n) >= len(pfx)+6 {
			return true
		}
	}
	return false
}

// collectWindowsPrinterIPNames descobre automaticamente nomes oficiais de impressoras (ex: IMP-ADM-01)
// consultando as impressoras locais, o registro HKLM (WSD/PRINTENUM/CSR — funciona como SYSTEM),
// o(s) Print Server(s) detectados em \\<servidor>\<share> e o DNS/AD.
func collectWindowsPrinterIPNames() map[string]string {
	out := map[string]string{}
	psScript := `$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$map = @{}
$servers = @()
function Add-Server([string]$s) {
  if ($s -and ($servers -notcontains $s)) { $servers += $s }
}
function Extract-IP([string]$s) {
  if ($s -and $s -match '\b(\d{1,3}(?:\.\d{1,3}){3})\b') { return $Matches[1] }
  return $null
}
function Add-MapFromHost([string]$srv) {
  $ports = if ($srv) { Get-PrinterPort -ComputerName $srv } else { Get-PrinterPort }
  $portIp = @{}
  foreach ($pt in $ports) {
    $ip = Extract-IP $pt.PrinterHostAddress
    if (-not $ip) { $ip = Extract-IP $pt.Name }
    if ($ip) { $portIp[$pt.Name] = $ip }
  }
  $printers = if ($srv) { Get-Printer -ComputerName $srv } else { Get-Printer }
  foreach ($pr in $printers) {
    if ($pr.Name -match '^\\\\([^\\]+)\\') { Add-Server $Matches[1] }
    $label = if ($pr.ShareName) { $pr.ShareName } else { $pr.Name }
    if ($label -match '^\\\\[^\\]+\\(.+)$') { $label = $Matches[1] }
    $ip = $portIp[$pr.PortName]
    if (-not $ip) { $ip = Extract-IP $pr.PortName }
    if (-not $ip -and $pr.PortName -and $pr.PortName -notmatch '^(PORTPROMPT|FILE|LPT|COM|WSD|nul|SHRFAX)') {
      try {
        $addrs = [System.Net.Dns]::GetHostAddresses($pr.PortName) | Where-Object { $_.AddressFamily -eq 'InterNetwork' }
        if ($addrs) { $ip = $addrs[0].IPAddressToString }
      } catch {}
    }
    if ($ip -and $label -and $label -notmatch 'Microsoft|OneNote|Fax|PDF|XPS') {
      $map[$ip] = $label.Trim()
    }
  }
}
Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Enum\SWD\PRINTENUM' | ForEach-Object {
  $p = Get-ItemProperty $_.PSPath
  if ($p.FriendlyName -match '^\\\\([^\\]+)\\') { Add-Server $Matches[1] }
}
Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Print\Providers\Client Side Rendering Print Provider\Servers' | ForEach-Object {
  Add-Server $_.PSChildName
}
Add-MapFromHost ''
foreach ($s in $servers) { Add-MapFromHost $s }
$map | ConvertTo-Json -Compress`

	raw, err := execTimeout(8*time.Second, "powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowershellBase64(psScript))
	if err == nil && len(raw) > 2 {
		_ = json.Unmarshal([]byte(strings.TrimSpace(string(raw))), &out)
	}
	return out
}

// resolvePrinterPTR tenta resolver nome amigável via DNS reverso quando não encontrado no Print Server.
func resolvePrinterPTR(ip string) string {
	names, err := net.LookupAddr(ip)
	if err != nil || len(names) == 0 {
		return ""
	}
	host := strings.TrimSuffix(strings.TrimSpace(names[0]), ".")
	if idx := strings.Index(host, "."); idx > 0 {
		host = host[:idx]
	}
	if isGenericPrinterName(host) {
		return ""
	}
	return host
}

// collectRecentPrintJobs ativa o log nativo PrintService/Operational (se necessário) e coleta eventos
// Event ID 307 (últimos 7 dias) resolvendo portas WSD/IPP, Standard TCP/IP, GUIDs CSR e Print Servers
// diretamente via HKLM + Spooler em uma única execução PowerShell (funciona como LOCAL SYSTEM).
func collectRecentPrintJobs(maxEvents int) []PrintJobRecord {
	if maxEvents <= 0 || maxEvents > 300 {
		maxEvents = 200
	}
	// Garante que o log operacional do Spooler esteja habilitado (requer SYSTEM/Admin; silencioso se já ativo)
	_, _ = execTimeout(3*time.Second, "wevtutil.exe", "sl", "Microsoft-Windows-PrintService/Operational", "/e:true")

	psScript := `$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$portToIp = @{}
$nameToIp = @{}
$guidToName = @{}
$servers = @()

function Add-Server([string]$s) {
  if ($s -and ($servers -notcontains $s)) { $servers += $s }
}
function Extract-IP([string]$s) {
  if ($s -and $s -match '\b(\d{1,3}(?:\.\d{1,3}){3})\b') { return $Matches[1] }
  return $null
}
function Set-NameIp([string]$n, [string]$ip) {
  if (-not $n -or -not $ip) { return }
  $k = $n.Trim().ToLower()
  if ($k) { $nameToIp[$k] = $ip }
  if ($k -match '^\\\\[^\\]+\\(.+)$') {
    $nameToIp[$Matches[1].Trim()] = $ip
  }
}

# 1. HKLM SWD\PRINTENUM (WSD ports, IPP ports, e {GUID} CSR printers — visível sob LOCAL SYSTEM)
Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Enum\SWD\PRINTENUM' | ForEach-Object {
  $key = $_.PSChildName
  $p = Get-ItemProperty $_.PSPath
  $fn = [string]$p.FriendlyName
  $ip = Extract-IP ([string]$p.LocationInformation)
  if ($fn -match '^\\\\([^\\]+)\\') { Add-Server $Matches[1] }
  if ($key -match '^\{[0-9A-Fa-f-]+\}$' -and $fn) {
    $guidToName[$key.ToLower()] = $fn.Trim()
  }
  if ($ip) {
    $portToIp[$key.ToLower()] = $ip
    if ($fn) { Set-NameIp $fn $ip }
    if ($key -match '^\{[0-9A-Fa-f-]+\}$') { $nameToIp[$key.ToLower()] = $ip }
  }
}

# 2. HKLM WSD Port -> Printer UUID -> DAFWSDProvider (fallback caso PRINTENUM não tenha LocationInformation)
$uuidToIp = @{}
Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Enum\SWD\DAFWSDProvider' | ForEach-Object {
  $p = Get-ItemProperty $_.PSPath
  $ip = Extract-IP ([string]$p.LocationInformation)
  if ($ip -and $_.PSChildName -match 'urn:uuid:([0-9A-Fa-f-]+)') {
    $uuidToIp[$Matches[1].ToLower()] = $ip
  }
}
Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Control\Print\Monitors\WSD Port\Ports' | ForEach-Object {
  $p = Get-ItemProperty $_.PSPath
  $u = [string]$p.'Printer UUID'
  if ($u -and $uuidToIp[$u.ToLower()]) {
    $portToIp[$_.PSChildName.ToLower()] = $uuidToIp[$u.ToLower()]
  }
}

# 3. HKLM Standard TCP/IP Port (direto no registro, funciona como SYSTEM)
Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Control\Print\Monitors\Standard TCP/IP Port\Ports' | ForEach-Object {
  $p = Get-ItemProperty $_.PSPath
  $ip = Extract-IP ([string]$p.IPAddress)
  if (-not $ip) { $ip = Extract-IP ([string]$p.HostName) }
  if (-not $ip) { $ip = Extract-IP $_.PSChildName }
  if ($ip) { $portToIp[$_.PSChildName.ToLower()] = $ip }
}

# 4. Servidores de impressão conhecidos no CSR (HKLM)
Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Print\Providers\Client Side Rendering Print Provider\Servers' | ForEach-Object {
  Add-Server $_.PSChildName
}

# 5. Get-Printer / Get-PrinterPort local + Print Servers descobertos
function Index-Host([string]$srv) {
  $ports = if ($srv) { Get-PrinterPort -ComputerName $srv } else { Get-PrinterPort }
  foreach ($pt in $ports) {
    $ip = Extract-IP ([string]$pt.PrinterHostAddress)
    if (-not $ip) { $ip = Extract-IP ([string]$pt.Name) }
    if ($ip) { $portToIp[$pt.Name.ToLower()] = $ip }
  }
  $printers = if ($srv) { Get-Printer -ComputerName $srv } else { Get-Printer }
  foreach ($pr in $printers) {
    if ($pr.Name -match '^\\\\([^\\]+)\\') { Add-Server $Matches[1] }
    $pname = [string]$pr.PortName
    $ip = if ($pname) { $portToIp[$pname.ToLower()] } else { $null }
    if (-not $ip) { $ip = Extract-IP $pname }
    if ($ip) {
      Set-NameIp ([string]$pr.Name) $ip
      if ($pr.ShareName) {
        Set-NameIp ([string]$pr.ShareName) $ip
        if ($srv) { Set-NameIp ("\\$srv\$($pr.ShareName)") $ip }
      }
    }
  }
}
Index-Host ''
foreach ($s in $servers) { Index-Host $s }

# 6. Coleta Event ID 307 (últimos 7 dias)
$since = (Get-Date).AddDays(-7)
$evts = Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-PrintService/Operational'; Id = 307; StartTime = $since } -MaxEvents 200
$out = @()
foreach ($e in $evts) {
  $xml = [xml]$e.ToXml()
  $ud = $xml.Event.UserData.DocumentPrinted
  if (-not $ud) { continue }
  $pages = 0
  [int]::TryParse([string]$ud.Param8, [ref]$pages) | Out-Null
  if ($pages -le 0) { $pages = 1 }

  $rawName = ([string]$ud.Param5).Trim()
  $rawPort = ([string]$ud.Param6).Trim()
  $resolvedName = $rawName
  if ($rawName -match '^\{[0-9A-Fa-f-]+\}$' -and $guidToName[$rawName.ToLower()]) {
    $resolvedName = $guidToName[$rawName.ToLower()]
  }

  $ip = Extract-IP $rawPort
  if (-not $ip -and $rawPort) { $ip = $portToIp[$rawPort.ToLower()] }
  if (-not $ip -and $rawName) { $ip = $nameToIp[$rawName.ToLower()] }
  if (-not $ip -and $resolvedName) { $ip = $nameToIp[$resolvedName.ToLower()] }
  if (-not $ip -and $resolvedName -match '^\\\\[^\\]+\\(.+)$') {
    $ip = $nameToIp[$Matches[1].Trim().ToLower()]
  }

  $cleanName = $resolvedName
  if ($cleanName -match '^\\\\[^\\]+\\(.+)$') { $cleanName = $Matches[1].Trim() }

  $out += [PSCustomObject]@{
    event_record_id = [int64]$e.RecordId
    document_name   = [string]$ud.Param2
    user_name       = [string]$ud.Param3
    source_machine  = ([string]$ud.Param4).TrimStart('\')
    printer_name    = $cleanName
    printer_ip      = if ($ip) { $ip } else { '' }
    pages           = $pages
    printed_at      = $e.TimeCreated.ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss')
  }
}
if ($out.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject @($out) -Compress }`

	raw, err := execTimeout(15*time.Second, "powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowershellBase64(psScript))
	if err != nil || len(raw) < 2 {
		return nil
	}
	var jobs []PrintJobRecord
	if err := json.Unmarshal([]byte(strings.TrimSpace(string(raw))), &jobs); err != nil {
		return nil
	}
	for i := range jobs {
		if m := ipv4ExtractRe.FindStringSubmatch(jobs[i].PrinterIP); len(m) > 1 {
			jobs[i].PrinterIP = m[1]
		} else {
			jobs[i].PrinterIP = ""
		}
		if len(jobs[i].DocumentName) > 180 {
			jobs[i].DocumentName = jobs[i].DocumentName[:180]
		}
	}
	return jobs
}

func (a *Agent) sendPrintJobsReport() {
	jobs := collectRecentPrintJobs(150)
	if len(jobs) == 0 {
		return
	}
	a.send(map[string]interface{}{
		"type": "print_jobs_report",
		"payload": map[string]interface{}{
			"machine_id": a.machineID,
			"jobs":       jobs,
		},
	})
}
