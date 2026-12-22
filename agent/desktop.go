package main

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"golang.org/x/sys/windows"
	"io"
	"log"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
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

