package main

import (
	"context"
	"fmt"
	"log"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

// deriveAPIBaseURL converte "wss://host/ws" -> "https://host" (ou "ws://..." -> "http://...").
func deriveAPIBaseURL(wsURL string) string {
	u, err := url.Parse(strings.TrimSpace(wsURL))
	if err != nil || u.Host == "" {
		s := strings.TrimSuffix(strings.TrimSpace(wsURL), "/ws")
		s = strings.Replace(s, "wss://", "https://", 1)
		s = strings.Replace(s, "ws://", "http://", 1)
		return strings.TrimRight(s, "/")
	}
	scheme := "https"
	if u.Scheme == "ws" || u.Scheme == "http" {
		scheme = "http"
	}
	return fmt.Sprintf("%s://%s", scheme, u.Host)
}

func psSingleQuoteEscape(s string) string {
	return strings.ReplaceAll(s, "'", "''")
}

// traySupervisorLoop garante que o ícone da bandeja ("Pedir Suporte TI") esteja ativo na sessão
// do colaborador logado. A instância única é garantida via Mutex Win32 ("Local\SpektrRmmTrayIcon").
func (a *Agent) traySupervisorLoop(ctx context.Context, runningAsService bool) {
	// Aguarda 12s após o boot para o Explorer da sessão do usuário terminar de carregar
	select {
	case <-ctx.Done():
		return
	case <-time.After(12 * time.Second):
	}

	spawnOnce := func() {
		apiBase := deriveAPIBaseURL(a.serverURL)
		if apiBase == "" || a.machineID == "" {
			return
		}
		hostname, _ := os.Hostname()
		if hostname == "" {
			hostname = a.machineID
		}
		exePath, err := os.Executable()
		if err != nil {
			return
		}

		if !runningAsService {
			cmd := exec.Command(exePath, "--tray-helper",
				url.QueryEscape(apiBase),
				url.QueryEscape(a.machineID),
				url.QueryEscape(a.apiKey),
				url.QueryEscape(hostname),
			)
			cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
			_ = cmd.Start()
			return
		}

		targetSession := getTargetUserSession()
		// O ícone da bandeja DEVE rodar com o token do usuário interativo para aparecer no Explorer dele
		dupToken, err := getSessionToken(targetSession)
		if err != nil {
			var rawToken uintptr
			r1, _, _ := procWTSQueryUserToken.Call(targetSession, uintptr(unsafe.Pointer(&rawToken)))
			if r1 == 0 {
				return
			}
			var primary uintptr
			r2, _, _ := procDuplicateTokenEx.Call(rawToken, TOKEN_ALL_ACCESS, 0, SECURITY_IMPERSONATION, TOKEN_TYPE_PRIMARY, uintptr(unsafe.Pointer(&primary)))
			syscall.CloseHandle(syscall.Handle(rawToken))
			if r2 == 0 {
				return
			}
			dupToken = syscall.Handle(primary)
		}
		defer syscall.CloseHandle(dupToken)

		desktopPtr, _ := syscall.UTF16PtrFromString("Winsta0\\Default")
		cmdStr := fmt.Sprintf(`"%s" --tray-helper %s %s %s %s`,
			exePath,
			url.QueryEscape(apiBase),
			url.QueryEscape(a.machineID),
			url.QueryEscape(a.apiKey),
			url.QueryEscape(hostname),
		)
		cmdPtr, _ := syscall.UTF16PtrFromString(cmdStr)

		var si STARTUPINFOW
		si.Cb = uint32(unsafe.Sizeof(si))
		si.Flags = 0x1 // STARTF_USESHOWWINDOW
		si.Show = 0    // SW_HIDE
		si.Desktop = desktopPtr
		var pi PROC_INFO
		const CREATE_NO_WINDOW = 0x08000000
		const CREATE_NEW_PROCESS_GROUP = 0x00000200
		r1, _, _ := procCreateProcessAsUser.Call(
			uintptr(dupToken), 0, uintptr(unsafe.Pointer(cmdPtr)),
			0, 0, 0, CREATE_NO_WINDOW|CREATE_NEW_PROCESS_GROUP, 0, 0,
			uintptr(unsafe.Pointer(&si)), uintptr(unsafe.Pointer(&pi)),
		)
		if r1 != 0 {
			syscall.CloseHandle(syscall.Handle(pi.Thread))
			syscall.CloseHandle(syscall.Handle(pi.Process))
		}
	}

	spawnOnce()
	ticker := time.NewTicker(90 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			spawnOnce()
		}
	}
}

// buildTrayPowerShellScript gera o script WPF/WinForms da bandeja do Windows ("Pedir Suporte TI").
func buildTrayPowerShellScript(apiBase, machineID, apiKey, hostname, version string) string {
	return fmt.Sprintf(`$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# Instância única por sessão do usuário
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\SpektrRmmTrayIcon', [ref]$createdNew)
if (-not $createdNew) { exit 0 }

Add-Type -AssemblyName System.Windows.Forms, System.Drawing, PresentationFramework, PresentationCore, WindowsBase

$apiBase   = '%s'
$machineId = '%s'
$agentKey  = '%s'
$hostName  = '%s'
$agentVer  = '%s'

# Criar ícone Spektr RMM em memória (#0E2E9B + raio #F59E0B)
$bmp = New-Object System.Drawing.Bitmap(32, 32)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 14, 46, 155))
$g.FillEllipse($bgBrush, 1, 1, 30, 30)
$penRing = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 0, 150, 94), 2)
$g.DrawEllipse($penRing, 2, 2, 28, 28)
$boltBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 245, 158, 11))
$pts = [System.Drawing.Point[]]@(
  (New-Object System.Drawing.Point(18, 5)),
  (New-Object System.Drawing.Point(9, 17)),
  (New-Object System.Drawing.Point(15, 17)),
  (New-Object System.Drawing.Point(13, 27)),
  (New-Object System.Drawing.Point(23, 14)),
  (New-Object System.Drawing.Point(17, 14))
)
$g.FillPolygon($boltBrush, $pts)
$g.Dispose()
$hIcon = $bmp.GetHicon()
$trayIconObj = [System.Drawing.Icon]::FromHandle($hIcon)

$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = $trayIconObj
$notify.Text = "Spektr RMM ($hostName) - Clique duplo para Suporte TI"
$notify.Visible = $true

function Capture-ScreenBase64 {
  try {
    $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $src = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
    $gr = [System.Drawing.Graphics]::FromImage($src)
    $gr.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
    $gr.Dispose()

    $maxW = 1280
    $outBmp = $src
    if ($src.Width -gt $maxW) {
      $newH = [int]($src.Height * ($maxW / $src.Width))
      $outBmp = New-Object System.Drawing.Bitmap($maxW, $newH)
      $g2 = [System.Drawing.Graphics]::FromImage($outBmp)
      $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g2.DrawImage($src, 0, 0, $maxW, $newH)
      $g2.Dispose()
      $src.Dispose()
    }

    $ms = New-Object System.IO.MemoryStream
    $jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
    $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]72)
    $outBmp.Save($ms, $jpegCodec, $encParams)
    $outBmp.Dispose()
    $b64 = [Convert]::ToBase64String($ms.ToArray())
    $ms.Dispose()
    return $b64
  } catch {
    return ''
  }
}

function Collect-QuickTelemetry {
  $ip = ''
  try {
    $ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1 -ExpandProperty IPAddress)
  } catch {}
  $os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
  $cpu = (Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1).LoadPercentage
  $ramTotalMB = if ($os) { [math]::Round($os.TotalVisibleMemorySize / 1024) } else { 0 }
  $ramFreeMB  = if ($os) { [math]::Round($os.FreePhysicalMemory / 1024) } else { 0 }
  $ramPct = if ($ramTotalMB -gt 0) { [math]::Round((($ramTotalMB - $ramFreeMB) / $ramTotalMB) * 100) } else { 0 }
  return @{
    hostname = $hostName
    username = $env:USERNAME
    ip = $ip
    cpu_pct = if ($cpu -ne $null) { [int]$cpu } else { 0 }
    ram_pct = [int]$ramPct
    ram_total_mb = [int]$ramTotalMB
    os = if ($os) { $os.Caption } else { 'Windows' }
    agent_version = $agentVer
  }
}

$script:formOpen = $false
function Show-SupportDialog {
  if ($script:formOpen) { return }
  $script:formOpen = $true
  try {
    [xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
  Title="Spektr RMM - Pedir Suporte TI" Height="510" Width="460"
  WindowStartupLocation="CenterScreen" ResizeMode="NoResize"
  Background="#000928" Foreground="#F8FAFC" Topmost="True">
  <Grid Margin="20">
    <Grid.RowDefinitions>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="*"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
    </Grid.RowDefinitions>

    <StackPanel Grid.Row="0" Margin="0,0,0,14">
      <TextBlock Text="⚡ Spektr RMM — Suporte TI" FontSize="17" FontWeight="Bold" Foreground="#FFFFFF"/>
      <TextBlock Text="Abra um chamado direto com a equipe de TI. Telemetria da máquina será anexada automaticamente." FontSize="11" Foreground="#94A3B8" TextWrapping="Wrap" Margin="0,4,0,0"/>
    </StackPanel>

    <StackPanel Grid.Row="1" Margin="0,0,0,10">
      <TextBlock Text="Seu Nome" FontSize="11" Foreground="#CBD5E1" Margin="0,0,0,4"/>
      <TextBox Name="TxtName" Height="32" Padding="8,5" Background="#0F172A" Foreground="#FFFFFF" BorderBrush="#334155"/>
    </StackPanel>

    <Grid Grid.Row="2" Margin="0,0,0,10">
      <Grid.ColumnDefinitions>
        <ColumnDefinition Width="2*"/>
        <ColumnDefinition Width="10"/>
        <ColumnDefinition Width="*"/>
      </Grid.ColumnDefinitions>
      <StackPanel Grid.Column="0">
        <TextBlock Text="Assunto" FontSize="11" Foreground="#CBD5E1" Margin="0,0,0,4"/>
        <TextBox Name="TxtSubject" Height="32" Padding="8,5" Background="#0F172A" Foreground="#FFFFFF" BorderBrush="#334155"/>
      </StackPanel>
      <StackPanel Grid.Column="2">
        <TextBlock Text="Urgência" FontSize="11" Foreground="#CBD5E1" Margin="0,0,0,4"/>
        <ComboBox Name="CmbPriority" Height="32" SelectedIndex="1">
          <ComboBoxItem Content="Baixa" Tag="low"/>
          <ComboBoxItem Content="Normal" Tag="normal"/>
          <ComboBoxItem Content="Alta" Tag="high"/>
          <ComboBoxItem Content="Crítica" Tag="critical"/>
        </ComboBox>
      </StackPanel>
    </Grid>

    <TextBlock Grid.Row="3" Text="Descreva o problema" FontSize="11" Foreground="#CBD5E1" Margin="0,0,0,4"/>
    <TextBox Name="TxtDesc" Grid.Row="4" AcceptsReturn="True" TextWrapping="Wrap" VerticalScrollBarVisibility="Auto"
      Padding="8" Background="#0F172A" Foreground="#FFFFFF" BorderBrush="#334155" Margin="0,0,0,10"/>

    <CheckBox Name="ChkScreen" Grid.Row="5" Content="Anexar captura da minha tela (ajuda o TI a resolver mais rápido)"
      IsChecked="True" Foreground="#E2E8F0" FontSize="11.5" Margin="0,0,0,14"/>

    <Grid Grid.Row="6">
      <Grid.ColumnDefinitions>
        <ColumnDefinition Width="*"/>
        <ColumnDefinition Width="Auto"/>
        <ColumnDefinition Width="Auto"/>
      </Grid.ColumnDefinitions>
      <TextBlock Name="LblStatus" Grid.Column="0" Text="" FontSize="11" Foreground="#F59E0B" VerticalAlignment="Center" TextWrapping="Wrap"/>
      <Button Name="BtnCancel" Grid.Column="1" Content="Cancelar" Width="88" Height="34" Margin="8,0"
        Background="#1E293B" Foreground="#CBD5E1" BorderThickness="0" Cursor="Hand"/>
      <Button Name="BtnSend" Grid.Column="2" Content="Enviar Chamado" Width="130" Height="34"
        Background="#00965E" Foreground="#FFFFFF" FontWeight="Bold" BorderThickness="0" Cursor="Hand"/>
    </Grid>
  </Grid>
</Window>
"@
    $reader = New-Object System.Xml.XmlNodeReader $xaml
    $win = [System.Windows.Markup.XamlReader]::Load($reader)
    $txtName    = $win.FindName('TxtName')
    $txtSubject = $win.FindName('TxtSubject')
    $cmbPrio    = $win.FindName('CmbPriority')
    $txtDesc    = $win.FindName('TxtDesc')
    $chkScreen  = $win.FindName('ChkScreen')
    $lblStatus  = $win.FindName('LblStatus')
    $btnCancel  = $win.FindName('BtnCancel')
    $btnSend    = $win.FindName('BtnSend')

    $txtName.Text = $env:USERNAME
    $btnCancel.Add_Click({ $win.Close() })

    $btnSend.Add_Click({
      $subj = $txtSubject.Text.Trim()
      if ([string]::IsNullOrWhiteSpace($subj)) {
        $lblStatus.Text = 'Informe um assunto.'
        return
      }
      $btnSend.IsEnabled = $false
      $lblStatus.Text = 'Enviando chamado...'

      $shot = ''
      if ($chkScreen.IsChecked) {
        $win.Opacity = 0
        Start-Sleep -Milliseconds 250
        $shot = Capture-ScreenBase64
        $win.Opacity = 1
      }

      $prioTag = 'normal'
      if ($cmbPrio.SelectedItem -and $cmbPrio.SelectedItem.Tag) { $prioTag = $cmbPrio.SelectedItem.Tag.ToString() }
      $tel = Collect-QuickTelemetry
      $payload = @{
        machine_id     = $machineId
        hostname       = $hostName
        requester_name = if ([string]::IsNullOrWhiteSpace($txtName.Text)) { $env:USERNAME } else { $txtName.Text.Trim() }
        subject        = $subj
        description    = $txtDesc.Text.Trim()
        priority       = $prioTag
        screenshot_b64 = $shot
        telemetry      = $tel
      }
      $json = $payload | ConvertTo-Json -Depth 5 -Compress
      $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
      try {
        $resp = Invoke-RestMethod -Uri "$apiBase/api/tickets/from-agent" -Method Post -Headers @{ 'X-Agent-Key' = $agentKey } -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 20
        $tNum = if ($resp.ticket_number) { $resp.ticket_number } else { 'OK' }
        $nl = [Environment]::NewLine
        [System.Windows.MessageBox]::Show("Chamado $tNum aberto com sucesso!$nl" + 'A equipe de TI ja foi notificada.', 'Spektr RMM - Suporte TI', 'OK', 'Information') | Out-Null
        $win.Close()
      } catch {
        $lblStatus.Text = "Falha ao enviar: $($_.Exception.Message)"
        $btnSend.IsEnabled = $true
      }
    })

    $win.ShowDialog() | Out-Null
  } finally {
    $script:formOpen = $false
  }
}

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$itemHelp = $menu.Items.Add('🆘 Pedir Suporte TI')
$itemHelp.Font = New-Object System.Drawing.Font($itemHelp.Font, [System.Drawing.FontStyle]::Bold)
$itemHelp.Add_Click({ Show-SupportDialog })

$itemCopy = $menu.Items.Add('📋 Copiar ID da Máquina')
$itemCopy.Add_Click({
  [System.Windows.Forms.Clipboard]::SetText("$hostName ($machineId)")
  $notify.ShowBalloonTip(3000, 'Spektr RMM', "Copiado: $hostName ($machineId)", [System.Windows.Forms.ToolTipIcon]::Info)
})

$menu.Items.Add('-') | Out-Null
$itemVer = $menu.Items.Add("🟢 Spektr RMM v$agentVer • Online")
$itemVer.Enabled = $false

$notify.ContextMenuStrip = $menu
$notify.Add_DoubleClick({ Show-SupportDialog })

$appCtx = New-Object System.Windows.Forms.ApplicationContext
[System.Windows.Forms.Application]::Run($appCtx)
$notify.Visible = $false
$notify.Dispose()
$mutex.ReleaseMutex()
`,
		psSingleQuoteEscape(apiBase),
		psSingleQuoteEscape(machineID),
		psSingleQuoteEscape(apiKey),
		psSingleQuoteEscape(hostname),
		psSingleQuoteEscape(version),
	)
}

// runTrayHelperMode executa o ícone da bandeja do Windows na sessão interativa do colaborador.
func runTrayHelperMode(apiBase, machineID, apiKey, hostname string) {
	script := buildTrayPowerShellScript(apiBase, machineID, apiKey, hostname, AgentVersion)
	b64 := encodePowershellBase64(script)
	cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-STA", "-EncodedCommand", b64)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	if err := cmd.Run(); err != nil {
		log.Printf("[TRAY] encerrado: %v", err)
	}
}
