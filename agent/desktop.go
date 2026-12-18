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
	"golang.org/x/sys/windows/svc"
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
	mu         sync.RWMutex
	ID         string
	MonitorIdx int
	Scale      int
	Running    bool
	StopChan   chan struct{}
	stopOnce   sync.Once
	HDesk      uintptr
	Monitors    []RDPMonitorInfo // populated in subprocess mode
	Quality     int64            // JPEG quality, adjusted live
	ForceKey    int32            // atomic: 1 forces immediate full keyframe
	InFlight    int32            // atomic: frames enviados aguardando ACK do browser (anti-bufferbloat)
	LastAckUnix int64            // atomic: UnixMilli do último ACK recebido
}

var (
	rdpSessions      = sync.Map{}
	enumMonMu        sync.Mutex
	enumMonOnce      sync.Once
	enumMonCallback  uintptr
	enumMonCollector []RDPMonitorInfo
)

type winMonitorRect struct{ Left, Top, Right, Bottom int32 }

func enumRDPMonitors() []RDPMonitorInfo {
	enumMonMu.Lock()
	defer enumMonMu.Unlock()

	// Callback criado UMA ÚNICA VEZ — evita estourar limite global de 1024 callbacks do Go Windows
	enumMonOnce.Do(func() {
		enumMonCallback = syscall.NewCallback(func(hMonitor, hdcMonitor uintptr, lprcMonitor *winMonitorRect, dwData uintptr) uintptr {
			idx := len(enumMonCollector)
			enumMonCollector = append(enumMonCollector, RDPMonitorInfo{
				Index:  idx,
				X:      int(lprcMonitor.Left),
				Y:      int(lprcMonitor.Top),
				Width:  int(lprcMonitor.Right - lprcMonitor.Left),
				Height: int(lprcMonitor.Bottom - lprcMonitor.Top),
				Name:   fmt.Sprintf("Monitor %d", idx+1),
			})
			return 1
		})
	})

	enumMonCollector = enumMonCollector[:0]
	procEnumDisplayMonitors.Call(0, 0, enumMonCallback, 0)

	monitors := make([]RDPMonitorInfo, len(enumMonCollector))
	copy(monitors, enumMonCollector)
	// Ordenar por X (e depois Y) para ordem consistente esquerda → direita
	sort.Slice(monitors, func(i, j int) bool {
		if monitors[i].X != monitors[j].X {
			return monitors[i].X < monitors[j].X
		}
		return monitors[i].Y < monitors[j].Y
	})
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

func xmlEscape(s string) string {
	r := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;", "'", "&apos;")
	return r.Replace(s)
}

// getElevatedSessionToken duplica o token SYSTEM do próprio serviço e redireciona seu TokenSessionId
// para a sessão interativa do usuário (Session 1+). Isso garante privilégio elevado (UIPI bypass legítimo)
// para capturar e clicar em janelas Administrativas e prompts UAC (padrão AnyDesk/TeamViewer).
func getElevatedSessionToken(targetSession uintptr) (syscall.Handle, error) {
	var selfTok windows.Token
	if err := windows.OpenProcessToken(windows.CurrentProcess(), windows.TOKEN_ALL_ACCESS, &selfTok); err != nil {
		return 0, fmt.Errorf("OpenProcessToken(self): %w", err)
	}
	defer selfTok.Close()

	var primary uintptr
	const (
		SecurityImpersonation = 2
		TokenPrimary          = 1
	)
	r, _, e := procDuplicateTokenEx.Call(
		uintptr(selfTok), TOKEN_ALL_ACCESS, 0,
		SecurityImpersonation, TokenPrimary,
		uintptr(unsafe.Pointer(&primary)),
	)
	if r == 0 || primary == 0 {
		return 0, fmt.Errorf("DuplicateTokenEx(self): %v", e)
	}

	sid := uint32(targetSession)
	if err := windows.SetTokenInformation(
		windows.Token(primary),
		windows.TokenSessionId,
		(*byte)(unsafe.Pointer(&sid)),
		uint32(unsafe.Sizeof(sid)),
	); err != nil {
		syscall.CloseHandle(syscall.Handle(primary))
		return 0, fmt.Errorf("SetTokenInformation(Session %d): %w", sid, err)
	}
	log.Printf("[RDP] Token SYSTEM elevado pronto para sessão %d (suporte UAC/Admin ativo)", targetSession)
	return syscall.Handle(primary), nil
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

	// 1. Preferir token SYSTEM redirecionado para Session 1 (habilita controle de janelas UAC/Admin)
	// 2. Fallback: token do processo do usuário na sessão (quando agente roda em modo usuário sem LocalSystem)
	// 3. Fallback final: WTSQueryUserToken
	dupToken, tokenErr := getElevatedSessionToken(targetSession)
	if tokenErr != nil {
		log.Printf("[RDP] Token elevado indisponível (%v), usando getSessionToken", tokenErr)
		dupToken, tokenErr = getSessionToken(targetSession)
	}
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
		// 0x01 = full frame (subprocess→service): [2-byte w][2-byte h][JPEG]
		// 0x02 = monitors (subprocess→service): JSON []RDPMonitorInfo
		// 0x03 = input  (service→subprocess): JSON input command
		// 0x04 = monitor_change (service→subprocess): JSON {monitor_idx}
		// 0x0A = delta tiles frame (subprocess→service): JSON {w, h, tiles}
		// 0x0B = idle keepalive (subprocess→service): 0 bytes (tela parada)
		hdr := make([]byte, 5) // tipo(1) + tamanho(4)
		for {
			select {
			case <-state.stop:
				return
			default:
			}
			conn.SetReadDeadline(time.Now().Add(20 * time.Second))
			if _, err := io.ReadFull(conn, hdr); err != nil {
				if !errors.Is(err, io.EOF) && !isConnClosed(err) {
					log.Printf("[RDP] TCP read hdr: %v", err)
				}
				return
			}
			msgType := hdr[0]
			size := binary.BigEndian.Uint32(hdr[1:5])
			if size > 6*1024*1024 {
				log.Printf("[RDP] Msg muito grande: %d tipo=%d", size, msgType)
				return
			}
			var data []byte
			if size > 0 {
				data = make([]byte, size)
				conn.SetReadDeadline(time.Now().Add(10 * time.Second))
				if _, err := io.ReadFull(conn, data); err != nil {
					return
				}
			}
			switch msgType {
			case 0x0B: // Keepalive idle (tela parada — zero banda no WebSocket!)
				continue
			case 0x01: // Full Frame JPEG com w,h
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
			case 0x0A: // Delta Tiles Frame (DeskRT-style)
				var dp struct {
					W     int       `json:"w"`
					H     int       `json:"h"`
					Tiles []RDPTile `json:"tiles"`
				}
				if json.Unmarshal(data, &dp) == nil && len(dp.Tiles) > 0 {
					cf := capturedFrame{tiles: dp.Tiles, isDelta: true, w: dp.W, h: dp.H}
					select {
					case state.frames <- cf:
					default:
						// Nunca descarta keyframe em favor de delta; se fila cheia, substitui delta antigo
						select {
						case old := <-state.frames:
							if !old.isDelta {
								// Preserva keyframe pendente
								select {
								case state.frames <- old:
								default:
								}
								continue
							}
						default:
						}
						select {
						case state.frames <- cf:
						default:
						}
					}
				}
			case 0x0C: // Frame Binário Zero-Copy (DXGI ou GDI): [flags(1)][frameType(1)][w(2)][h(2)][payload...]
				if len(data) < 6 {
					continue
				}
				rawCopy := make([]byte, len(data))
				copy(rawCopy, data)
				isDelta := rawCopy[1] == 0x02
				w := int(binary.BigEndian.Uint16(rawCopy[2:4]))
				h := int(binary.BigEndian.Uint16(rawCopy[4:6]))
				eng := "gdi"
				if rawCopy[0]&0x01 != 0 {
					eng = "dxgi"
				}
				cf := capturedFrame{rawBin: rawCopy, isDelta: isDelta, engine: eng, w: w, h: h}
				select {
				case state.frames <- cf:
				default:
					select {
					case old := <-state.frames:
						if !old.isDelta && isDelta {
							select {
							case state.frames <- old:
							default:
							}
							continue
						}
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
			case 0x0E: // Resposta de chat enviada pelo usuário local
				var reply struct {
					Sender string `json:"sender"`
					Text   string `json:"text"`
				}
				if json.Unmarshal(data, &reply) == nil && strings.TrimSpace(reply.Text) != "" {
					a.send(map[string]interface{}{
						"type": "rdp_chat",
						"payload": map[string]interface{}{
							"session_id": rdpSID,
							"sender":     reply.Sender,
							"text":       reply.Text,
							"from":       "remote",
							"ts":         time.Now().UnixMilli(),
						},
					})
				}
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
	chatInFile := filepath.Join(os.TempDir(), fmt.Sprintf("spektr_chat_in_%d.jsonl", port))
	chatOutFile := filepath.Join(os.TempDir(), fmt.Sprintf("spektr_chat_out_%d.jsonl", port))
	bannerScriptFile := filepath.Join(os.TempDir(), fmt.Sprintf("spektr_banner_%d.ps1", port))
	os.Remove(endSigFile)
	os.Remove(chatInFile)
	os.Remove(chatOutFile)
	os.Remove(bannerScriptFile)

	// Nome amigável do colaborador logado na sessão (evita "HOSTNAME$" quando helper roda elevado como SYSTEM)
	localCollabName := strings.TrimSpace(wtsUserNameForSession(getTargetUserSession()))
	if localCollabName == "" || strings.HasSuffix(localCollabName, "$") {
		envUser := strings.TrimSpace(os.Getenv("USERNAME"))
		if envUser != "" && !strings.HasSuffix(envUser, "$") {
			localCollabName = envUser
		} else {
			localCollabName = "Colaborador"
		}
	}
	if idx := strings.LastIndex(localCollabName, `\`); idx >= 0 && idx+1 < len(localCollabName) {
		localCollabName = localCollabName[idx+1:]
	}

	var bannerCmd *exec.Cmd
	cleanupUI := func() {
		if remoteCursor != nil {
			remoteCursor.Destroy()
		}
		if bannerCmd != nil && bannerCmd.Process != nil {
			_ = bannerCmd.Process.Kill()
			_ = exec.Command("taskkill", "/F", "/T", "/PID", strconv.Itoa(bannerCmd.Process.Pid)).Run()
		}
		// Garantir desbloqueio de teclado/mouse local ao encerrar a sessão
		_, _, _ = procBlockInput.Call(0)
		_ = os.Remove(endSigFile)
		_ = os.Remove(chatInFile)
		_ = os.Remove(chatOutFile)
		_ = os.Remove(bannerScriptFile)
	}
	defer cleanupUI()

	// Em conformidade estrita com a LGPD (Art. 6º, VI - Transparência) e diretrizes trabalhistas do TST,
	// toda sessão remota exibe:
	// 1. Banner flutuante com NOME DO OPERADOR, botão Minimizar/Expandir (nunca cortado!), botão Chat e botão Encerrar.
	// 2. Janela de Chat persistente com histórico completo (não fecha ao apertar Enter!) sincronizada via JSONL.
	displayOp := strings.TrimSpace(operatorName)
	if displayOp == "" {
		displayOp = "Suporte TI"
	}
	safeOpXML := xmlEscape(truncateRunes(displayOp, 28))
	safeLocalNamePS := psSingleQuoteEscape(localCollabName)
	safeEndSigPS := psSingleQuoteEscape(endSigFile)
	safeChatInPS := psSingleQuoteEscape(chatInFile)
	safeChatOutPS := psSingleQuoteEscape(chatOutFile)
	bannerScript := fmt.Sprintf(`$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase

# Excluir banner e chat local da captura de tela RDP (visível apenas para o colaborador conectado)
$script:hasAffinityApi = $false
try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class SpektrCaptureGuard {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SetWindowDisplayAffinity(IntPtr hWnd, uint dwAffinity);
}
"@ -ErrorAction Stop
  $script:hasAffinityApi = $true
} catch {}

function Protect-LocalOverlay($win) {
  if (-not $script:hasAffinityApi -or -not $win) { return }
  $win.Add_SourceInitialized({
    param($sender, $e)
    try {
      $hwnd = (New-Object System.Windows.Interop.WindowInteropHelper $sender).Handle
      if ($hwnd -ne [IntPtr]::Zero) {
        [SpektrCaptureGuard]::SetWindowDisplayAffinity($hwnd, 0x00000011) | Out-Null
      }
    } catch {}
  })
}

# ── 1. Banner Flutuante da Sessão Remota ──
[xml]$x = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
  Title="Spektr RMM" Height="48" SizeToContent="Width" MinWidth="185"
  WindowStyle="None" AllowsTransparency="True" Background="Transparent"
  Topmost="True" ShowInTaskbar="False" WindowStartupLocation="Manual" Left="32" Top="16">
  <Border Name="MainBorder" Background="#000928" BorderBrush="#00965E" BorderThickness="1.5" CornerRadius="23" Padding="10,0" Height="44">
    <Border.Effect>
      <DropShadowEffect Color="#000000" BlurRadius="18" ShadowDepth="3" Opacity="0.7"/>
    </Border.Effect>
    <StackPanel Orientation="Horizontal" VerticalAlignment="Center">
      <Border Name="GripHandle" Cursor="SizeAll" Background="Transparent" Padding="4,4" Margin="0,0,4,0">
        <TextBlock Text="⠿" FontSize="14" Foreground="#64748B" VerticalAlignment="Center"/>
      </Border>
      <StackPanel Orientation="Horizontal" VerticalAlignment="Center" Margin="0,0,10,0">
        <TextBlock Text="⚡" FontSize="13" Foreground="#F59E0B" VerticalAlignment="Center" Margin="0,0,4,0"/>
        <TextBlock Text="Spektr RMM" FontSize="12" FontWeight="Bold" Foreground="#F8FAFC" VerticalAlignment="Center"/>
      </StackPanel>
      <StackPanel Name="StatusPanel" Orientation="Horizontal" VerticalAlignment="Center" Margin="2,0,12,0">
        <Ellipse Width="7" Height="7" Fill="#00965E" Margin="0,0,6,0" VerticalAlignment="Center"/>
        <TextBlock Text="Conectado por: " FontSize="11" Foreground="#94A3B8" VerticalAlignment="Center"/>
        <TextBlock Text="%s" FontSize="11.5" FontWeight="Bold" Foreground="#FFFFFF" VerticalAlignment="Center"/>
      </StackPanel>
      <Button Name="BtnChat" Content=" 💬 Chat "
        Background="#0E2E9B" Foreground="#FFFFFF" BorderThickness="0"
        Height="26" Padding="10,0" Margin="0,0,6,0" FontSize="11" FontWeight="SemiBold" Cursor="Hand" ToolTip="Abrir / Mostrar Chat com o TI">
        <Button.Resources>
          <Style TargetType="Border"><Setter Property="CornerRadius" Value="13"/></Style>
        </Button.Resources>
      </Button>
      <Button Name="BtnMin" Content=" − "
        Background="#1E293B" Foreground="#E2E8F0" BorderThickness="0"
        Height="26" MinWidth="28" Padding="6,0" Margin="0,0,6,0" FontSize="13" FontWeight="Bold" Cursor="Hand" ToolTip="Minimizar barra">
        <Button.Resources>
          <Style TargetType="Border"><Setter Property="CornerRadius" Value="13"/></Style>
        </Button.Resources>
      </Button>
      <Button Name="BtnEnd" Content=" Encerrar "
        Background="#DC2626" Foreground="#FFFFFF" BorderThickness="0"
        Height="26" Padding="12,0" FontWeight="SemiBold" FontSize="11" Cursor="Hand" ToolTip="Encerrar conexão remota">
        <Button.Resources>
          <Style TargetType="Border"><Setter Property="CornerRadius" Value="13"/></Style>
        </Button.Resources>
      </Button>
    </StackPanel>
  </Border>
</Window>
"@
$r = New-Object System.Xml.XmlNodeReader $x
$w = [System.Windows.Markup.XamlReader]::Load($r)
Protect-LocalOverlay $w
$statusPanel = $w.FindName('StatusPanel')
$btnChat = $w.FindName('BtnChat')
$btnEnd  = $w.FindName('BtnEnd')
$btnMin  = $w.FindName('BtnMin')
$script:isMin = $false

function Toggle-Banner {
  $script:isMin = -not $script:isMin
  if ($script:isMin) {
    $statusPanel.Visibility = [System.Windows.Visibility]::Collapsed
    $btnEnd.Visibility = [System.Windows.Visibility]::Collapsed
    $btnMin.Content = ' + Expandir '
    $btnMin.Background = [System.Windows.Media.BrushConverter]::new().ConvertFrom('#0E2E9B')
    $btnMin.Foreground = [System.Windows.Media.Brushes]::White
    $btnMin.ToolTip = 'Expandir barra Spektr RMM'
  } else {
    $statusPanel.Visibility = [System.Windows.Visibility]::Visible
    $btnEnd.Visibility = [System.Windows.Visibility]::Visible
    $btnMin.Content = ' − '
    $btnMin.Background = [System.Windows.Media.BrushConverter]::new().ConvertFrom('#1E293B')
    $btnMin.Foreground = [System.Windows.Media.BrushConverter]::new().ConvertFrom('#E2E8F0')
    $btnMin.ToolTip = 'Minimizar barra'
  }
}

$btnMin.Add_Click({ Toggle-Banner })
$w.Add_MouseDoubleClick({ Toggle-Banner })
$w.Add_MouseLeftButtonDown({ if ($_.ButtonState -eq [System.Windows.Input.MouseButtonState]::Pressed) { $w.DragMove() } })

# ── 2. Janela de Chat Persistente com Histórico (NUNCA fecha no Enter!) ──
$wa = [System.Windows.SystemParameters]::WorkArea
$chatLeft = [Math]::Max(20, $wa.Right - 365)
$chatTop  = [Math]::Max(70, $wa.Bottom - 430)

[xml]$cx = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
  Title="Chat Spektr RMM" Width="345" Height="400"
  WindowStyle="None" AllowsTransparency="True" Background="Transparent"
  Topmost="True" ShowInTaskbar="False" WindowStartupLocation="Manual" Left="$chatLeft" Top="$chatTop">
  <Border Background="#000928" BorderBrush="#0E2E9B" BorderThickness="1.5" CornerRadius="16">
    <Border.Effect>
      <DropShadowEffect Color="#000000" BlurRadius="22" ShadowDepth="4" Opacity="0.75"/>
    </Border.Effect>
    <Grid>
      <Grid.RowDefinitions>
        <RowDefinition Height="Auto"/>
        <RowDefinition Name="RowBody" Height="*"/>
        <RowDefinition Name="RowInput" Height="Auto"/>
      </Grid.RowDefinitions>

      <Border Name="ChatHeader" Grid.Row="0" Background="#0E2E9B" CornerRadius="14,14,0,0" Padding="12,9" Cursor="SizeAll">
        <Grid>
          <Grid.ColumnDefinitions>
            <ColumnDefinition Width="*"/>
            <ColumnDefinition Width="Auto"/>
          </Grid.ColumnDefinitions>
          <StackPanel Orientation="Horizontal" VerticalAlignment="Center">
            <Ellipse Width="7" Height="7" Fill="#00965E" Margin="0,0,7,0"/>
            <TextBlock Text="Chat TI · %s" FontSize="12" FontWeight="Bold" Foreground="#FFFFFF" TextTrimming="CharacterEllipsis"/>
          </StackPanel>
          <Button Name="BtnChatMin" Grid.Column="1" Content=" − " Width="26" Height="22"
            Background="#1E3A8A" Foreground="#FFFFFF" BorderThickness="0" FontWeight="Bold" Cursor="Hand" ToolTip="Minimizar / Expandir Chat">
            <Button.Resources>
              <Style TargetType="Border"><Setter Property="CornerRadius" Value="8"/></Style>
            </Button.Resources>
          </Button>
        </Grid>
      </Border>

      <ScrollViewer Name="ChatScroll" Grid.Row="1" VerticalScrollBarVisibility="Auto" Padding="10,8" Background="#050C24">
        <StackPanel Name="ChatMessages"/>
      </ScrollViewer>

      <Border Name="ChatInputBar" Grid.Row="2" Background="#07102E" CornerRadius="0,0,14,14" Padding="8" BorderBrush="#1E293B" BorderThickness="0,1,0,0">
        <Grid>
          <Grid.ColumnDefinitions>
            <ColumnDefinition Width="*"/>
            <ColumnDefinition Width="Auto"/>
          </Grid.ColumnDefinitions>
          <TextBox Name="TxtChatInput" Grid.Column="0" Height="32" Padding="8,6" FontSize="12"
            Background="#0F172A" Foreground="#FFFFFF" CaretBrush="#FFFFFF" BorderBrush="#334155" BorderThickness="1"/>
          <Button Name="BtnChatSend" Grid.Column="1" Content="Enviar" Margin="6,0,0,0" Padding="12,0" Height="32"
            Background="#00965E" Foreground="#FFFFFF" FontWeight="Bold" FontSize="11.5" BorderThickness="0" Cursor="Hand">
            <Button.Resources>
              <Style TargetType="Border"><Setter Property="CornerRadius" Value="8"/></Style>
            </Button.Resources>
          </Button>
        </Grid>
      </Border>
    </Grid>
  </Border>
</Window>
"@
$cr = New-Object System.Xml.XmlNodeReader $cx
$cw = [System.Windows.Markup.XamlReader]::Load($cr)
Protect-LocalOverlay $cw
$chatHeader  = $cw.FindName('ChatHeader')
$chatScroll  = $cw.FindName('ChatScroll')
$chatPanel   = $cw.FindName('ChatMessages')
$chatInputBar = $cw.FindName('ChatInputBar')
$txtInput    = $cw.FindName('TxtChatInput')
$btnSend     = $cw.FindName('BtnChatSend')
$btnChatMin  = $cw.FindName('BtnChatMin')
$script:chatCollapsed = $false
$script:chatShownOnce = $false
$script:localName = '%s'
$script:chatInPath = '%s'
$script:chatOutPath = '%s'
$script:chatInLineCount = 0

$chatHeader.Add_MouseLeftButtonDown({ if ($_.ButtonState -eq [System.Windows.Input.MouseButtonState]::Pressed) { $cw.DragMove() } })

function Set-ChatCollapsed([bool]$collapsed) {
  $script:chatCollapsed = $collapsed
  if ($collapsed) {
    $chatScroll.Visibility = [System.Windows.Visibility]::Collapsed
    $chatInputBar.Visibility = [System.Windows.Visibility]::Collapsed
    $cw.Height = 40
    $btnChatMin.Content = ' + '
  } else {
    $chatScroll.Visibility = [System.Windows.Visibility]::Visible
    $chatInputBar.Visibility = [System.Windows.Visibility]::Visible
    $cw.Height = 400
    $btnChatMin.Content = ' − '
    $chatScroll.ScrollToEnd()
  }
}

function Show-ChatWindow {
  if (-not $script:chatShownOnce) {
    $script:chatShownOnce = $true
    $cw.Show()
  } elseif ($cw.Visibility -ne [System.Windows.Visibility]::Visible) {
    $cw.Show()
  }
  Set-ChatCollapsed $false
  $cw.Topmost = $false
  $cw.Topmost = $true
  $cw.Activate() | Out-Null
  $txtInput.Focus() | Out-Null
}

function Add-ChatBubble([string]$senderName, [string]$msgText, [bool]$isLocal) {
  $bc = New-Object System.Windows.Media.BrushConverter
  $wrap = New-Object System.Windows.Controls.StackPanel
  $wrap.Margin = New-Object System.Windows.Thickness(0, 3, 0, 5)
  $wrap.HorizontalAlignment = if ($isLocal) { [System.Windows.HorizontalAlignment]::Right } else { [System.Windows.HorizontalAlignment]::Left }

  $meta = New-Object System.Windows.Controls.TextBlock
  $meta.Text = "$senderName · $(Get-Date -Format 'HH:mm')"
  $meta.FontSize = 9.5
  $meta.Foreground = $bc.ConvertFrom('#94A3B8')
  $meta.Margin = New-Object System.Windows.Thickness(4, 0, 4, 2)
  $meta.HorizontalAlignment = $wrap.HorizontalAlignment
  $wrap.Children.Add($meta) | Out-Null

  $bubble = New-Object System.Windows.Controls.Border
  $bubble.CornerRadius = New-Object System.Windows.CornerRadius(12)
  $bubble.Padding = New-Object System.Windows.Thickness(10, 6, 10, 6)
  $bubble.MaxWidth = 265
  $bubble.Background = $bc.ConvertFrom($(if ($isLocal) { '#00965E' } else { '#0E2E9B' }))

  $tb = New-Object System.Windows.Controls.TextBlock
  $tb.Text = $msgText
  $tb.Foreground = [System.Windows.Media.Brushes]::White
  $tb.FontSize = 12
  $tb.TextWrapping = [System.Windows.TextWrapping]::Wrap
  $bubble.Child = $tb
  $wrap.Children.Add($bubble) | Out-Null

  $chatPanel.Children.Add($wrap) | Out-Null
  $chatScroll.ScrollToEnd()
}

function Send-LocalChat {
  $text = $txtInput.Text.Trim()
  if ([string]::IsNullOrWhiteSpace($text)) { return }
  $txtInput.Text = ''
  Add-ChatBubble $script:localName $text $true
  $obj = @{ sender = $script:localName; text = $text } | ConvertTo-Json -Compress
  [System.IO.File]::AppendAllText($script:chatOutPath, ($obj + [Environment]::NewLine), [System.Text.Encoding]::UTF8)
  $txtInput.Focus() | Out-Null
}

$btnChat.Add_Click({ Show-ChatWindow })
$btnChatMin.Add_Click({ Set-ChatCollapsed (-not $script:chatCollapsed) })
$btnSend.Add_Click({ Send-LocalChat })
$txtInput.Add_KeyDown({
  if ($_.Key -eq [System.Windows.Input.Key]::Return) {
    $_.Handled = $true
    Send-LocalChat
  }
})

$btnEnd.Add_Click({
  Set-Content -Path '%s' -Value 'end'
  try { $cw.Close() } catch {}
  $w.Close()
})

# Monitorar processo pai + novas mensagens do operador em tempo real (250ms)
$parentPid = %d
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(250)
$timer.Add_Tick({
  $p = Get-Process -Id $parentPid -ErrorAction SilentlyContinue
  if (-not $p -or $p.HasExited) {
    $timer.Stop()
    try { $cw.Close() } catch {}
    $w.Close()
    [System.Environment]::Exit(0)
  }
  if (Test-Path $script:chatInPath) {
    try {
      $lines = [System.IO.File]::ReadAllLines($script:chatInPath, [System.Text.Encoding]::UTF8)
      if ($lines.Length -gt $script:chatInLineCount) {
        for ($i = $script:chatInLineCount; $i -lt $lines.Length; $i++) {
          $ln = $lines[$i].Trim()
          if ($ln -eq '') { continue }
          $m = $ln | ConvertFrom-Json
          if ($m -and $m.text) {
            $snd = if ($m.sender) { $m.sender } else { 'Suporte TI' }
            Add-ChatBubble $snd $m.text $false
            Show-ChatWindow
          }
        }
        $script:chatInLineCount = $lines.Length
      }
    } catch {}
  }
})
$timer.Start()

$w.ShowDialog() | Out-Null
try { $cw.Close() } catch {}
`, safeOpXML, safeOpXML, safeLocalNamePS, safeChatInPS, safeChatOutPS, safeEndSigPS, os.Getpid())

	// Grava em arquivo .ps1 com UTF-8 BOM para evitar estouro do limite de 32.767 chars do CreateProcessW (-EncodedCommand)
	// e garantir leitura correta de acentos e emojis no PowerShell 5.1.
	psBytes := append([]byte{0xEF, 0xBB, 0xBF}, []byte(bannerScript)...)
	if werr := os.WriteFile(bannerScriptFile, psBytes, 0600); werr != nil {
		log.Printf("[CAP] Falha ao gravar script de banner/chat WPF: %v", werr)
	} else {
		bannerCmd = exec.Command(
			"powershell.exe",
			"-NoProfile",
			"-NonInteractive",
			"-ExecutionPolicy", "Bypass",
			"-WindowStyle", "Hidden",
			"-STA",
			"-File", bannerScriptFile,
		)
		bannerCmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
		if err := bannerCmd.Start(); err == nil {
			log.Printf("[CAP] Floating desktop session banner + persistent chat iniciados (pid=%d)", bannerCmd.Process.Pid)
		} else {
			log.Printf("[CAP] Falha ao iniciar banner/chat WPF: %v", err)
		}
	}

	var chatInMu sync.Mutex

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
	var curQuality int64 = 76
	if scalePercent == 100 {
		curQuality = 78 // Rápido e leve em movimento; nitidez progressiva sobe para 86 ao parar
	}
	getQuality := func() int { return int(atomic.LoadInt64(&curQuality)) }
	setQuality := func(v int) { atomic.StoreInt64(&curQuality, int64(v)) }
	var curScaleVal int64 = int64(scalePercent)
	getScale := func() int { return int(atomic.LoadInt64(&curScaleVal)) }
	setScale := func(v int) { atomic.StoreInt64(&curScaleVal, int64(v)) }
	var forceKey int32 = 1 // 1 força full keyframe imediato no próximo tick
	var monsMu sync.RWMutex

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

	// Goroutine que encaminha respostas do colaborador (chat persistente WPF) para o operador em tempo real (0x0E)
	go func() {
		sentLines := 0
		for {
			time.Sleep(200 * time.Millisecond)
			raw, err := os.ReadFile(chatOutFile)
			if err != nil || len(raw) == 0 {
				continue
			}
			lines := strings.Split(strings.ReplaceAll(string(raw), "\r\n", "\n"), "\n")
			for i := sentLines; i < len(lines); i++ {
				ln := strings.TrimSpace(lines[i])
				if ln == "" {
					continue
				}
				sentLines = i + 1
				var m struct {
					Sender string `json:"sender"`
					Text   string `json:"text"`
				}
				if json.Unmarshal([]byte(ln), &m) == nil && strings.TrimSpace(m.Text) != "" {
					if m.Sender == "" || strings.HasSuffix(m.Sender, "$") {
						m.Sender = localCollabName
					}
					if j, jerr := json.Marshal(m); jerr == nil {
						sendMsg(0x0E, j)
					}
				}
			}
		}
	}()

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
					monsMu.RLock()
					curMons := mons
					monsMu.RUnlock()
					sess := &RDPSession{
						MonitorIdx: getCurMonitor(),
						Scale:      getScale(),
						Monitors:   curMons,
					}
					if mode == "unattended_server" {
						postMessageInput(cmd.InputType, cmd.Data, sess)
					} else {
						// Padrão ostensivo e auditável (LGPD/CLT): SendInput com movimento visível do cursor
						injectInput(cmd.InputType, cmd.Data, sess)
					}
				}
			case 0x04: // Troca de monitor — invalida delta e força keyframe instantâneo
				var cmd struct {
					MonitorIdx int `json:"monitor_idx"`
				}
				if json.Unmarshal(buf, &cmd) == nil {
					updatedMons := enumRDPMonitors()
					if len(updatedMons) > 0 {
						monsMu.Lock()
						mons = updatedMons
						monsMu.Unlock()
					}
					setCurMonitor(cmd.MonitorIdx)
					atomic.StoreInt32(&forceKey, 1)
					log.Printf("[CAP] Monitor trocado para %d (total=%d) — keyframe forçado", cmd.MonitorIdx, len(updatedMons))
				}
			case 0x05: // Ajuste de qualidade JPEG
				var cmd struct {
					Quality int `json:"quality"`
				}
				if json.Unmarshal(buf, &cmd) == nil && cmd.Quality > 0 {
					setQuality(cmd.Quality)
					atomic.StoreInt32(&forceKey, 1)
				}
			case 0x06: // Pedido de leitura do clipboard (Session 1) — responde com 0x07
				text, err := getClipboardText()
				if err != nil {
					text = ""
				}
				sendMsg(0x07, []byte(text))
			case 0x08: // Escrever texto no clipboard (Session 1)
				setClipboardText(string(buf))
			case 0x09: // Ajuste de escala de captura
				var cmd struct {
					Scale int `json:"scale"`
				}
				if json.Unmarshal(buf, &cmd) == nil && cmd.Scale > 0 {
					setScale(cmd.Scale)
					atomic.StoreInt32(&forceKey, 1)
					log.Printf("[CAP] Escala ajustada para %d%%", cmd.Scale)
				}
			case 0x0D: // Chat do operador -> grava no JSONL da janela de chat persistente do colaborador
				var chat struct {
					Sender string `json:"sender"`
					Text   string `json:"text"`
				}
				if json.Unmarshal(buf, &chat) == nil && strings.TrimSpace(chat.Text) != "" {
					line, err := json.Marshal(map[string]string{
						"sender": chat.Sender,
						"text":   chat.Text,
					})
					if err == nil {
						chatInMu.Lock()
						if f, ferr := os.OpenFile(chatInFile, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600); ferr == nil {
							_, _ = f.Write(append(line, '\n'))
							_ = f.Close()
						}
						chatInMu.Unlock()
					}
				}
			case 0x0F: // Trava/destrava de teclado e mouse local (sem ocultar a tela)
				var lockCmd struct {
					Locked bool `json:"locked"`
				}
				if json.Unmarshal(buf, &lockCmd) == nil {
					var flag uintptr
					if lockCmd.Locked {
						flag = 1
					}
					_, _, _ = procBlockInput.Call(flag)
					log.Printf("[CAP] Trava de input local: %v", lockCmd.Locked)
				}
			}
		}
	}()

	// Loop principal DeskRT + DXGI GPU: 30 FPS (33ms) fluido + nitidez progressiva ao parar (0 bytes em idle)
	ticker := time.NewTicker(33 * time.Millisecond)
	defer ticker.Stop()
	lastSentAt := time.Now()
	lastChangeAt := time.Now()
	needsCrisp := false
	for range ticker.C {
		wantKey := atomic.SwapInt32(&forceKey, 0) == 1
		q := getQuality()
		cf, unchanged, ferr := captureDeltaSmart(getCurMonitor(), getScale(), q, wantKey)
		if ferr != nil {
			continue
		}
		if unchanged {
			// Progressive crispness (estilo DeskRT): após 450ms parado, envia 1 keyframe nítido (q=86)
			if needsCrisp && q < 86 && time.Since(lastChangeAt) >= 450*time.Millisecond {
				needsCrisp = false
				if crisp, u2, err2 := captureDeltaSmart(getCurMonitor(), getScale(), 86, true); err2 == nil && !u2 {
					if body := encodeBinaryRDPBody(crisp); len(body) > 0 {
						sendMsg(0x0C, body)
						lastSentAt = time.Now()
						continue
					}
				}
			}
			if time.Since(lastSentAt) >= 3*time.Second {
				sendMsg(0x0B, nil) // keepalive leve para não expirar deadline TCP
				lastSentAt = time.Now()
			}
			continue
		}
		if body := encodeBinaryRDPBody(cf); len(body) > 0 {
			sendMsg(0x0C, body)
			now := time.Now()
			lastSentAt = now
			lastChangeAt = now
			needsCrisp = q < 86
		}
	}
}

const (
	rdpTileCols = 8
	rdpTileRows = 6
	rdpTileMax  = rdpTileCols * rdpTileRows
)

var (
	gdiMu             sync.Mutex
	lastGdiHash       uint64
	lastGdiJpeg       []byte
	lastGdiTime       time.Time
	lastTileHashes    [rdpTileMax]uint64
	lastTileValid     bool
	gdiResMu          sync.Mutex
	cachedDstW        int
	cachedDstH        int
	cachedMonitorIdx  int = -999
	cachedHdcSrc      uintptr
	cachedHdcIsCreate bool
	cachedHdcMem      uintptr
	cachedHBmp        uintptr
	cachedOldBmp      uintptr
	cachedImg         *image.RGBA
	cachedMons        []RDPMonitorInfo
	cachedMonsAt      time.Time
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

func tilePixelHash(img *image.RGBA, x0, y0, tw, th int) uint64 {
	var h uint64 = 14695981039346656037
	pix := img.Pix
	stride := img.Stride
	// Amostra densa (a cada 2 linhas e 2 pixels) detecta até cursor de texto piscando!
	for y := y0; y < y0+th; y += 2 {
		row := y * stride
		end := row + (x0+tw)*4
		for off := row + x0*4; off+3 < end; off += 8 {
			v := uint32(pix[off]) | uint32(pix[off+1])<<8 | uint32(pix[off+2])<<16
			h = (h ^ uint64(v)) * 1099511628211
		}
	}
	return h
}

func swapBGRAInRect(img *image.RGBA, x0, y0, tw, th int) {
	pix := img.Pix
	stride := img.Stride
	for y := y0; y < y0+th; y++ {
		off := y*stride + x0*4
		end := off + tw*4
		for off+7 < end {
			u := (*uint64)(unsafe.Pointer(&pix[off]))
			v := *u
			*u = (v & 0xFF00FF00FF00FF00) | ((v & 0x000000FF000000FF) << 16) | ((v & 0x00FF000000FF0000) >> 16)
			off += 8
		}
		for off+3 < end {
			pix[off], pix[off+2] = pix[off+2], pix[off]
			off += 4
		}
	}
}

// captureDeltaGDI captura a tela usando HALFTONE (sem pixelação), CreateDC("DISPLAY")
// (suporte multi-monitor completo inclusive X negativo) e Tile Delta 8x6 estilo DeskRT.
func captureDeltaGDI(monitorIdx int, scalePercent int, quality int, forceKeyframe bool) (capturedFrame, bool, error) {
	if quality <= 0 {
		quality = 82
	}
	if quality > 92 {
		quality = 92
	}
	if quality < 45 {
		quality = 45
	}
	if scalePercent < 50 || scalePercent > 100 {
		scalePercent = 100
	}

	vx, _, _ := procGetSystemMetrics.Call(uintptr(SM_XVIRTUALSCREEN))
	vy, _, _ := procGetSystemMetrics.Call(uintptr(SM_YVIRTUALSCREEN))
	vw, _, _ := procGetSystemMetrics.Call(uintptr(SM_CXVIRTUALSCREEN))
	vh, _, _ := procGetSystemMetrics.Call(uintptr(SM_CYVIRTUALSCREEN))
	x, y, w, h := int(int32(vx)), int(int32(vy)), int(vw), int(vh)
	if monitorIdx >= 0 {
		gdiResMu.Lock()
		needEnum := len(cachedMons) == 0 || time.Since(cachedMonsAt) > 5*time.Second || cachedMonitorIdx != monitorIdx
		monitors := cachedMons
		gdiResMu.Unlock()
		if needEnum {
			fresh := enumRDPMonitors()
			if len(fresh) == 0 {
				fresh = safeEnumMonitors()
			}
			gdiResMu.Lock()
			cachedMons = fresh
			cachedMonsAt = time.Now()
			monitors = fresh
			gdiResMu.Unlock()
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

	// 1. CreateDCW("DISPLAY") abrange 100% do desktop virtual multi-monitor (inclusive coordenadas negativas)
	if cachedHdcSrc == 0 {
		dispPtr, _ := syscall.UTF16PtrFromString("DISPLAY")
		if dc, _, _ := procCreateDC.Call(uintptr(unsafe.Pointer(dispPtr)), 0, 0, 0); dc != 0 {
			cachedHdcSrc = dc
			cachedHdcIsCreate = true
		} else {
			cachedHdcSrc, _, _ = procGetDC.Call(0)
			cachedHdcIsCreate = false
		}
	}
	if cachedHdcSrc == 0 {
		return capturedFrame{}, false, fmt.Errorf("CreateDC/GetDC failed")
	}

	// 2. Se monitor ou resolução mudou, força Keyframe limpo
	if cachedMonitorIdx != monitorIdx {
		cachedMonitorIdx = monitorIdx
		cachedDstW = 0
		cachedDstH = 0
		lastTileValid = false
		forceKeyframe = true
	}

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
			return capturedFrame{}, false, fmt.Errorf("CreateCompatibleDC/Bitmap failed")
		}
		cachedOldBmp, _, _ = procSelectObject.Call(cachedHdcMem, cachedHBmp)
		// HALFTONE: filtragem bilinear/bicúbica nativa do Windows (elimina serrilhado em textos!)
		if procSetStretchBltMode.Find() == nil {
			procSetStretchBltMode.Call(cachedHdcMem, uintptr(HALFTONE))
		}
		if procSetBrushOrgEx.Find() == nil {
			procSetBrushOrgEx.Call(cachedHdcMem, 0, 0, 0)
		}
		cachedDstW = dstW
		cachedDstH = dstH
		cachedImg = image.NewRGBA(image.Rect(0, 0, dstW, dstH))
		lastTileValid = false
		forceKeyframe = true
	}

	// 3. Captura GDI (BitBlt 1:1 quando 100%, StretchBlt HALFTONE quando escalonado)
	// uintptr(int32(x)) preserva coordenadas negativas de monitores à esquerda/acima corretamente
	if w == dstW && h == dstH && procBitBlt.Find() == nil {
		procBitBlt.Call(cachedHdcMem, 0, 0, uintptr(dstW), uintptr(dstH), cachedHdcSrc, uintptr(int32(x)), uintptr(int32(y)), SRCCOPY)
	} else {
		procStretchBlt.Call(cachedHdcMem, 0, 0, uintptr(dstW), uintptr(dstH), cachedHdcSrc, uintptr(int32(x)), uintptr(int32(y)), uintptr(w), uintptr(h), SRCCOPY)
	}

	bi := BITMAPINFO{}
	bi.BmiHeader.BiSize = int32(unsafe.Sizeof(bi.BmiHeader))
	bi.BmiHeader.BiWidth = int32(dstW)
	bi.BmiHeader.BiHeight = -int32(dstH)
	bi.BmiHeader.BiPlanes = 1
	bi.BmiHeader.BiBitCount = 32
	procGetDIBits.Call(cachedHdcMem, cachedHBmp, 0, uintptr(dstH), uintptr(unsafe.Pointer(&cachedImg.Pix[0])), uintptr(unsafe.Pointer(&bi)), DIB_RGB_COLORS)

	// 4. Dirty-Rect Tile Diffing (grade 8x6 = 48 tiles)
	type dirtyRect struct{ idx, x, y, w, h int; hash uint64 }
	var dirty []dirtyRect
	for row := 0; row < rdpTileRows; row++ {
		y0 := row * dstH / rdpTileRows
		y1 := (row + 1) * dstH / rdpTileRows
		th := y1 - y0
		if th <= 0 {
			continue
		}
		for col := 0; col < rdpTileCols; col++ {
			x0 := col * dstW / rdpTileCols
			x1 := (col + 1) * dstW / rdpTileCols
			tw := x1 - x0
			if tw <= 0 {
				continue
			}
			idx := row*rdpTileCols + col
			hTile := tilePixelHash(cachedImg, x0, y0, tw, th)
			if forceKeyframe || !lastTileValid || hTile != lastTileHashes[idx] {
				dirty = append(dirty, dirtyRect{idx: idx, x: x0, y: y0, w: tw, h: th, hash: hTile})
			}
		}
	}

	// Tela 100% parada -> ZERO bytes na rede!
	if !forceKeyframe && lastTileValid && len(dirty) == 0 {
		return capturedFrame{}, true, nil
	}

	// Se > 60% dos tiles mudaram ou é keyframe, envia 1 Full Keyframe JPEG
	if forceKeyframe || !lastTileValid || len(dirty) > (rdpTileMax*60)/100 {
		swapBGRAInRect(cachedImg, 0, 0, dstW, dstH)
		var buf bytes.Buffer
		if err := jpeg.Encode(&buf, cachedImg, &jpeg.Options{Quality: quality}); err != nil {
			return capturedFrame{}, false, err
		}
		for _, d := range dirty {
			lastTileHashes[d.idx] = d.hash
		}
		lastTileValid = true
		out := make([]byte, buf.Len())
		copy(out, buf.Bytes())
		return capturedFrame{data: out, w: dstW, h: dstH, isDelta: false}, false, nil
	}

	// Caso normal (1 a 28 tiles alterados): codifica APENAS os blocos alterados (zero-copy SubImage!)
	tiles := make([]RDPTile, 0, len(dirty))
	var tBuf bytes.Buffer
	for _, d := range dirty {
		swapBGRAInRect(cachedImg, d.x, d.y, d.w, d.h)
		tBuf.Reset()
		sub := cachedImg.SubImage(image.Rect(d.x, d.y, d.x+d.w, d.y+d.h))
		if err := jpeg.Encode(&tBuf, sub, &jpeg.Options{Quality: quality}); err != nil {
			continue
		}
		rawTile := make([]byte, tBuf.Len())
		copy(rawTile, tBuf.Bytes())
		tiles = append(tiles, RDPTile{
			X: d.x, Y: d.y, W: d.w, H: d.h,
			Raw: rawTile,
		})
		lastTileHashes[d.idx] = d.hash
	}
	if len(tiles) == 0 {
		return capturedFrame{}, true, nil
	}
	return capturedFrame{tiles: tiles, isDelta: true, w: dstW, h: dstH}, false, nil
}

// captureScreenGDI mantido para compatibilidade com chamadas legadas de frame único
func captureScreenGDI(monitorIdx int, scalePercent int, quality int) ([]byte, int, int, error) {
	cf, _, err := captureDeltaGDI(monitorIdx, scalePercent, quality, true)
	if err != nil {
		return nil, 0, 0, err
	}
	return cf.data, cf.w, cf.h, nil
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
			globalSecondCursor.SetLaser(false)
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

	case "laser":
		x := int(getFloat("x"))
		y := int(getFloat("y"))
		vx2, _, _ := procGetSystemMetrics.Call(uintptr(SM_XVIRTUALSCREEN))
		vy2, _, _ := procGetSystemMetrics.Call(uintptr(SM_YVIRTUALSCREEN))
		offsetX := int(int32(vx2))
		offsetY := int(int32(vy2))
		scale := 100
		if sess != nil && sess.Scale > 0 {
			scale = sess.Scale
		}
		var realX, realY int
		if sess != nil && sess.MonitorIdx >= 0 && sess.MonitorIdx < len(monitors) {
			m := monitors[sess.MonitorIdx]
			realX = m.X + x*100/scale
			realY = m.Y + y*100/scale
		} else {
			realX = offsetX + x*100/scale
			realY = offsetY + y*100/scale
		}
		if globalSecondCursor != nil {
			globalSecondCursor.SetLaser(true)
			globalSecondCursor.Move(realX, realY)
		}

	case "laser_off":
		if globalSecondCursor != nil {
			globalSecondCursor.SetLaser(false)
		}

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
			if globalSecondCursor != nil {
				globalSecondCursor.SetLaser(false)
				globalSecondCursor.Move(realX, realY)
			}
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

