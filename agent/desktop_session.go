package main

import (
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"log"
	"os"
	"os/exec"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"
)


func (a *Agent) handleRemoteDesktop(sessionID, mode, operatorName string, monitorIdx, scale int) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("[RDP] PANIC in handleRemoteDesktop: %v", r)
		}
	}()
	log.Printf("[RDP] Session %s mode:%s monitor:%d scale:%d%%", sessionID, mode, monitorIdx, scale)
	log.Printf("[RDP] STEP1 goroutine started")
	defer func() {
		if r := recover(); r != nil {
			log.Printf("[RDP] PANIC handleRemoteDesktop: %v", r)
		}
		log.Printf("[RDP] handleRemoteDesktop exiting session=%s", sessionID)
	}()
	var hDesk uintptr
	if mode == "authorized" {
		// Exibir diálogo de autorização com branding Spektr na máquina do usuário
		msg := fmt.Sprintf("O operador %s solicita acesso visual remoto.\n\nDeseja autorizar?", operatorName)
		result := windowsMessageBox(msg, "Spektr RMM — Acesso Remoto")
		authorized := result == 6 // IDYES
		a.send(map[string]interface{}{"type": "rdp_auth_result", "payload": map[string]interface{}{"session_id": sessionID, "authorized": authorized}})
		if !authorized {
			return
		}
		log.Printf("[RDP] Acesso autorizado pelo usuário")
	} else {
		log.Printf("[RDP] Modo silencioso — sem notificação ao usuário")
	}
	// Aguardar informações de monitor do subprocess (até 2s).
	// Se não houver subprocess (modo autônomo em Session 1), enumera monitores reais diretamente!
	var monitors []RDPMonitorInfo
	var hasHelper bool
	if v, ok := captureHelpers.Load(sessionID); ok {
		hasHelper = true
		state := v.(*captureHelperState)
		select {
		case m := <-state.monitors:
			if len(m) > 0 {
				monitors = m
				log.Printf("[RDP] STEP2 monitors do subprocess: %d", len(monitors))
			}
		case <-time.After(2 * time.Second):
			monitors = safeEnumMonitors()
			log.Printf("[RDP] STEP2 timeout, usando monitor padrão")
		}
	} else {
		isSvc, _ := svc.IsWindowsService()
		if !isSvc {
			monitors = enumRDPMonitors()
		}
		if len(monitors) == 0 {
			monitors = safeEnumMonitors()
		}
		log.Printf("[RDP] STEP2 modo direto (sem helper), monitores detectados: %d", len(monitors))
	}
	if scale < 50 || scale > 100 {
		scale = 100
	}
	a.send(map[string]interface{}{"type": "rdp_ready", "payload": map[string]interface{}{"session_id": sessionID, "monitors": monitors}})
	log.Printf("[RDP] STEP3 rdp_ready sent (monitors=%d)", len(monitors))
	initQ := int64(82)
	if scale == 100 {
		initQ = 88
	}
	sess := &RDPSession{
		ID: sessionID, MonitorIdx: monitorIdx, Scale: scale,
		Running: true, StopChan: make(chan struct{}),
		HDesk: hDesk, Monitors: monitors, Quality: initQ, ForceKey: 1,
	}
	rdpSessions.Store(sessionID, sess)
	log.Printf("[RDP] STEP4 session stored, launching event-driven frame pipeline (helper=%v)", hasHelper)
	go func() {
		defer func() {
			if r := recover(); r != nil {
				log.Printf("[RDP] PANIC in frame goroutine: %v", r)
			}
			if hDesk != 0 {
				procCloseDesktop.Call(hDesk)
			}
		}()

		const (
			qualityMax  = 86
			qualityMin  = 52
			qualityStep = 8
			windowSize  = 16
			scaleMin    = 65 // Nunca cai para 25% pixelado!
			scaleStep   = 15
		)
		origScale := sess.Scale
		curScale := sess.Scale
		frameN, slowFrames := 0, 0
		var lastHealAt time.Time
		needHeal := false

		sendCapturedFrame := func(cf capturedFrame, helperState *captureHelperState) {
			// Flow-control fim-a-fim (anti-bufferbloat): se o browser ainda tem >= 3 frames pendentes
			// e respondeu ACK nos últimos 600ms, pula delta para não acumular segundos de fila TCP.
			if cf.isDelta {
				inFlight := atomic.LoadInt32(&sess.InFlight)
				lastAck := atomic.LoadInt64(&sess.LastAckUnix)
				nowMs := time.Now().UnixMilli()
				if inFlight >= 3 && lastAck > 0 && (nowMs-lastAck) < 600 {
					needHeal = true
					slowFrames++
					return
				}
				// Se passou > 600ms sem ACK (ex: browser antigo sem ACK), reseta janela para não travar
				if inFlight >= 3 && (lastAck == 0 || (nowMs-lastAck) >= 600) {
					atomic.StoreInt32(&sess.InFlight, 0)
				}
			}

			body := cf.rawBin
			if len(body) == 0 {
				body = encodeBinaryRDPBody(cf)
			}
			if len(body) == 0 {
				return
			}
			pkt := encodeBinaryRDPFrame(sessionID, body)
			if len(pkt) == 0 {
				return
			}

			sendStart := time.Now()
			sent := a.sendDroppableBinary(pkt)
			if sent {
				atomic.AddInt32(&sess.InFlight, 1)
				if !cf.isDelta {
					needHeal = false
				}
			} else {
				needHeal = true
			}
			if !sent || time.Since(sendStart) > 55*time.Millisecond {
				slowFrames++
			}
			// Cura de tiles perdidos com debounce rígido (>= 1.5s) — elimina tempestade de keyframes!
			if needHeal && time.Since(lastHealAt) >= 1500*time.Millisecond {
				lastHealAt = time.Now()
				needHeal = false
				atomic.StoreInt32(&sess.ForceKey, 1)
				if helperState != nil {
					q := int(atomic.LoadInt64(&sess.Quality))
					if q <= 0 {
						q = 74
					}
					if j, jerr := json.Marshal(map[string]int{"quality": q}); jerr == nil {
						_ = helperState.sendHelperCmd(0x05, j)
					}
				}
			}
			frameN++
			if frameN >= windowSize {
				quality := int(atomic.LoadInt64(&sess.Quality))
				newQuality := quality
				if slowFrames > windowSize/2 && quality > qualityMin {
					newQuality = quality - qualityStep
					if newQuality < qualityMin {
						newQuality = qualityMin
					}
				} else if slowFrames == 0 && quality < qualityMax {
					newQuality = quality + 5
					if newQuality > qualityMax {
						newQuality = qualityMax
					}
				}
				if newQuality != quality {
					atomic.StoreInt64(&sess.Quality, int64(newQuality))
					if helperState != nil {
						if j, jerr := json.Marshal(map[string]int{"quality": newQuality}); jerr == nil {
							helperState.sendHelperCmd(0x05, j)
						}
					}
				}
				newScale := curScale
				if slowFrames > windowSize/2 && quality <= qualityMin && curScale > scaleMin {
					newScale = curScale - scaleStep
					if newScale < scaleMin {
						newScale = scaleMin
					}
				} else if slowFrames == 0 && quality >= qualityMax && curScale < origScale {
					newScale = curScale + scaleStep
					if newScale > origScale {
						newScale = origScale
					}
				}
				if newScale != curScale {
					sess.mu.Lock()
					sess.Scale = newScale
					sess.mu.Unlock()
					if helperState != nil {
						if j, jerr := json.Marshal(map[string]int{"scale": newScale}); jerr == nil {
							helperState.sendHelperCmd(0x09, j)
						}
					}
					curScale = newScale
				}
				frameN, slowFrames = 0, 0
			}
		}

		// Caminho A: Subprocess Helper (Event-Driven puro — zero ticker duplicado de 67ms!)
		if v, ok := captureHelpers.Load(sessionID); ok {
			helperState := v.(*captureHelperState)
			for {
				select {
				case <-sess.StopChan:
					return
				case cf := <-helperState.frames:
					if !sess.Running {
						return
					}
					sendCapturedFrame(cf, helperState)
				}
			}
		}

		// Caminho B: Captura direta (Modo Autônomo Session 1 ou hDesk) com DXGI GPU -> GDI fallback
		ticker := time.NewTicker(20 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-sess.StopChan:
				return
			case <-ticker.C:
				if !sess.Running {
					return
				}
				sess.mu.RLock()
				mIdx := sess.MonitorIdx
				sc := sess.Scale
				sess.mu.RUnlock()
				curScale = sc
				q := int(atomic.LoadInt64(&sess.Quality))
				wantKey := atomic.SwapInt32(&sess.ForceKey, 0) == 1
				var cf capturedFrame
				var unchanged bool
				var err error
				if hDesk != 0 {
					var raw []byte
					var w, h int
					raw, w, h, err = captureScreenOnDesktop(hDesk, mIdx, sc, q)
					cf = capturedFrame{data: raw, w: w, h: h, engine: "gdi"}
				} else {
					cf, unchanged, err = captureDeltaSmart(mIdx, sc, q, wantKey)
				}
				if err != nil || unchanged {
					continue
				}
				sendCapturedFrame(cf, nil)
			}
		}
	}()
}

func (a *Agent) handleRDPInput(sessionID, inputType string, data map[string]interface{}) {
	// Prioritário: enviar ao subprocess (roda em Session 1, SendInput funciona)
	if v, ok := captureHelpers.Load(sessionID); ok {
		state := v.(*captureHelperState)
		cmd := map[string]interface{}{"input_type": inputType, "data": data}
		if j, err := json.Marshal(cmd); err == nil {
			if err2 := state.sendHelperCmd(0x03, j); err2 == nil {
				return // enviado com sucesso ao subprocess em Session 1
			}
		}
	}
	// Fallback: injectInput local (Session 0 — não funciona cross-session, mantido para debug)
	v, ok := rdpSessions.Load(sessionID)
	if !ok {
		return
	}
	sess := v.(*RDPSession)
	go func() {
		defer func() {
			if r := recover(); r != nil {
				log.Printf("[RDP] injectInput panic: %v", r)
			}
		}()
		if sess.HDesk != 0 {
			sendInputOnDesktop(sess.HDesk, inputType, data, sess)
		} else {
			injectInput(inputType, data, sess)
		}
	}()
}

func (a *Agent) stopRDPSession(sessionID string) {
	if sessionID != "" {
		if v, ok := rdpSessions.LoadAndDelete(sessionID); ok {
			sess := v.(*RDPSession)
			sess.Running = false
			sess.stopOnce.Do(func() {
				close(sess.StopChan)
			})
			return
		}
	}
	rdpSessions.Range(func(key, value interface{}) bool {
		rdpSessions.Delete(key)
		sess := value.(*RDPSession)
		sess.Running = false
		sess.stopOnce.Do(func() {
			close(sess.StopChan)
		})
		return true
	})
}

// handleRDPAck reduz a janela de frames em voo quando o browser confirma renderização no canvas.
func (a *Agent) handleRDPAck(sessionID string) {
	if v, ok := rdpSessions.Load(sessionID); ok {
		s := v.(*RDPSession)
		atomic.StoreInt64(&s.LastAckUnix, time.Now().UnixMilli())
		if cur := atomic.AddInt32(&s.InFlight, -1); cur < 0 {
			atomic.StoreInt32(&s.InFlight, 0)
		}
	}
}

func (a *Agent) changeRDPMonitor(sessionID string, monitorIdx int) {
	updateSess := func(s *RDPSession) {
		s.mu.Lock()
		s.MonitorIdx = monitorIdx
		s.mu.Unlock()
		atomic.StoreInt32(&s.ForceKey, 1)
	}
	updated := false
	if v, ok := rdpSessions.Load(sessionID); ok {
		updateSess(v.(*RDPSession))
		updated = true
	}
	if !updated {
		rdpSessions.Range(func(key, value interface{}) bool {
			updateSess(value.(*RDPSession))
			return true
		})
	}
	// Notificar subprocess para trocar o monitor capturado
	notifyHelper := func(state *captureHelperState) {
		cmd := map[string]interface{}{"monitor_idx": monitorIdx}
		if j, err := json.Marshal(cmd); err == nil {
			if err := state.sendHelperCmd(0x04, j); err != nil {
				log.Printf("[RDP] changeRDPMonitor: falha ao enviar cmd ao helper: %v", err)
			} else {
				log.Printf("[RDP] changeRDPMonitor: monitor_idx=%d enviado ao helper", monitorIdx)
			}
		}
	}
	if v, ok := captureHelpers.Load(sessionID); ok {
		notifyHelper(v.(*captureHelperState))
	} else {
		captureHelpers.Range(func(key, value interface{}) bool {
			notifyHelper(value.(*captureHelperState))
			return true
		})
	}
}

func (a *Agent) changeRDPQuality(sessionID string, scale int, quality int) {
	if scale < 50 || scale > 100 {
		scale = 100
	}
	if quality < 45 || quality > 95 {
		quality = 82
	}
	applySess := func(s *RDPSession) {
		s.mu.Lock()
		s.Scale = scale
		s.mu.Unlock()
		atomic.StoreInt64(&s.Quality, int64(quality))
		atomic.StoreInt32(&s.ForceKey, 1)
	}
	if v, ok := rdpSessions.Load(sessionID); ok {
		applySess(v.(*RDPSession))
	} else {
		rdpSessions.Range(func(_, value interface{}) bool {
			applySess(value.(*RDPSession))
			return true
		})
	}
	notifyHelper := func(state *captureHelperState) {
		if j, err := json.Marshal(map[string]int{"scale": scale}); err == nil {
			_ = state.sendHelperCmd(0x09, j)
		}
		if j, err := json.Marshal(map[string]int{"quality": quality}); err == nil {
			_ = state.sendHelperCmd(0x05, j)
		}
	}
	if v, ok := captureHelpers.Load(sessionID); ok {
		notifyHelper(v.(*captureHelperState))
	} else {
		captureHelpers.Range(func(_, value interface{}) bool {
			notifyHelper(value.(*captureHelperState))
			return true
		})
	}
	log.Printf("[RDP] Qualidade alterada ao vivo: scale=%d%% quality=%d", scale, quality)
}

// handleRDPChat entrega mensagem de chat do operador ao usuário local (via helper em Session 1 ou direto).
func (a *Agent) handleRDPChat(sessionID, sender, text string) {
	if strings.TrimSpace(text) == "" {
		return
	}
	if sender == "" {
		sender = "Suporte TI"
	}
	if v, ok := captureHelpers.Load(sessionID); ok {
		state := v.(*captureHelperState)
		if j, err := json.Marshal(map[string]string{"sender": sender, "text": text}); err == nil {
			_ = state.sendHelperCmd(0x0D, j)
		}
		return
	}
	// Modo autônomo (Session 1 direta)
	reply := showLocalChatPopup(sender, text)
	if strings.TrimSpace(reply) != "" {
		localUser := os.Getenv("USERNAME")
		if localUser == "" {
			localUser = "Usuário Local"
		}
		a.send(map[string]interface{}{
			"type": "rdp_chat",
			"payload": map[string]interface{}{
				"session_id": sessionID,
				"sender":     localUser,
				"text":       reply,
				"from":       "remote",
				"ts":         time.Now().UnixMilli(),
			},
		})
	}
}

// handleRDPInputLock trava/destrava teclado e mouse do usuário local sem ocultar a tela.
func (a *Agent) handleRDPInputLock(sessionID string, locked bool) {
	if v, ok := captureHelpers.Load(sessionID); ok {
		state := v.(*captureHelperState)
		if j, err := json.Marshal(map[string]bool{"locked": locked}); err == nil {
			_ = state.sendHelperCmd(0x0F, j)
		}
		return
	}
	var flag uintptr
	if locked {
		flag = 1
	}
	_, _, _ = procBlockInput.Call(flag)
	log.Printf("[RDP] Input lock alterado (direto): %v", locked)
}

// showLocalChatPopup exibe bolha WPF no canto inferior direito para o usuário local ler e responder ao operador.
// Dados são passados via variáveis de ambiente (nunca interpolados em script) para evitar injeção.
func showLocalChatPopup(sender, text string) string {
	ps := `$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
$sender = $env:SPEKTR_CHAT_SENDER
$msg = $env:SPEKTR_CHAT_TEXT
[xml]$x = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
  Title="Spektr RMM — Chat do Suporte" Width="370" SizeToContent="Height"
  WindowStyle="None" AllowsTransparency="True" Background="Transparent"
  Topmost="True" ShowInTaskbar="True" WindowStartupLocation="Manual">
  <Border Background="#0A1024" BorderBrush="#0E2E9B" BorderThickness="1.5" CornerRadius="14" Padding="14">
    <StackPanel>
      <DockPanel Margin="0,0,0,8">
        <TextBlock Name="LblSender" FontSize="12" FontWeight="Bold" Foreground="#60A5FA" VerticalAlignment="Center"/>
        <Button Name="BtnClose" Content="✕" DockPanel.Dock="Right" Background="Transparent" Foreground="#94A3B8" BorderThickness="0" Cursor="Hand" FontSize="12" Padding="4,0"/>
      </DockPanel>
      <Border Background="#111C3A" CornerRadius="10" Padding="10,8" Margin="0,0,0,10">
        <TextBlock Name="LblMsg" FontSize="13" Foreground="#F8FAFC" TextWrapping="Wrap"/>
      </Border>
      <Grid>
        <Grid.ColumnDefinitions>
          <ColumnDefinition Width="*"/>
          <ColumnDefinition Width="Auto"/>
        </Grid.ColumnDefinitions>
        <TextBox Name="TxtReply" Grid.Column="0" Background="#0F172A" Foreground="#F8FAFC" BorderBrush="#334155" BorderThickness="1" Padding="8,6" FontSize="12" Margin="0,0,8,0"/>
        <Button Name="BtnSend" Grid.Column="1" Content="Responder" Background="#00965E" Foreground="White" BorderThickness="0" Padding="12,6" FontWeight="SemiBold" FontSize="12" Cursor="Hand"/>
      </Grid>
    </StackPanel>
  </Border>
</Window>
"@
$r = New-Object System.Xml.XmlNodeReader $x
$w = [Windows.Markup.XamlReader]::Load($r)
$w.FindName("LblSender").Text = "💬 " + $sender + " (Suporte TI)"
$w.FindName("LblMsg").Text = $msg
$wa = [System.Windows.SystemParameters]::WorkArea
$w.Left = $wa.Right - 390
$w.Top = $wa.Bottom - 220
$script:out = ""
$w.FindName("BtnClose").Add_Click({ $w.Close() })
$sendAction = {
  $script:out = $w.FindName("TxtReply").Text
  $w.Close()
}
$w.FindName("BtnSend").Add_Click($sendAction)
$w.FindName("TxtReply").Add_KeyDown({ param($s,$e) if ($e.Key -eq 'Return') { & $sendAction } })
$t = New-Object System.Windows.Threading.DispatcherTimer
$t.Interval = [TimeSpan]::FromSeconds(45)
$t.Add_Tick({ $t.Stop(); $w.Close() })
$t.Start()
$w.ShowDialog() | Out-Null
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Write-Output $script:out`
	cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encodePowershellBase64(ps))
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	cmd.Env = append(os.Environ(), "SPEKTR_CHAT_SENDER="+sender, "SPEKTR_CHAT_TEXT="+text)
	out, err := cmd.Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}

// windowsUpdatePopup exibe um popup de atualização com botões "Depois" e "Atualizar agora"
// Retorna true se o usuário confirmou a atualização.

// windowsUpdateToast mostra notificação no canto inferior direito.
// Atualização automática ocorre em 60s mesmo sem interação.
func windowsUpdateToast(currentVer, newVer, signalFile string) {
	tmpFile := fmt.Sprintf(`C:\Windows\Temp\spektr_toast_%d.ps1`, time.Now().UnixNano())
	defer os.Remove(tmpFile)

	script := fmt.Sprintf(`# Spektr RMM — Toast de Atualização
Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName WindowsBase

[xml]$x = @"
<Window xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation'
  Width='340' Height='110' WindowStyle='None' ResizeMode='NoResize'
  AllowsTransparency='True' Background='Transparent'
  Topmost='True' ShowInTaskbar='False'>
  <Border Background='#1E293B' CornerRadius='12'
          BorderBrush='#F59E0B' BorderThickness='1' Margin='4'>
    <Border.Effect>
      <DropShadowEffect ShadowDepth='3' Color='Black' Opacity='0.5' BlurRadius='8'/>
    </Border.Effect>
    <Grid Margin='14,12'>
      <Grid.RowDefinitions>
        <RowDefinition Height='Auto'/>
        <RowDefinition Height='5'/>
        <RowDefinition Height='Auto'/>
        <RowDefinition Height='8'/>
        <RowDefinition Height='Auto'/>
      </Grid.RowDefinitions>
      <StackPanel Grid.Row='0' Orientation='Horizontal'>
        <TextBlock Text='Spektr RMM' FontSize='12' FontWeight='Bold' Foreground='#F59E0B'/>
        <TextBlock Text=' — Atualizacao disponivel' FontSize='12' Foreground='#64748B'/>
      </StackPanel>
      <StackPanel Grid.Row='2'>
        <TextBlock Foreground='#CBD5E1' FontSize='11'>
          <Run Text='%s  →  %s'/>
        </TextBlock>
        <TextBlock Foreground='#64748B' FontSize='10' Margin='0,2,0,0' Text='Atualizando automaticamente...'/>
      </StackPanel>
      <StackPanel Grid.Row='4' Orientation='Horizontal'>
        <Button Name='BtnNow' Content='Atualizar agora'
          Background='#F59E0B' Foreground='#0A0F1E' BorderThickness='0'
          Height='24' Padding='10,0' FontWeight='Bold' FontSize='11' Cursor='Hand'/>
        <TextBlock Name='TxtTimer' Text='  60s' Foreground='#475569'
          FontSize='11' VerticalAlignment='Center' Margin='8,0,0,0'/>
      </StackPanel>
    </Grid>
  </Border>
</Window>
"@

$r = New-Object System.Xml.XmlNodeReader $x
$w = [System.Windows.Markup.XamlReader]::Load($r)
Protect-LocalOverlay $w

# Posicionar canto inferior direito
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$w.Left = $wa.Right - 356
$w.Top  = $wa.Bottom - 128

$secs = 60
$dt = New-Object System.Windows.Threading.DispatcherTimer
$dt.Interval = [TimeSpan]::FromSeconds(1)
$dt.Add_Tick({
    $secs--
    $w.FindName('TxtTimer').Text = "  ${secs}s"
    if ($secs -le 0) { $dt.Stop(); $w.Close() }
})
$dt.Start()

$w.FindName('BtnNow').Add_Click({
    $dt.Stop()
    [System.IO.File]::WriteAllText('%s','now')
    $w.Close()
})

$w.ShowDialog() | Out-Null
`, currentVer, newVer, signalFile)

	// Escrever com BOM UTF-8 para garantir encoding correto
	bom := []byte{0xEF, 0xBB, 0xBF}
	os.WriteFile(tmpFile, append(bom, []byte(script)...), 0600)

	conSess, _, _ := procWTSGetActiveConsoleSessionId.Call()
	if conSess == 0xFFFFFFFF {
		return
	}

	if tok, err := getSessionToken(conSess); err == nil {
		desktopStr := "Winsta0\\Default"
		deskPtr, _ := syscall.UTF16PtrFromString(desktopStr)
		cmdStr := fmt.Sprintf(`powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%s"`, tmpFile)
		cmdPtr, _ := syscall.UTF16PtrFromString(cmdStr)
		var si STARTUPINFOW
		si.Cb = uint32(unsafe.Sizeof(si))
		si.Desktop = deskPtr
		var pi PROC_INFO
		if r3, _, _ := procCreateProcessAsUser.Call(
			uintptr(tok), 0, uintptr(unsafe.Pointer(cmdPtr)),
			0, 0, 0, 0x08000000, 0, 0,
			uintptr(unsafe.Pointer(&si)), uintptr(unsafe.Pointer(&pi)),
		); r3 != 0 {
			syscall.CloseHandle(tok)
			syscall.CloseHandle(syscall.Handle(pi.Thread))
			syscall.CloseHandle(syscall.Handle(pi.Process))
		}
		syscall.CloseHandle(tok)
	}
}

func encodePowershellBase64(script string) string {
	runes := utf16.Encode([]rune(script))
	b := make([]byte, len(runes)*2)
	for i, r := range runes {
		binary.LittleEndian.PutUint16(b[i*2:], r)
	}
	return base64.StdEncoding.EncodeToString(b)
}

func windowsMessageBox(message, title string) int {
	// Exibe diálogo WPF moderno com branding Spektr diretamente na sessão ativa do usuário
	xmlMsg := strings.NewReplacer(
		"&", "&amp;",
		"<", "&lt;",
		">", "&gt;",
		`"`, "&quot;",
		"\n", "&#10;",
	).Replace(message)

	script := `$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
[xml]$x = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
  Title="` + title + `" Height="270" Width="440"
  WindowStartupLocation="CenterScreen" Topmost="True"
  ResizeMode="NoResize" Background="#0A0F1E" FontFamily="Segoe UI">
  <Grid Margin="28,24,28,24">
    <Grid.RowDefinitions>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="14"/>
      <RowDefinition Height="*"/>
      <RowDefinition Height="20"/>
      <RowDefinition Height="Auto"/>
    </Grid.RowDefinitions>
    <StackPanel Grid.Row="0" Orientation="Horizontal">
      <Border Background="#F59E0B" Width="4" Margin="0,0,14,0" CornerRadius="2"/>
      <StackPanel>
        <TextBlock Text="Spektr RMM" FontSize="17" FontWeight="Bold" Foreground="#F59E0B"/>
        <TextBlock Text="Solicitação de acesso remoto" FontSize="11" Foreground="#475569"/>
      </StackPanel>
    </StackPanel>
    <Border Grid.Row="2" Background="#111827" CornerRadius="8" Padding="18,14">
      <TextBlock Text="` + xmlMsg + `" Foreground="#CBD5E1" FontSize="13" TextWrapping="Wrap" LineHeight="22"/>
    </Border>
    <StackPanel Grid.Row="4" Orientation="Horizontal" HorizontalAlignment="Right">
      <Button Name="BtnNo" Content="  Recusar  "
        Background="#1E293B" Foreground="#94A3B8" BorderBrush="#334155" BorderThickness="1"
        Height="38" MinWidth="110" Margin="0,0,10,0" FontSize="12" Cursor="Hand"/>
      <Button Name="BtnYes" Content="  Autorizar  "
        Background="#F59E0B" Foreground="#0A0F1E" BorderBrush="#F59E0B" BorderThickness="1"
        Height="38" MinWidth="120" FontWeight="Bold" FontSize="12" Cursor="Hand"/>
    </StackPanel>
  </Grid>
</Window>
"@
$r = New-Object System.Xml.XmlNodeReader $x
$w = [System.Windows.Markup.XamlReader]::Load($r)
Protect-LocalOverlay $w
$res = 7
$w.FindName('BtnYes').Add_Click({ $script:res = 6; $w.Close() })
$w.FindName('BtnNo').Add_Click({ $w.Close() })

# Timeout de 45 segundos para resposta
$timeoutTimer = New-Object System.Windows.Threading.DispatcherTimer
$timeoutTimer.Interval = [TimeSpan]::FromSeconds(45)
$timeoutTimer.Add_Tick({
  $timeoutTimer.Stop()
  $w.Close()
})
$timeoutTimer.Start()

$w.ShowDialog() | Out-Null
[System.Environment]::Exit($res)
`

	b64 := encodePowershellBase64(script)
	targetSession := getTargetUserSession()
	tok, err := getSessionToken(targetSession)
	if err != nil {
		var rawToken uintptr
		r1wts, _, _ := procWTSQueryUserToken.Call(targetSession, uintptr(unsafe.Pointer(&rawToken)))
		if r1wts != 0 && rawToken != 0 {
			var primary uintptr
			r2, _, _ := procDuplicateTokenEx.Call(rawToken, TOKEN_ALL_ACCESS, 0, SECURITY_IMPERSONATION, TOKEN_TYPE_PRIMARY, uintptr(unsafe.Pointer(&primary)))
			syscall.CloseHandle(syscall.Handle(rawToken))
			if r2 != 0 && primary != 0 {
				tok = syscall.Handle(primary)
				err = nil
			}
		}
	}

	cmdStr := fmt.Sprintf(`powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -EncodedCommand %s`, b64)

	if err == nil && tok != 0 {
		defer syscall.CloseHandle(tok)
		desktopStr := "Winsta0\\Default"
		deskPtr, _ := syscall.UTF16PtrFromString(desktopStr)
		cmdPtr, _ := syscall.UTF16PtrFromString(cmdStr)
		var si STARTUPINFOW
		si.Cb = uint32(unsafe.Sizeof(si))
		si.Desktop = deskPtr
		si.Flags = 0x00000001 // STARTF_USESHOWWINDOW
		si.Show = 0          // SW_HIDE
		var pi PROC_INFO
		const CREATE_NO_WINDOW = 0x08000000
		const CREATE_NEW_PROCESS_GROUP = 0x00000200
		if r3, _, _ := procCreateProcessAsUser.Call(
			uintptr(tok), 0, uintptr(unsafe.Pointer(cmdPtr)),
			0, 0, 0, CREATE_NO_WINDOW|CREATE_NEW_PROCESS_GROUP, 0, 0,
			uintptr(unsafe.Pointer(&si)), uintptr(unsafe.Pointer(&pi)),
		); r3 != 0 {
			proc := windows.Handle(pi.Process)
			_ = windows.CloseHandle(windows.Handle(pi.Thread))
			defer windows.CloseHandle(proc)
			_, _ = windows.WaitForSingleObject(proc, 60000)
			var exitCode uint32
			if errExit := windows.GetExitCodeProcess(proc, &exitCode); errExit == nil {
				log.Printf("[POPUP] Diálogo de autorização concluído com ExitCode: %d", exitCode)
				return int(exitCode)
			}
			return 7
		}
	}

	// Fallback para execução direta caso o agente esteja rodando em modo console interativo
	cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-EncodedCommand", b64)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000 | 0x00000200}
	if errRun := cmd.Run(); errRun == nil && cmd.ProcessState != nil {
		return cmd.ProcessState.ExitCode()
	}
	return 7
}



// DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, per winuser.h (defined as -4,
// sign-extended to the 64-bit HANDLE width Windows expects here).
const dpiAwarenessContextPerMonitorAwareV2 uintptr = 0xFFFFFFFFFFFFFFFC

// setDpiAwareness declares this process as per-monitor DPI aware. Without
// this, GDI screen capture (CreateDC("DISPLAY") + StretchBlt) on a
// multi-monitor setup with per-monitor scaling silently returns the
// primary monitor's content for every monitor — the capture "works" and
// enumeration is correct, but switching monitors never changes what's
// actually captured. Must be called once per process (parent service AND
// the capture-helper subprocess each need their own call — it's a runtime
// API call, not a manifest, so it isn't inherited across CreateProcess).
func setDpiAwareness() {
	if err := procSetProcessDpiAwarenessCtx.Find(); err == nil {
		if r, _, _ := procSetProcessDpiAwarenessCtx.Call(dpiAwarenessContextPerMonitorAwareV2); r != 0 {
			return
		}
	}
	// Fallback for Windows versions older than 1703 (no per-monitor-v2 API)
	if err := procSetProcessDPIAware.Find(); err == nil {
		procSetProcessDPIAware.Call()
	}
}

// safeEnumMonitors returns a default monitor without calling any desktop API.
// EnumDisplayMonitors (user32.dll) causes SEH exceptions in Session 0 (service)
// that cannot be caught by Go's recover(). Never call any display API here.
func safeEnumMonitors() []RDPMonitorInfo {
	return []RDPMonitorInfo{{Index: 0, Width: 1920, Height: 1080, Name: "Display 1"}}
}


