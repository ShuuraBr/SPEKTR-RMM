package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"golang.org/x/sys/windows"
	"image"
	"image/jpeg"
	"io"
	"log"
	"math"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"
)

// ─── Subprocess capture state ────────────────────────────────────────────────
type STARTUPINFOW struct {
	Cb      uint32
	_       *uint16
	Desktop *uint16
	_       *uint16
	X, Y    uint32
	XS, YS  uint32
	XC, YC  uint32
	Fill    uint32
	Flags   uint32
	Show    uint16
	_       uint16
	_       *byte
	StdIn   uintptr
	StdOut  uintptr
	StdErr  uintptr
}
type PROC_INFO struct {
	Process uintptr
	Thread  uintptr
	PID     uint32
	TID     uint32
}
type captureHelperState struct {
	ln       net.Listener
	conn     net.Conn   // conexão TCP com subprocess (para enviar input)
	wMu      sync.Mutex // protege escritas em conn
	frames   chan capturedFrame
	monitors chan []RDPMonitorInfo
	stop     chan struct{}
	stopOnce sync.Once
	hProcess uintptr
	pid      uint32
}

// sendHelperCmd envia um comando ao subprocess via TCP (thread-safe)
// Tipos: 0x03=input, 0x04=monitor_change
func (s *captureHelperState) sendHelperCmd(msgType byte, data []byte) error {
	s.wMu.Lock()
	defer s.wMu.Unlock()
	if s.conn == nil {
		return fmt.Errorf("sem conexão TCP com helper")
	}
	buf := make([]byte, 5+len(data))
	buf[0] = msgType
	binary.BigEndian.PutUint32(buf[1:5], uint32(len(data)))
	copy(buf[5:], data)
	s.conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
	_, err := s.conn.Write(buf)
	return err
}

var captureHelpers sync.Map // rdp session_id → *captureHelperState

type RDPSession struct {
	ID         string
	MonitorIdx int
	Scale      int
	Running    bool
	StopChan   chan struct{}
	stopOnce   sync.Once
	HDesk      uintptr
	Monitors   []RDPMonitorInfo // populated in subprocess mode
	Quality    int64            // JPEG quality, adjusted live by the frame goroutine based on send latency
}

var rdpSessions = sync.Map{}

func enumRDPMonitors() []RDPMonitorInfo {
	var monitors []RDPMonitorInfo
	idx := 0
	type RECT struct{ Left, Top, Right, Bottom int32 }
	cb := syscall.NewCallback(func(hMonitor, hdcMonitor uintptr, lprcMonitor *RECT, dwData uintptr) uintptr {
		monitors = append(monitors, RDPMonitorInfo{
			Index: idx, X: int(lprcMonitor.Left), Y: int(lprcMonitor.Top),
			Width: int(lprcMonitor.Right - lprcMonitor.Left), Height: int(lprcMonitor.Bottom - lprcMonitor.Top),
			Name: fmt.Sprintf("Monitor %d", idx+1),
		})
		idx++
		return 1
	})
	procEnumDisplayMonitors.Call(0, 0, cb, 0)
	// Ordenar por X para garantir ordem consistente (esquerda → direita)
	sort.Slice(monitors, func(i, j int) bool { return monitors[i].X < monitors[j].X })
	for i := range monitors {
		monitors[i].Index = i
		monitors[i].Name = fmt.Sprintf("Monitor %d", i+1)
	}
	return monitors
}

// ─── Cross-session screen capture ─────────────────────────────────────────
// Windows services run in Session 0 and cannot directly access the user desktop.
// We switch to WinSta0\Default before capture if possible.

func (a *Agent) resilienceLoop(ctx context.Context) {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			resilienceMu.Lock()
			rules := make([]ResilienceRule, len(resilienceRules))
			copy(rules, resilienceRules)
			resilienceMu.Unlock()
			for _, rule := range rules {
				a.checkResilienceRule(rule)
			}
		}
	}
}

var (
	resilienceState   = map[string]bool{} // ruleID -> was running as of last check
	resilienceStateMu sync.Mutex
)

// Only fires one event per state transition (down / auto_restarted / recovered),
// not once per 30s tick. Without this, a service stuck crash-looping under
// AutoRestart would re-send "auto_restarted" forever, and a rule with
// AutoRestart off would never send anything at all — no way to know a
// monitored service was down unless it happened to also restart itself.
func (a *Agent) checkResilienceRule(rule ResilienceRule) {
	out, err := exec.Command("sc", "query", rule.ServiceName).Output()
	isRunning := err == nil && strings.Contains(string(out), "RUNNING")

	resilienceStateMu.Lock()
	wasRunning, known := resilienceState[rule.ID]
	resilienceState[rule.ID] = isRunning
	resilienceStateMu.Unlock()

	if isRunning {
		if known && !wasRunning {
			a.send(map[string]interface{}{
				"type": "resilience_event",
				"payload": map[string]interface{}{
					"rule_id": rule.ID, "service": rule.ServiceName, "event": "recovered", "time": time.Now().Unix(),
				},
			})
		}
		return
	}
	if known && !wasRunning {
		return // already reported this outage, still down, don't spam every tick
	}
	log.Printf("[RESILIENCE] Serviço %s parado", rule.ServiceName)
	event := "down"
	if rule.AutoRestart {
		exec.Command("sc", "start", rule.ServiceName).Run()
		log.Printf("[RESILIENCE] Reiniciando %s", rule.ServiceName)
		event = "auto_restarted"
	}
	a.send(map[string]interface{}{
		"type": "resilience_event",
		"payload": map[string]interface{}{
			"rule_id": rule.ID,
			"service": rule.ServiceName,
			"event":   event,
			"time":    time.Now().Unix(),
		},
	})
}

func getSessionToken(targetSession uintptr) (syscall.Handle, error) {
	const (
		TH32CS_SNAPPROCESS    = 0x00000002
		PROCESS_QUERY_INFO    = 0x0400
		SecurityImpersonation = 2
		TokenPrimary          = 1
	)

	// Snapshot de todos os processos
	snap, _, _ := procCreateToolhelp32Snapshot.Call(TH32CS_SNAPPROCESS, 0)
	if snap == ^uintptr(0) {
		return 0, fmt.Errorf("CreateToolhelp32Snapshot falhou")
	}
	defer syscall.CloseHandle(syscall.Handle(snap))

	var pe processEntry32W
	pe.dwSize = uint32(unsafe.Sizeof(pe))

	r, _, _ := procProcess32FirstW.Call(snap, uintptr(unsafe.Pointer(&pe)))
	for r != 0 {
		pid := uintptr(pe.th32ProcessID)
		// Ignora System (4) e Idle (0)
		if pid > 4 {
			var sid uint32
			procProcessIdToSessionId.Call(pid, uintptr(unsafe.Pointer(&sid)))
			if uintptr(sid) == targetSession {
				hProc, _, _ := procOpenProcess.Call(PROCESS_QUERY_INFO, 0, pid)
				if hProc != 0 {
					var impToken syscall.Handle
					ret, _, _ := procOpenProcessToken2.Call(
						hProc, TOKEN_ALL_ACCESS,
						uintptr(unsafe.Pointer(&impToken)))
					syscall.CloseHandle(syscall.Handle(hProc))
					if ret != 0 && impToken != 0 {
						var primary syscall.Handle
						ret2, _, _ := procDuplicateTokenEx.Call(
							uintptr(impToken), TOKEN_ALL_ACCESS, 0,
							SecurityImpersonation, TokenPrimary,
							uintptr(unsafe.Pointer(&primary)))
						syscall.CloseHandle(impToken)
						if ret2 != 0 && primary != 0 {
							log.Printf("[RDP] Token via PID %d sessão %d", pid, targetSession)
							return primary, nil
						}
					}
				}
			}
		}
		pe.dwSize = uint32(unsafe.Sizeof(pe))
		r, _, _ = procProcess32NextW.Call(snap, uintptr(unsafe.Pointer(&pe)))
	}
	return 0, fmt.Errorf("nenhum processo acessível na sessão %d", targetSession)
}

// getTargetUserSession localiza a sessão do usuário interativo (console físico, RDP ou WTSActive)
func getTargetUserSession() uintptr {
	// 1. Tentar console físico ativo primeiro
	conSess, _, _ := procWTSGetActiveConsoleSessionId.Call()
	if conSess != 0xFFFFFFFF && conSess != 0 {
		return conSess
	}
	// 2. Enumerar sessões procurando sessão de usuário ativa (WTSActive)
	var sessionInfo uintptr
	var count uint32
	r, _, _ := procWTSEnumerateSessions.Call(wtsCurrentServerHandle, 0, 1,
		uintptr(unsafe.Pointer(&sessionInfo)), uintptr(unsafe.Pointer(&count)))
	if r != 0 && sessionInfo != 0 {
		defer procWTSFreeMemory.Call(sessionInfo)
		entries := (*[1 << 10]wtsSessionInfoW)(unsafe.Pointer(sessionInfo))[:count:count]
		for _, e := range entries {
			if e.SessionID != 0 && e.State == wtsActiveState {
				return uintptr(e.SessionID)
			}
		}
		for _, e := range entries {
			if e.SessionID != 0 {
				return uintptr(e.SessionID)
			}
		}
	}
	return 1
}

func startCaptureHelper(a *Agent, rdpSID string, monitorIdx int, scale int, mode string, operatorName string) (*captureHelperState, error) {
	// TCP listener on localhost — crosses session boundaries without named pipe security issues
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("TCP listen: %v", err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	log.Printf("[RDP] TCP listener on port %d for session %s", port, rdpSID)

	// Obter sessão interativa ativa (suporta Windows Server, estações e sessões RDP)
	targetSession := getTargetUserSession()
	log.Printf("[RDP] Sessão interativa alvo identificada: %d", targetSession)

	// Obter token do usuário via enumeração de processos (evita WTSQueryUserToken)
	dupToken, tokenErr := getSessionToken(targetSession)
	if tokenErr != nil {
		// Fallback: WTSQueryUserToken com nome correto
		log.Printf("[RDP] getSessionToken falhou (%v), tentando WTSQueryUserToken", tokenErr)
		var rawToken uintptr
		r1wts, _, e2 := procWTSQueryUserToken.Call(targetSession, uintptr(unsafe.Pointer(&rawToken)))
		if r1wts == 0 {
			ln.Close()
			return nil, fmt.Errorf("sem token (enum: %v, WTS: %v)", tokenErr, e2)
		}
		var primary uintptr
		r2, _, e3 := procDuplicateTokenEx.Call(rawToken, TOKEN_ALL_ACCESS, 0, SECURITY_IMPERSONATION, TOKEN_TYPE_PRIMARY, uintptr(unsafe.Pointer(&primary)))
		syscall.CloseHandle(syscall.Handle(rawToken))
		if r2 == 0 {
			ln.Close()
			return nil, fmt.Errorf("DuplicateTokenEx: %v", e3)
		}
		dupToken = syscall.Handle(primary)
	}

	// Spawn agent as capture helper in user session, passing TCP port
	exePath, _ := os.Executable()
	desktopStr := "Winsta0\\Default"
	desktopPtr, _ := syscall.UTF16PtrFromString(desktopStr)
	cmdStr := fmt.Sprintf(`"%s" --capture-helper %d %d %d %s %s`, exePath, port, monitorIdx, scale, mode, url.QueryEscape(operatorName))
	cmdPtr, _ := syscall.UTF16PtrFromString(cmdStr)

	var si STARTUPINFOW
	si.Cb = uint32(unsafe.Sizeof(si))
	si.Flags = 0x1 // STARTF_USESHOWWINDOW
	si.Show = 0    // SW_HIDE
	si.Desktop = desktopPtr
	var pi PROC_INFO
	const CREATE_NO_WINDOW = 0x08000000
	const CREATE_NEW_PROCESS_GROUP = 0x00000200
	r1, _, e4 := procCreateProcessAsUser.Call(
		uintptr(dupToken), 0, uintptr(unsafe.Pointer(cmdPtr)),
		0, 0, 0, CREATE_NO_WINDOW|CREATE_NEW_PROCESS_GROUP, 0, 0,
		uintptr(unsafe.Pointer(&si)), uintptr(unsafe.Pointer(&pi)),
	)
	syscall.CloseHandle(dupToken)
	if r1 == 0 {
		ln.Close()
		return nil, fmt.Errorf("CreateProcessAsUser: %v", e4)
	}
	syscall.CloseHandle(syscall.Handle(pi.Thread))
	log.Printf("[RDP] Capture helper spawned (session %d, pid %d), waiting TCP connect", targetSession, pi.PID)

	state := &captureHelperState{
		ln:       ln,
		frames:   make(chan capturedFrame, 3),
		monitors: make(chan []RDPMonitorInfo, 1),
		stop:     make(chan struct{}),
		hProcess: pi.Process,
		pid:      pi.PID,
	}

	go func() {
		defer func() {
			if r := recover(); r != nil {
				log.Printf("[CAP] TCP goroutine panic: %v", r)
			}
			ln.Close()
			log.Printf("[RDP] TCP goroutine exited session=%s", rdpSID)
		}()

		ln.(*net.TCPListener).SetDeadline(time.Now().Add(15 * time.Second))
		conn, err := ln.Accept()
		if err != nil {
			log.Printf("[RDP] TCP Accept failed: %v", err)
			return
		}
		defer conn.Close()
		conn.(*net.TCPConn).SetNoDelay(true)
		log.Printf("[RDP] Helper TCP conectado session=%s addr=%v", rdpSID, conn.RemoteAddr())

		// Armazena a conn para envio de input
		state.wMu.Lock()
		state.conn = conn
		state.wMu.Unlock()

		defer func() {
			log.Printf("[RDP] Helper TCP encerrado session=%s", rdpSID)
			a.send(map[string]interface{}{
				"type": "rdp_stopped",
				"payload": map[string]interface{}{
					"session_id": rdpSID,
					"reason":     "remote_disconnected",
				},
			})
			a.stopRDPSession(rdpSID)
			stopCaptureHelper(rdpSID)
		}()

		// Protocolo bidirecional com prefixo de tipo:
		// 0x01 = frame  (subprocess→service): [2-byte w][2-byte h][JPEG]
		// 0x02 = monitors (subprocess→service): JSON []RDPMonitorInfo
		// 0x03 = input  (service→subprocess): JSON input command
		// 0x04 = monitor_change (service→subprocess): JSON {monitor_idx}
		hdr := make([]byte, 5) // tipo(1) + tamanho(4)
		for {
			select {
			case <-state.stop:
				return
			default:
			}
			conn.SetReadDeadline(time.Now().Add(5 * time.Second))
			if _, err := io.ReadFull(conn, hdr); err != nil {
				if !errors.Is(err, io.EOF) && !isConnClosed(err) {
					log.Printf("[RDP] TCP read hdr: %v", err)
				}
				return
			}
			msgType := hdr[0]
			size := binary.BigEndian.Uint32(hdr[1:5])
			if size > 4*1024*1024 {
				log.Printf("[RDP] Msg muito grande: %d tipo=%d", size, msgType)
				return
			}
			data := make([]byte, size)
			conn.SetReadDeadline(time.Now().Add(10 * time.Second))
			if _, err := io.ReadFull(conn, data); err != nil {
				return
			}
			switch msgType {
			case 0x01: // Frame JPEG com w,h
				if len(data) < 4 {
					continue
				}
				w := int(binary.BigEndian.Uint16(data[0:2]))
				h := int(binary.BigEndian.Uint16(data[2:4]))
				jpeg := make([]byte, len(data)-4)
				copy(jpeg, data[4:])
				cf := capturedFrame{data: jpeg, w: w, h: h}
				select {
				case state.frames <- cf:
				default:
					select {
					case <-state.frames:
					default:
					}
					select {
					case state.frames <- cf:
					default:
					}
				}
			case 0x02: // Monitor info do subprocess
				var mons []RDPMonitorInfo
				if json.Unmarshal(data, &mons) == nil && len(mons) > 0 {
					select {
					case state.monitors <- mons:
					default:
					}
					log.Printf("[RDP] Monitors do subprocess: %d", len(mons))
				}
			case 0x07: // Resposta de leitura do clipboard remoto
				a.send(map[string]interface{}{
					"type":    "rdp_clipboard",
					"payload": map[string]interface{}{"session_id": rdpSID, "text": string(data)},
				})
			}
		}
	}()

	return state, nil
}

// isConnClosed verifica se um erro é de conexão fechada (não logar como erro)
// Constantes de mensagens Windows para PostMessage (modo silencioso)
const (
	WM_MOUSEMOVE     = 0x0200
	WM_LBUTTONDOWN   = 0x0201
	WM_LBUTTONUP     = 0x0202
	WM_LBUTTONDBLCLK = 0x0203
	WM_RBUTTONDOWN   = 0x0204
	WM_RBUTTONUP     = 0x0205
	WM_MBUTTONDOWN   = 0x0207
	WM_MBUTTONUP     = 0x0208
	WM_MOUSEWHEEL    = 0x020A
	WM_KEYDOWN       = 0x0100
	WM_KEYUP         = 0x0101
	MK_LBUTTON       = uintptr(0x0001)
	MK_RBUTTON       = uintptr(0x0002)
	MK_MBUTTON       = uintptr(0x0010)
)

func isConnClosed(err error) bool {
	if err == nil {
		return false
	}
	s := err.Error()
	return strings.Contains(s, "closed") || strings.Contains(s, "reset") || strings.Contains(s, "EOF")
}

func stopCaptureHelper(rdpSID string) {
	cleanupState := func(state *captureHelperState) {
		state.stopOnce.Do(func() {
			close(state.stop)
		})
		state.wMu.Lock()
		if state.conn != nil {
			_ = state.conn.Close()
		}
		state.wMu.Unlock()
		if state.ln != nil {
			_ = state.ln.Close()
		}
		// Encerramento seguro e cirúrgico do processo helper sem afetar o serviço pai
		if state.hProcess != 0 {
			_ = windows.TerminateProcess(windows.Handle(state.hProcess), 0)
			_ = windows.CloseHandle(windows.Handle(state.hProcess))
			state.hProcess = 0
		}
	}

	if rdpSID != "" {
		if v, ok := captureHelpers.LoadAndDelete(rdpSID); ok {
			cleanupState(v.(*captureHelperState))
			return
		}
	}
	captureHelpers.Range(func(key, value interface{}) bool {
		captureHelpers.Delete(key)
		cleanupState(value.(*captureHelperState))
		return true
	})
}

// runCaptureHelperMode: called when agent is spawned with --capture-helper
func runCaptureHelperMode(portStr string, monitorIdx int, scalePercent int, mode string, operatorName string) {
	port, err := strconv.Atoi(portStr)
	if err != nil || port <= 0 || port > 65535 {
		log.Printf("[CAP] Porta inválida: %q", portStr)
		os.Exit(1)
	}

	// Conectar ao serviço via TCP com retry
	var conn net.Conn
	addr := fmt.Sprintf("127.0.0.1:%d", port)
	for i := 0; i < 50; i++ {
		conn, err = net.DialTimeout("tcp", addr, 200*time.Millisecond)
		if err == nil {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if conn == nil {
		log.Printf("[CAP] Falha ao conectar TCP %s: %v", addr, err)
		os.Exit(1)
	}
	defer conn.Close()
	conn.(*net.TCPConn).SetNoDelay(true)
	log.Printf("[CAP] Conectado ao serviço TCP %s", addr)

	// Inicializar Segundo Cursor flutuante do operador remoto (AnyDesk Style)
	remoteCursor := initSecondCursor(operatorName)

	// Iniciar floating banner no desktop do usuário local (AnyDesk / TeamViewer Style)
	// Permite ao usuário remoto:
	// 1. Mover livremente pela tela (Drag & Drop em qualquer área da barra)
	// 2. Ocultar/Minimizar para micro-pílula compacta de 145px (Toggle Notch)
	// 3. Encerrar a sessão com botão destacado
	// 4. Sincronização automática: encerra e fecha quando o operador desconectar
	endSigFile := filepath.Join(os.TempDir(), fmt.Sprintf("spektr_end_rdp_%d.sig", port))
	os.Remove(endSigFile)

	var bannerCmd *exec.Cmd
	cleanupUI := func() {
		if remoteCursor != nil {
			remoteCursor.Destroy()
		}
		if bannerCmd != nil && bannerCmd.Process != nil {
			_ = bannerCmd.Process.Kill()
			_ = exec.Command("taskkill", "/F", "/T", "/PID", strconv.Itoa(bannerCmd.Process.Pid)).Run()
		}
		_ = os.Remove(endSigFile)
	}
	defer cleanupUI()

	// Em conformidade estrita com a LGPD (Art. 6º, VI - Transparência) e diretrizes trabalhistas do TST,
	// toda sessão remota em desktop interativo exibe banner ostensivo com controle de encerramento local
	bannerScript := fmt.Sprintf(`$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
[xml]$x = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
  Title="Spektr RMM" Height="46" Width="440"
  WindowStyle="None" AllowsTransparency="True" Background="Transparent"
  Topmost="True" ShowInTaskbar="False" WindowStartupLocation="Manual" Left="32" Top="20">
  <Border Name="MainBorder" Background="#0A0F1D" BorderBrush="#1E293B" BorderThickness="1.2" CornerRadius="23" Padding="10,0" Height="42">
    <Border.Effect>
      <DropShadowEffect Color="#000000" BlurRadius="18" ShadowDepth="3" Opacity="0.65"/>
    </Border.Effect>
    <Grid VerticalAlignment="Center">
      <Grid.ColumnDefinitions>
        <ColumnDefinition Width="Auto"/>
        <ColumnDefinition Width="Auto"/>
        <ColumnDefinition Width="*"/>
        <ColumnDefinition Width="Auto"/>
        <ColumnDefinition Width="Auto"/>
      </Grid.ColumnDefinitions>

      <!-- Drag Handle -->
      <Border Name="GripHandle" Grid.Column="0" Cursor="SizeAll" Background="Transparent" Padding="4,4" Margin="0,0,6,0">
        <TextBlock Text="⠿" FontSize="14" Foreground="#64748B" VerticalAlignment="Center"/>
      </Border>

      <!-- Logo & Brand -->
      <StackPanel Grid.Column="1" Orientation="Horizontal" VerticalAlignment="Center" Margin="0,0,10,0">
        <TextBlock Text="⚡" FontSize="13" Foreground="#F59E0B" VerticalAlignment="Center" Margin="0,0,5,0"/>
        <TextBlock Text="Spektr RMM" FontSize="12" FontWeight="SemiBold" Foreground="#F8FAFC" VerticalAlignment="Center"/>
      </StackPanel>

      <!-- Status Pill -->
      <StackPanel Name="StatusPanel" Grid.Column="2" Orientation="Horizontal" VerticalAlignment="Center" HorizontalAlignment="Center" Margin="6,0">
        <Ellipse Width="6" Height="6" Fill="#10B981" Margin="0,0,6,0" VerticalAlignment="Center"/>
        <TextBlock Text="Sessão Ativa" FontSize="11" Foreground="#94A3B8" VerticalAlignment="Center"/>
      </StackPanel>

      <!-- Minimize / Toggle Button -->
      <Button Name="BtnMin" Grid.Column="3" Content=" − "
        Background="#1E293B" Foreground="#94A3B8" BorderThickness="0"
        Height="24" Width="26" Margin="0,0,8,0" FontSize="12" FontWeight="Bold" Cursor="Hand" ToolTip="Minimizar / Expandir barra">
        <Button.Resources>
          <Style TargetType="Border">
            <Setter Property="CornerRadius" Value="12"/>
          </Style>
        </Button.Resources>
      </Button>

      <!-- End Button -->
      <Button Name="BtnEnd" Grid.Column="4" Content=" Encerrar "
        Background="#DC2626" Foreground="#FFFFFF" BorderThickness="0"
        Height="26" Padding="12,0" FontWeight="SemiBold" FontSize="11" Cursor="Hand" ToolTip="Encerrar conexão remota">
        <Button.Resources>
          <Style TargetType="Border">
            <Setter Property="CornerRadius" Value="13"/>
          </Style>
        </Button.Resources>
      </Button>
    </Grid>
  </Border>
</Window>
"@
$r = New-Object System.Xml.XmlNodeReader $x
$w = [System.Windows.Markup.XamlReader]::Load($r)
$statusPanel = $w.FindName('StatusPanel')
$btnEnd = $w.FindName('BtnEnd')
$btnMin = $w.FindName('BtnMin')
$isMin = $false

$btnMin.Add_Click({
  $script:isMin = -not $script:isMin
  if ($script:isMin) {
    $statusPanel.Visibility = [System.Windows.Visibility]::Collapsed
    $btnEnd.Visibility = [System.Windows.Visibility]::Collapsed
    $btnMin.Content = ' ⤢ '
    $w.Width = 145
  } else {
    $statusPanel.Visibility = [System.Windows.Visibility]::Visible
    $btnEnd.Visibility = [System.Windows.Visibility]::Visible
    $btnMin.Content = ' − '
    $w.Width = 440
  }
})

$btnEnd.Add_Click({ Set-Content -Path '%s' -Value 'end'; $w.Close() })
$w.Add_MouseLeftButtonDown({ if ($_.ButtonState -eq [System.Windows.Input.MouseButtonState]::Pressed) { $w.DragMove() } })

# Monitorar processo pai: se o processo de captura do agente fechar/cair, fecha a barra WPF instantaneamente
$parentPid = %d
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(400)
$timer.Add_Tick({
  $p = Get-Process -Id $parentPid -ErrorAction SilentlyContinue
  if (-not $p -or $p.HasExited) {
    $timer.Stop()
    $w.Close()
    [System.Environment]::Exit(0)
  }
})
$timer.Start()

$w.ShowDialog() | Out-Null
`, endSigFile, os.Getpid())

	bannerB64 := encodePowershellBase64(bannerScript)
	bannerCmd = exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", bannerB64)
	bannerCmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	if err := bannerCmd.Start(); err == nil {
		log.Println("[CAP] Floating desktop session banner iniciado com controle de encerramento")
	}

	// Monitorar se o usuário clicou em Encerrar no banner
	go func() {
		for {
			time.Sleep(250 * time.Millisecond)
			if _, err := os.Stat(endSigFile); err == nil {
				log.Println("[CAP] Sessão remota encerrada pelo usuário local no desktop")
				conn.Close()
				cleanupUI()
				os.Exit(0)
				return
			}
		}
	}()

	var wMu sync.Mutex
	// sync/atomic para curMonitor (evita race condition entre goroutines)
	var curMonitorVal int64 = int64(monitorIdx)
	getCurMonitor := func() int { return int(atomic.LoadInt64(&curMonitorVal)) }
	setCurMonitor := func(v int) { atomic.StoreInt64(&curMonitorVal, int64(v)) }
	var curQuality int64 = 75
	if scalePercent == 100 {
		curQuality = 88 // Nitidez cristalina em 100% de escala
	}
	getQuality := func() int { return int(atomic.LoadInt64(&curQuality)) }
	setQuality := func(v int) { atomic.StoreInt64(&curQuality, int64(v)) }
	var curScaleVal int64 = int64(scalePercent)
	getScale := func() int { return int(atomic.LoadInt64(&curScaleVal)) }
	setScale := func(v int) { atomic.StoreInt64(&curScaleVal, int64(v)) }

	// sendMsg envia uma mensagem com prefixo de tipo ao serviço
	sendMsg := func(msgType byte, data []byte) {
		wMu.Lock()
		defer wMu.Unlock()
		buf := make([]byte, 5+len(data))
		buf[0] = msgType
		binary.BigEndian.PutUint32(buf[1:5], uint32(len(data)))
		copy(buf[5:], data)
		conn.SetWriteDeadline(time.Now().Add(3 * time.Second))
		if _, err := conn.Write(buf); err != nil {
			log.Printf("[CAP] Conexão TCP com serviço perdida (%v) — encerrando helper", err)
			cleanupUI()
			os.Exit(0)
		}
	}

	// Enviar informações de monitor reais (Session 1 pode enumerar monitores)
	mons := enumRDPMonitors()
	if j, err := json.Marshal(mons); err == nil {
		sendMsg(0x02, j)
		log.Printf("[CAP] Monitors enviados: %d", len(mons))
	}

	// Goroutine: recebe comandos do serviço (input + troca de monitor)
	go func() {
		hdr := make([]byte, 5)
		for {
			// Sem deadline aqui: aguarda comandos indefinidamente enquanto o processo viver
			conn.SetReadDeadline(time.Time{})
			if _, err := io.ReadFull(conn, hdr); err != nil {
				log.Printf("[CAP] Conexão com o serviço finalizada (%v) — saindo", err)
				cleanupUI()
				os.Exit(0)
				return
			}
			size := binary.BigEndian.Uint32(hdr[1:5])
			if size > 4096 {
				return
			}
			buf := make([]byte, size)
			conn.SetReadDeadline(time.Now().Add(5 * time.Second))
			if _, err := io.ReadFull(conn, buf); err != nil {
				log.Printf("[CAP] Conexão com o serviço interrompida (%v) — saindo", err)
				cleanupUI()
				os.Exit(0)
				return
			}
			conn.SetReadDeadline(time.Time{}) // reset
			switch hdr[0] {
			case 0x03: // Comando de input — executar em Session 1
				var cmd struct {
					InputType string                 `json:"input_type"`
					Data      map[string]interface{} `json:"data"`
				}
				if json.Unmarshal(buf, &cmd) == nil {
					sess := &RDPSession{
						MonitorIdx: getCurMonitor(),
						Scale:      getScale(),
						Monitors:   mons,
					}
					if mode == "unattended_server" {
						postMessageInput(cmd.InputType, cmd.Data, sess)
					} else {
						// Padrão ostensivo e auditável (LGPD/CLT): SendInput com movimento visível do cursor
						injectInput(cmd.InputType, cmd.Data, sess)
					}
				}
			case 0x04: // Troca de monitor
				var cmd struct {
					MonitorIdx int `json:"monitor_idx"`
				}
				if json.Unmarshal(buf, &cmd) == nil {
					setCurMonitor(cmd.MonitorIdx)
					log.Printf("[CAP] Monitor trocado para %d", cmd.MonitorIdx)
				}
			case 0x05: // Ajuste de qualidade JPEG (adaptativo por banda, decidido pelo serviço)
				var cmd struct {
					Quality int `json:"quality"`
				}
				if json.Unmarshal(buf, &cmd) == nil && cmd.Quality > 0 {
					setQuality(cmd.Quality)
				}
			case 0x06: // Pedido de leitura do clipboard (Session 1) — responde com 0x07
				text, err := getClipboardText()
				if err != nil {
					text = ""
				}
				sendMsg(0x07, []byte(text))
			case 0x08: // Escrever texto no clipboard (Session 1)
				setClipboardText(string(buf))
			case 0x09: // Ajuste de escala de captura (adaptativo por banda, decidido pelo serviço)
				var cmd struct {
					Scale int `json:"scale"`
				}
				if json.Unmarshal(buf, &cmd) == nil && cmd.Scale > 0 {
					setScale(cmd.Scale)
					log.Printf("[CAP] Escala ajustada para %d%%", cmd.Scale)
				}
			}
		}
	}()

	// Loop principal: capturar frame e enviar com tipo 0x01
	// Formato: [2-byte w big-endian][2-byte h big-endian][JPEG data]
	ticker := time.NewTicker(45 * time.Millisecond) // ~22-25fps suave e fluido
	defer ticker.Stop()
	// Timing instrumentation: captureScreenGDI does BitBlt/StretchBlt +
	// GetDIBits + a manual per-pixel BGRA->RGBA loop + JPEG encode, all
	// synchronous on this one goroutine — if that whole cycle routinely
	// takes longer than the 67ms tick, the ticker just self-throttles
	// (Go's time.Ticker doesn't queue up backlog), which alone would cap
	// fps well below 15 even with zero network involvement. Logged
	// periodically to find out whether that's actually happening here.
	var capN, capSlowN int
	var capTotalMs, sendTotalMs float64
	lastReport := time.Now()
	for range ticker.C {
		capStart := time.Now()
		frame, w, h, ferr := captureScreenGDI(getCurMonitor(), getScale(), getQuality())
		capMs := float64(time.Since(capStart).Microseconds()) / 1000
		capN++
		capTotalMs += capMs
		if capMs > 67 {
			capSlowN++
		}
		if ferr != nil || len(frame) == 0 {
			continue
		}
		buf := make([]byte, 4+len(frame))
		binary.BigEndian.PutUint16(buf[0:2], uint16(w))
		binary.BigEndian.PutUint16(buf[2:4], uint16(h))
		copy(buf[4:], frame)
		sendStart := time.Now()
		sendMsg(0x01, buf)
		sendTotalMs += float64(time.Since(sendStart).Microseconds()) / 1000
		if time.Since(lastReport) >= 5*time.Second && capN > 0 {
			log.Printf("[CAP] Timing: %d frames, captura média %.1fms (max-tick %d/%d lentos), envio médio %.1fms",
				capN, capTotalMs/float64(capN), capSlowN, capN, sendTotalMs/float64(capN))
			capN, capSlowN = 0, 0
			capTotalMs, sendTotalMs = 0, 0
			lastReport = time.Now()
		}
	}
}

var (
	gdiMu            sync.Mutex
	lastGdiHash      uint64
	lastGdiJpeg      []byte
	lastGdiTime      time.Time
	gdiResMu         sync.Mutex
	cachedDstW       int
	cachedDstH       int
	cachedMonitorIdx int = -999
	cachedHdcSrc     uintptr
	cachedHdcMem     uintptr
	cachedHBmp       uintptr
	cachedOldBmp     uintptr
	cachedImg        *image.RGBA
)

func fastPixelHash(pix []byte) uint64 {
	var h uint64 = 14695981039346656037
	step := 64
	if len(pix) < step {
		step = 4
	}
	for i := 0; i < len(pix)-1; i += step {
		h = (h ^ uint64(pix[i])) * 1099511628211
		h = (h ^ (uint64(pix[i+1]) << 8)) * 1099511628211
	}
	return h
}

// captureScreenInteractive captures the interactive user session's screen.
// Used for authorized RDP mode — when there's an active RDP session with helper state,
// reads from the named pipe. Otherwise falls back to WinSta0 switch or PowerShell.
func captureScreenGDI(monitorIdx int, scalePercent int, quality int) ([]byte, int, int, error) {
	if quality <= 0 {
		quality = 60
	}
	vx, _, _ := procGetSystemMetrics.Call(uintptr(SM_XVIRTUALSCREEN))
	vy, _, _ := procGetSystemMetrics.Call(uintptr(SM_YVIRTUALSCREEN))
	vw, _, _ := procGetSystemMetrics.Call(uintptr(SM_CXVIRTUALSCREEN))
	vh, _, _ := procGetSystemMetrics.Call(uintptr(SM_CYVIRTUALSCREEN))
	x, y, w, h := int(int32(vx)), int(int32(vy)), int(vw), int(vh)
	if monitorIdx >= 0 {
		monitors := enumRDPMonitors()
		if len(monitors) == 0 {
			monitors = safeEnumMonitors()
		}
		if monitorIdx < len(monitors) {
			m := monitors[monitorIdx]
			x, y, w, h = m.X, m.Y, m.Width, m.Height
		}
	}
	dstW, dstH := w*scalePercent/100, h*scalePercent/100
	if dstW < 1 {
		dstW = 1
	}
	if dstH < 1 {
		dstH = 1
	}

	gdiResMu.Lock()
	defer gdiResMu.Unlock()

	// 1. Manter handle persistente do DC de desktop virtual (GetDC(0) abrange todos os monitores e coordenadas globais)
	if cachedHdcSrc == 0 {
		cachedHdcSrc, _, _ = procGetDC.Call(0)
	}
	if cachedHdcSrc == 0 {
		return nil, 0, 0, fmt.Errorf("GetDC(0) failed")
	}

	// 2. Se o monitor selecionado mudou, invalidar bitmaps e hashes para forçar captura do novo monitor imediatamente
	if cachedMonitorIdx != monitorIdx {
		cachedMonitorIdx = monitorIdx
		cachedDstW = 0
		cachedDstH = 0
		gdiMu.Lock()
		lastGdiHash = 0
		lastGdiJpeg = nil
		gdiMu.Unlock()
	}

	// 3. Reutilizar compatível DC e Bitmap se dimensões não mudaram
	if cachedDstW != dstW || cachedDstH != dstH || cachedHdcMem == 0 || cachedHBmp == 0 {
		if cachedHdcMem != 0 && cachedHBmp != 0 {
			procSelectObject.Call(cachedHdcMem, cachedOldBmp)
			procDeleteObject.Call(cachedHBmp)
			procDeleteDC.Call(cachedHdcMem)
			cachedHdcMem = 0
			cachedHBmp = 0
		}
		cachedHdcMem, _, _ = procCreateCompatibleDC.Call(cachedHdcSrc)
		cachedHBmp, _, _ = procCreateCompatibleBitmap.Call(cachedHdcSrc, uintptr(dstW), uintptr(dstH))
		if cachedHdcMem == 0 || cachedHBmp == 0 {
			return nil, 0, 0, fmt.Errorf("CreateCompatibleDC/Bitmap failed")
		}
		cachedOldBmp, _, _ = procSelectObject.Call(cachedHdcMem, cachedHBmp)
		cachedDstW = dstW
		cachedDstH = dstH
		cachedImg = image.NewRGBA(image.Rect(0, 0, dstW, dstH))
	}

	// 3. Captura com BitBlt (1:1 direto) ou StretchBlt (escalonado)
	if w == dstW && h == dstH && procBitBlt.Find() == nil {
		procBitBlt.Call(cachedHdcMem, 0, 0, uintptr(dstW), uintptr(dstH), cachedHdcSrc, uintptr(x), uintptr(y), SRCCOPY)
	} else {
		procStretchBlt.Call(cachedHdcMem, 0, 0, uintptr(dstW), uintptr(dstH), cachedHdcSrc, uintptr(x), uintptr(y), uintptr(w), uintptr(h), SRCCOPY)
	}

	bi := BITMAPINFO{}
	bi.BmiHeader.BiSize = int32(unsafe.Sizeof(bi.BmiHeader))
	bi.BmiHeader.BiWidth = int32(dstW)
	bi.BmiHeader.BiHeight = -int32(dstH)
	bi.BmiHeader.BiPlanes = 1
	bi.BmiHeader.BiBitCount = 32

	procGetDIBits.Call(cachedHdcMem, cachedHBmp, 0, uintptr(dstH), uintptr(unsafe.Pointer(&cachedImg.Pix[0])), uintptr(unsafe.Pointer(&bi)), DIB_RGB_COLORS)

	pix := cachedImg.Pix

	// Frame diffing ultra-rápido: calcular hash ANTES de qualquer manipulação de bytes
	curHash := fastPixelHash(pix)
	gdiMu.Lock()
	if curHash == lastGdiHash && len(lastGdiJpeg) > 0 && time.Since(lastGdiTime) < 1000*time.Millisecond {
		cached := lastGdiJpeg
		gdiMu.Unlock()
		return cached, dstW, dstH, nil
	}
	gdiMu.Unlock()

	// Swap Blue e Red ultra-rápido via palavras de 64-bit (2 pixels em 1 ciclo de instrução)
	pixLen := len(pix)
	numU64 := pixLen / 8
	if numU64 > 0 {
		u64 := unsafe.Slice((*uint64)(unsafe.Pointer(&pix[0])), numU64)
		for i := 0; i < len(u64); i++ {
			v := u64[i]
			u64[i] = (v & 0xFF00FF00FF00FF00) | ((v & 0x000000FF000000FF) << 16) | ((v & 0x00FF000000FF0000) >> 16)
		}
	}
	for i := numU64 * 8; i < pixLen-3; i += 4 {
		pix[i], pix[i+2] = pix[i+2], pix[i]
	}

	var buf bytes.Buffer
	q := quality
	if q > 75 {
		q = 75
	}
	if q < 35 {
		q = 35
	}
	if err := jpeg.Encode(&buf, cachedImg, &jpeg.Options{Quality: q}); err != nil {
		return nil, 0, 0, err
	}
	out := buf.Bytes()
	gdiMu.Lock()
	lastGdiHash = curHash
	lastGdiJpeg = out
	lastGdiTime = time.Now()
	gdiMu.Unlock()
	return out, dstW, dstH, nil
}

func captureScreenOnDesktop(hDesk uintptr, monitorIdx int, scalePercent int, quality int) ([]byte, int, int, error) {
	// Called from silent-mode RDP: desktop is already set up by handleRemoteDesktop.
	// We set the thread desktop here without the OpenInputDesktop override.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	tidRet, _, _ := procGetCurrentThreadId.Call()
	hOld, _, _ := procGetThreadDesktop.Call(tidRet)
	procSetThreadDesktop.Call(hDesk)
	defer func() { procSetThreadDesktop.Call(hOld) }()
	return captureScreenGDI(monitorIdx, scalePercent, quality)
}

// getClipboardText/setClipboardText: must run in the interactive session's
// own process (the capture-helper subprocess) — like SendInput, the
// clipboard is per-session, and a Session 0 service can't read/write the
// logged-in user's clipboard directly.
func getClipboardText() (string, error) {
	r, _, _ := procOpenClipboard.Call(0)
	if r == 0 {
		return "", fmt.Errorf("OpenClipboard failed")
	}
	defer procCloseClipboard.Call()
	h, _, _ := procGetClipboardData.Call(CF_UNICODETEXT)
	if h == 0 {
		return "", nil // clipboard empty or holds a non-text format
	}
	p, _, _ := procGlobalLock.Call(h)
	if p == 0 {
		return "", fmt.Errorf("GlobalLock failed")
	}
	defer procGlobalUnlock.Call(h)
	const maxClipChars = 1 << 20 // 1M UTF-16 units sanity cap
	buf := unsafe.Slice((*uint16)(unsafe.Pointer(p)), maxClipChars)
	n := 0
	for n < maxClipChars && buf[n] != 0 {
		n++
	}
	return string(utf16.Decode(buf[:n])), nil
}

func setClipboardText(text string) error {
	utf16Text, err := syscall.UTF16FromString(text)
	if err != nil {
		return err
	}
	size := len(utf16Text) * 2
	hMem, _, _ := procGlobalAlloc.Call(GMEM_MOVEABLE, uintptr(size))
	if hMem == 0 {
		return fmt.Errorf("GlobalAlloc failed")
	}
	p, _, _ := procGlobalLock.Call(hMem)
	if p == 0 {
		return fmt.Errorf("GlobalLock failed")
	}
	buf := unsafe.Slice((*uint16)(unsafe.Pointer(p)), len(utf16Text))
	copy(buf, utf16Text)
	procGlobalUnlock.Call(hMem)

	r, _, _ := procOpenClipboard.Call(0)
	if r == 0 {
		return fmt.Errorf("OpenClipboard failed")
	}
	defer procCloseClipboard.Call()
	procEmptyClipboard.Call()
	// Ownership of hMem transfers to the system on success — do not free it.
	ret, _, _ := procSetClipboardData.Call(CF_UNICODETEXT, hMem)
	if ret == 0 {
		return fmt.Errorf("SetClipboardData failed")
	}
	return nil
}

func sendInputOnDesktop(hDesk uintptr, inputType string, data map[string]interface{}, sess *RDPSession) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("[RDP] sendInputOnDesktop panic: %v", r)
		}
	}()
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	tidRet, _, _ := procGetCurrentThreadId.Call()
	hOld, _, _ := procGetThreadDesktop.Call(tidRet)
	procSetThreadDesktop.Call(hDesk)
	defer procSetThreadDesktop.Call(hOld)
	injectInput(inputType, data, sess)
}

// postMessageInput envia input via PostMessage — o cursor do usuário NÃO se move.
// Modo silencioso: interação transparente, usuário continua seu trabalho normalmente.
func postMessageInput(inputType string, data map[string]interface{}, sess *RDPSession) {
	defer func() { recover() }()
	if data == nil {
		return
	}
	getFloat := func(k string) float64 {
		if v, ok := data[k]; ok {
			if f, ok2 := v.(float64); ok2 {
				return f
			}
		}
		return 0
	}

	// Calcular coordenadas de tela a partir das coordenadas do canvas
	var monitors []RDPMonitorInfo
	if sess != nil && len(sess.Monitors) > 0 {
		monitors = sess.Monitors
	} else {
		monitors = enumRDPMonitors()
	}
	var screenX, screenY int32
	if sess != nil && sess.MonitorIdx >= 0 && sess.MonitorIdx < len(monitors) {
		m := monitors[sess.MonitorIdx]
		screenX = int32(m.X + int(getFloat("x"))*100/sess.Scale)
		screenY = int32(m.Y + int(getFloat("y"))*100/sess.Scale)
	} else {
		screenX = int32(getFloat("x"))
		screenY = int32(getFloat("y"))
	}

	// Encontrar janela na posição do cursor (POINT empacotado como int64 em x86-64)
	pt := uintptr(uint32(screenX)) | (uintptr(uint32(screenY)) << 32)
	hwnd, _, _ := procWindowFromPoint.Call(pt)
	if hwnd == 0 {
		return
	}

	// Coordenadas relativas à janela (cliente)
	type POINT struct{ X, Y int32 }
	cpt := POINT{screenX, screenY}
	procScreenToClient.Call(hwnd, uintptr(unsafe.Pointer(&cpt)))
	clLP := uintptr(uint16(cpt.X)) | (uintptr(uint16(cpt.Y)) << 16)

	switch inputType {
	case "mousemove":
		procPostMessage.Call(hwnd, WM_MOUSEMOVE, 0, clLP)

	case "mousedown":
		btn := "left"
		if v, ok := data["button"]; ok {
			btn = fmt.Sprintf("%v", v)
		}
		switch btn {
		case "right":
			procPostMessage.Call(hwnd, WM_RBUTTONDOWN, MK_RBUTTON, clLP)
		case "middle":
			procPostMessage.Call(hwnd, WM_MBUTTONDOWN, MK_MBUTTON, clLP)
		default:
			procPostMessage.Call(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, clLP)
		}

	case "mouseup":
		btn := "left"
		if v, ok := data["button"]; ok {
			btn = fmt.Sprintf("%v", v)
		}
		switch btn {
		case "right":
			procPostMessage.Call(hwnd, WM_RBUTTONUP, 0, clLP)
		case "middle":
			procPostMessage.Call(hwnd, WM_MBUTTONUP, 0, clLP)
		default:
			procPostMessage.Call(hwnd, WM_LBUTTONUP, 0, clLP)
		}

	case "scroll":
		delta := int32(getFloat("delta") * -120) // negativo = scroll down no Windows
		wheelWP := uintptr(uint32(delta) << 16)
		scLP := uintptr(uint16(screenX)) | (uintptr(uint16(screenY)) << 16)
		procPostMessage.Call(hwnd, WM_MOUSEWHEEL, wheelWP, scLP)

	case "keydown":
		vk := uint16(getFloat("keyCode"))
		if vk != 0 {
			procPostMessage.Call(hwnd, WM_KEYDOWN, uintptr(vk), 0x00000001)
		}

	case "keyup":
		vk := uint16(getFloat("keyCode"))
		if vk != 0 {
			procPostMessage.Call(hwnd, WM_KEYUP, uintptr(vk), 0xC0000001)
		}
	}
}

var (
	inputArbitrationMu   sync.Mutex
	lastSyntheticX       int
	lastSyntheticY       int
	lastSyntheticTime    time.Time
	lastPhysicalMoveTime time.Time
	procGetCursorPos     = modUser32.NewProc("GetCursorPos")
)

type POINT_COORD struct {
	X int32
	Y int32
}

func isPhysicalUserActive() bool {
	inputArbitrationMu.Lock()
	defer inputArbitrationMu.Unlock()

	var pt POINT_COORD
	r, _, _ := procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	if r != 0 {
		curX, curY := int(pt.X), int(pt.Y)
		// Se o cursor moveu e o último input sintético foi há mais de 120ms e a posição é diferente da que nós injetamos:
		if time.Since(lastSyntheticTime) > 120*time.Millisecond {
			dx := curX - lastSyntheticX
			dy := curY - lastSyntheticY
			if dx*dx+dy*dy > 36 { // Mais de 6 pixels de deslocamento físico independente
				lastPhysicalMoveTime = time.Now()
			}
		}
	}

	// Considera usuário físico ativo se moveu fisicamente nos últimos 600ms
	return time.Since(lastPhysicalMoveTime) < 600*time.Millisecond
}

func injectInput(inputType string, data map[string]interface{}, sess *RDPSession) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("[RDP] injectInput panic recovered: %v", r)
		}
	}()
	if data == nil {
		return
	}
	getFloat := func(key string) float64 {
		if v, ok := data[key]; ok {
			if f, ok2 := v.(float64); ok2 {
				return f
			}
		}
		return 0
	}
	var monitors []RDPMonitorInfo
	if sess != nil && len(sess.Monitors) > 0 {
		monitors = sess.Monitors // monitores reais do subprocess (Session 1)
	} else {
		monitors = safeEnumMonitors() // fallback: hardcoded
	}
	switch inputType {
	case "mousemove":
		x := int(getFloat("x"))
		y := int(getFloat("y"))
		vw2, _, _ := procGetSystemMetrics.Call(uintptr(SM_CXVIRTUALSCREEN))
		vh2, _, _ := procGetSystemMetrics.Call(uintptr(SM_CYVIRTUALSCREEN))
		vx2, _, _ := procGetSystemMetrics.Call(uintptr(SM_XVIRTUALSCREEN))
		vy2, _, _ := procGetSystemMetrics.Call(uintptr(SM_YVIRTUALSCREEN))
		totalW := int(vw2)
		totalH := int(vh2)
		offsetX := int(int32(vx2))
		offsetY := int(int32(vy2))
		var realX, realY int
		if sess != nil && sess.MonitorIdx >= 0 && sess.MonitorIdx < len(monitors) {
			m := monitors[sess.MonitorIdx]
			scale := 100
			if sess.Scale > 0 {
				scale = sess.Scale
			}
			realX = m.X + x*100/scale
			realY = m.Y + y*100/scale
		} else {
			scale := 100
			if sess != nil && sess.Scale > 0 {
				scale = sess.Scale
			}
			realX = offsetX + x*100/scale
			realY = offsetY + y*100/scale
		}

		// 1. Atualizar o Segundo Cursor na tela remota com a identidade do operador (AnyDesk Style)
		if globalSecondCursor != nil {
			globalSecondCursor.Move(realX, realY)
		}

		// 2. Arbitragem AnyDesk:
		// Se o usuário local físico estiver ativamente mexendo no mouse (< 600ms),
		// o operador NÃO disputa o cursor do sistema para não travar o usuário local.
		if isPhysicalUserActive() {
			return
		}

		// 3. Usuário local parou de mexer (>= 600ms):
		// O operador remoto se torna o CONTROLE ABSOLUTO!
		inputArbitrationMu.Lock()
		lastSyntheticX = realX
		lastSyntheticY = realY
		lastSyntheticTime = time.Now()
		inputArbitrationMu.Unlock()

		absX := int(math.Round(float64(realX-offsetX) / float64(totalW) * 65535))
		absY := int(math.Round(float64(realY-offsetY) / float64(totalH) * 65535))
		inp := INPUT_MOUSE_STRUCT{Type: INPUT_MOUSE, Mi: MOUSEINPUT{Dx: int32(absX), Dy: int32(absY), DwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK}}
		procSendInput.Call(1, uintptr(unsafe.Pointer(&inp)), uintptr(unsafe.Sizeof(inp)))

	case "mousedown", "mouseup":
		x := int(getFloat("x"))
		y := int(getFloat("y"))
		vw2, _, _ := procGetSystemMetrics.Call(uintptr(SM_CXVIRTUALSCREEN))
		vh2, _, _ := procGetSystemMetrics.Call(uintptr(SM_CYVIRTUALSCREEN))
		vx2, _, _ := procGetSystemMetrics.Call(uintptr(SM_XVIRTUALSCREEN))
		vy2, _, _ := procGetSystemMetrics.Call(uintptr(SM_YVIRTUALSCREEN))
		totalW := int(vw2)
		totalH := int(vh2)
		offsetX := int(int32(vx2))
		offsetY := int(int32(vy2))
		var realX, realY int
		scale := 100
		if sess != nil && sess.Scale > 0 {
			scale = sess.Scale
		}
		if sess != nil && sess.MonitorIdx >= 0 && sess.MonitorIdx < len(monitors) {
			m := monitors[sess.MonitorIdx]
			realX = m.X + x*100/scale
			realY = m.Y + y*100/scale
		} else {
			realX = offsetX + x*100/scale
			realY = offsetY + y*100/scale
		}
		if totalW > 0 && totalH > 0 {
			inputArbitrationMu.Lock()
			lastSyntheticX = realX
			lastSyntheticY = realY
			lastSyntheticTime = time.Now()
			inputArbitrationMu.Unlock()

			absX := int(math.Round(float64(realX-offsetX) / float64(totalW) * 65535))
			absY := int(math.Round(float64(realY-offsetY) / float64(totalH) * 65535))
			moveInp := INPUT_MOUSE_STRUCT{Type: INPUT_MOUSE, Mi: MOUSEINPUT{Dx: int32(absX), Dy: int32(absY), DwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK}}
			procSendInput.Call(1, uintptr(unsafe.Pointer(&moveInp)), uintptr(unsafe.Sizeof(moveInp)))
		}
		btn := "left"
		if v, ok := data["button"]; ok {
			btn = fmt.Sprintf("%v", v)
		}
		var flags uint32
		if inputType == "mousedown" {
			if btn == "right" {
				flags = MOUSEEVENTF_RIGHTDOWN
			} else {
				flags = MOUSEEVENTF_LEFTDOWN
			}
		} else {
			if btn == "right" {
				flags = MOUSEEVENTF_RIGHTUP
			} else {
				flags = MOUSEEVENTF_LEFTUP
			}
		}
		inp := INPUT_MOUSE_STRUCT{Type: INPUT_MOUSE, Mi: MOUSEINPUT{DwFlags: flags}}
		procSendInput.Call(1, uintptr(unsafe.Pointer(&inp)), uintptr(unsafe.Sizeof(inp)))

	case "keydown", "keyup":
		inputArbitrationMu.Lock()
		lastSyntheticTime = time.Now()
		inputArbitrationMu.Unlock()

		// Direct Unicode input for typed characters (preserves Portuguese accents, @, ç, etc.)
		if keyStr, ok := data["key"].(string); ok && len([]rune(keyStr)) == 1 {
			r := []rune(keyStr)[0]
			if r >= 32 {
				var flags uint32 = 0x0004 // KEYEVENTF_UNICODE
				if inputType == "keyup" {
					flags |= KEYEVENTF_KEYUP
				}
				inp := INPUT_KEY_STRUCT{Type: INPUT_KEYBOARD, Ki: KEYBDINPUT{WVk: 0, WScan: uint16(r), DwFlags: flags}}
				procSendInput.Call(1, uintptr(unsafe.Pointer(&inp)), uintptr(unsafe.Sizeof(inp)))
				return
			}
		}
		vk := uint16(getFloat("keyCode"))
		if vk == 0 {
			return
		}
		scan, _, _ := procMapVirtualKey.Call(uintptr(vk), 0)
		var flags uint32
		if inputType == "keyup" {
			flags = KEYEVENTF_KEYUP
		}
		inp := INPUT_KEY_STRUCT{Type: INPUT_KEYBOARD, Ki: KEYBDINPUT{WVk: vk, WScan: uint16(scan), DwFlags: flags}}
		procSendInput.Call(1, uintptr(unsafe.Pointer(&inp)), uintptr(unsafe.Sizeof(inp)))
	}
}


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
	// Aguardar informações de monitor do subprocess (até 2s)
	// O subprocess roda em Session 1 e pode enumerar monitores reais
	var monitors []RDPMonitorInfo
	if v, ok := captureHelpers.Load(sessionID); ok {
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
		monitors = safeEnumMonitors()
		log.Printf("[RDP] STEP2 sem helper, usando monitor padrão")
	}
	a.send(map[string]interface{}{"type": "rdp_ready", "payload": map[string]interface{}{"session_id": sessionID, "monitors": monitors}})
	log.Printf("[RDP] STEP3 rdp_ready sent")
	initQ := int64(75)
	if scale == 100 {
		initQ = 90
	}
	sess := &RDPSession{ID: sessionID, MonitorIdx: monitorIdx, Scale: scale, Running: true, StopChan: make(chan struct{}), HDesk: hDesk, Quality: initQ}
	rdpSessions.Store(sessionID, sess)
	log.Printf("[RDP] STEP4 session stored, launching frame goroutine")
	go func() {
		defer func() {
			if r := recover(); r != nil {
				log.Printf("[RDP] PANIC in frame goroutine: %v", r)
			}
			if hDesk != 0 {
				procCloseDesktop.Call(hDesk)
			}
		}()
		ticker := time.NewTicker(67 * time.Millisecond) // ~15fps budget
		defer ticker.Stop()
		// Adaptive JPEG quality: a.send() is a synchronous WriteMessage under a
		// mutex, so how long it takes is a decent proxy for how congested the
		// WS connection actually is — no separate bandwidth-probing channel
		// needed. Evaluated once per ~1s window (15 frames @ 67ms).
		qualityMax := 85
		qualityMin := 30
		qualityStep := 15
		windowSize := 15
		if scale == 100 {
			qualityMax = 94
			qualityMin = 75 // Em escala 100% preserva alta nitidez e legibilidade de textos
		}
		frameN := 0
		slowFrames := 0
		// Second adaptive tier: once quality has already bottomed out at
		// qualityMin and frames are still arriving slowly, there's no more
		// room in the quality lever — drop capture resolution too. origScale
		// is the ceiling (what the operator picked at connect time);
		// curScale only ever recovers back up to it, never past.
		origScale := sess.Scale
		curScale := sess.Scale
		const (
			scaleMin  = 25
			scaleStep = 25
		)
		// Same kind of timing instrumentation as the subprocess capture
		// loop, but for this side: how often the helper simply had no
		// frame ready within the 200ms wait (subprocess falling behind,
		// or the earlier read already drained it), and how often
		// sendDroppable actually dropped a frame (WS write lock
		// contended by a concurrent telemetry/inventory send).
		var helperTimeouts, droppedSends, totalTicks int
		lastTimingReport := time.Now()
		for {
			select {
			case <-sess.StopChan:
				return
			case <-ticker.C:
				if !sess.Running {
					return
				}
				quality := int(atomic.LoadInt64(&sess.Quality))
				var frame []byte
				var w, h int
				var err error
				var helperState *captureHelperState
				totalTicks++
				if hDesk != 0 {
					frame, w, h, err = captureScreenOnDesktop(hDesk, sess.MonitorIdx, curScale, quality)
				} else {
					// Authorized mode: try helper subprocess first, then fallback
					if v, ok := captureHelpers.Load(sessionID); ok {
						helperState = v.(*captureHelperState)
						select {
						case cf := <-helperState.frames:
							frame = cf.data
							w, h = cf.w, cf.h
						case <-time.After(200 * time.Millisecond):
							// Helper timeout - sem frame neste ciclo
							helperTimeouts++
						}
					} else {
						time.Sleep(50 * time.Millisecond)
					}
				}
				if time.Since(lastTimingReport) >= 5*time.Second && totalTicks > 0 {
					log.Printf("[RDP] Timing: %d ticks, %d timeouts do helper (%.0f%%), %d envios descartados",
						totalTicks, helperTimeouts, 100*float64(helperTimeouts)/float64(totalTicks), droppedSends)
					totalTicks, helperTimeouts, droppedSends = 0, 0, 0
					lastTimingReport = time.Now()
				}
				if err != nil || len(frame) == 0 {
					continue
				}
				fw, fh := w, h
				if fw == 0 || fh == 0 {
					fw = 1920 * curScale / 100
					fh = 1080 * curScale / 100
				}
				sendStart := time.Now()
				sent := a.sendDroppable(map[string]interface{}{
					"type": "rdp_frame",
					"payload": map[string]interface{}{
						"session_id": sessionID,
						"frame":      base64.StdEncoding.EncodeToString(frame),
						"width":      fw,
						"height":     fh,
					},
				})
				// A dropped frame (lock contended by another concurrent
				// send) is at least as bad a signal as a slow one — count
				// it the same way so adaptive quality/scale still react.
				if !sent {
					droppedSends++
				}
				if !sent || time.Since(sendStart) > 55*time.Millisecond {
					slowFrames++
				}
				frameN++
				if frameN >= windowSize {
					newQuality := quality
					if slowFrames > windowSize/2 && quality > qualityMin {
						newQuality = quality - qualityStep
						if newQuality < qualityMin {
							newQuality = qualityMin
						}
					} else if slowFrames == 0 && quality < qualityMax {
						newQuality = quality + qualityStep/2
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
						log.Printf("[RDP] Qualidade JPEG ajustada: %d -> %d (banda)", quality, newQuality)
					}
					// Segundo nível: qualidade já no piso e ainda lento —
					// reduz a resolução de captura. Só recupera de volta até
					// origScale (o que o operador pediu), nunca além.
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
						if helperState != nil {
							if j, jerr := json.Marshal(map[string]int{"scale": newScale}); jerr == nil {
								helperState.sendHelperCmd(0x09, j)
							}
						}
						log.Printf("[RDP] Escala de captura ajustada: %d%% -> %d%% (banda)", curScale, newScale)
						curScale = newScale
					}
					frameN, slowFrames = 0, 0
				}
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

func (a *Agent) changeRDPMonitor(sessionID string, monitorIdx int) {
	updated := false
	if v, ok := rdpSessions.Load(sessionID); ok {
		v.(*RDPSession).MonitorIdx = monitorIdx
		updated = true
	}
	if !updated {
		rdpSessions.Range(func(key, value interface{}) bool {
			value.(*RDPSession).MonitorIdx = monitorIdx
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

