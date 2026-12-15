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
// consultando as impressoras locais, o(s) Print Server(s) detectados em \\<servidor>\<share> e o DNS/AD.
func collectWindowsPrinterIPNames() map[string]string {
	out := map[string]string{}
	psScript := `$ErrorActionPreference = 'SilentlyContinue'
$map = @{}
function Add-MapFromHost([string]$srv) {
  $ports = if ($srv) { Get-PrinterPort -ComputerName $srv } else { Get-PrinterPort }
  $portIp = @{}
  foreach ($pt in $ports) {
    if ($pt.PrinterHostAddress) { $portIp[$pt.Name] = $pt.PrinterHostAddress }
    elseif ($pt.Name -match '(\d{1,3}(?:\.\d{1,3}){3})') { $portIp[$pt.Name] = $Matches[1] }
  }
  $printers = if ($srv) { Get-Printer -ComputerName $srv } else { Get-Printer }
  foreach ($pr in $printers) {
    $label = if ($pr.ShareName) { $pr.ShareName } else { $pr.Name }
    if ($label -match '^\\\\[^\\]+\\(.+)$') { $label = $Matches[1] }
    $ip = $portIp[$pr.PortName]
    if (-not $ip -and $pr.PortName -match '(\d{1,3}(?:\.\d{1,3}){3})') { $ip = $Matches[1] }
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
Add-MapFromHost ''
$servers = @()
foreach ($lp in (Get-Printer)) {
  if ($lp.Name -match '^\\\\([^\\]+)\\') {
    $s = $Matches[1]
    if ($servers -notcontains $s) { $servers += $s }
  }
}
foreach ($s in $servers) { Add-MapFromHost $s }
$map | ConvertTo-Json -Compress`

	raw, err := execTimeout(7*time.Second, "powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowershellBase64(psScript))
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
// Event ID 307 (últimas 48h) com usuário, máquina, impressora, documento e quantidade exata de páginas.
func collectRecentPrintJobs(maxEvents int) []PrintJobRecord {
	if maxEvents <= 0 || maxEvents > 300 {
		maxEvents = 150
	}
	// Garante que o log operacional do Spooler esteja habilitado (requer SYSTEM/Admin; silencioso se já ativo)
	_, _ = execTimeout(3*time.Second, "wevtutil.exe", "sl", "Microsoft-Windows-PrintService/Operational", "/e:true")

	ipByPrinter := map[string]string{}
	for ip, name := range collectWindowsPrinterIPNames() {
		ipByPrinter[strings.ToLower(strings.TrimSpace(name))] = ip
	}

	psScript := `$ErrorActionPreference = 'SilentlyContinue'
$since = (Get-Date).AddHours(-48)
$evts = Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-PrintService/Operational'; Id = 307; StartTime = $since } -MaxEvents 150
$out = @()
foreach ($e in $evts) {
  $xml = [xml]$e.ToXml()
  $ud = $xml.Event.UserData.DocumentPrinted
  if (-not $ud) { continue }
  $pages = 0
  [int]::TryParse([string]$ud.Param8, [ref]$pages) | Out-Null
  if ($pages -le 0) { $pages = 1 }
  $out += [PSCustomObject]@{
    event_record_id = [int64]$e.RecordId
    document_name   = [string]$ud.Param2
    user_name       = [string]$ud.Param3
    source_machine  = ([string]$ud.Param4).TrimStart('\')
    printer_name    = [string]$ud.Param5
    printer_ip      = [string]$ud.Param6
    pages           = $pages
    printed_at      = $e.TimeCreated.ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss')
  }
}
if ($out.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject @($out) -Compress }`

	raw, err := execTimeout(12*time.Second, "powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowershellBase64(psScript))
	if err != nil || len(raw) < 2 {
		return nil
	}
	var jobs []PrintJobRecord
	if err := json.Unmarshal([]byte(strings.TrimSpace(string(raw))), &jobs); err != nil {
		return nil
	}
	for i := range jobs {
		// Normaliza IP a partir do Param6 (ex: "192.168.3.185_1") ou do mapa do Print Server
		if m := ipv4ExtractRe.FindStringSubmatch(jobs[i].PrinterIP); len(m) > 1 {
			jobs[i].PrinterIP = m[1]
		} else if ip, ok := ipByPrinter[strings.ToLower(strings.TrimSpace(jobs[i].PrinterName))]; ok {
			jobs[i].PrinterIP = ip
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
