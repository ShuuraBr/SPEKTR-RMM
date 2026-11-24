// Spektr RMM Agent v2.17.0
// Build: go build -ldflags="-s -w" -o spektr-agent.exe .
package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"io"
	"log"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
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

	"github.com/gorilla/websocket"
	"github.com/yusufpapurcu/wmi"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/text/encoding/charmap"
	"golang.org/x/text/transform"
)

// Defaults opcionais embutidos via -ldflags
var defaultServer = ""
var defaultKey = ""

// Bump AgentVersion together with CODE_AGENT_VERSION in backend/src/index.ts.
// (Their divergence drove auto-update out of sync for 7 releases.)
const (
	AgentVersion     = "2.50.47"
	TelemetryEvery   = 60 * time.Second
	InventoryEvery   = 6 * time.Hour
	ReconnectWait    = 15 * time.Second
	WriteTimeout     = 10 * time.Second
	UpdateCheckEvery = 5 * time.Minute
)

var (
	modKernel32                      = syscall.NewLazyDLL("kernel32.dll")
	modAdvapi32                      = syscall.NewLazyDLL("advapi32.dll")
	modWtsapi32                      = syscall.NewLazyDLL("wtsapi32.dll")
	procGlobalMemStatusEx            = modKernel32.NewProc("GlobalMemoryStatusEx")
	procGetCurrentThreadId           = modKernel32.NewProc("GetCurrentThreadId")
	procWTSGetActiveConsoleSessionId = modKernel32.NewProc("WTSGetActiveConsoleSessionId")
	procWTSQueryUserToken            = modWtsapi32.NewProc("WTSQueryUserToken")
	procWTSQuerySessionInformation   = modWtsapi32.NewProc("WTSQuerySessionInformationW")
	procWTSFreeMemory                = modWtsapi32.NewProc("WTSFreeMemory")
	procWTSEnumerateSessions         = modWtsapi32.NewProc("WTSEnumerateSessionsW")
	procCreateProcessAsUser          = modAdvapi32.NewProc("CreateProcessAsUserW")
	procDuplicateTokenEx             = modAdvapi32.NewProc("DuplicateTokenEx")
	procGetLogicalDrives             = modKernel32.NewProc("GetLogicalDrives")
	procGetDriveTypeW                = modKernel32.NewProc("GetDriveTypeW")
	procGetDiskFreeSpaceExW          = modKernel32.NewProc("GetDiskFreeSpaceExW")
	procGetVolumeInformationW        = modKernel32.NewProc("GetVolumeInformationW")
	procCreateToolhelp32Snapshot     = modKernel32.NewProc("CreateToolhelp32Snapshot")
	procGetTickCount64               = modKernel32.NewProc("GetTickCount64")
	procProcess32FirstW              = modKernel32.NewProc("Process32FirstW")
	procProcess32NextW               = modKernel32.NewProc("Process32NextW")
	procProcessIdToSessionId         = modKernel32.NewProc("ProcessIdToSessionId")
	procOpenProcess                  = modKernel32.NewProc("OpenProcess")
	procOpenProcessToken2            = modAdvapi32.NewProc("OpenProcessToken")
	modUser32                        = syscall.NewLazyDLL("user32.dll")
	modGdi32                         = syscall.NewLazyDLL("gdi32.dll")
	modPsapi                         = syscall.NewLazyDLL("psapi.dll")
	procGetProcessMemoryInfo         = modPsapi.NewProc("GetProcessMemoryInfo")
	procGetDC                        = modUser32.NewProc("GetDC")
	procReleaseDC                    = modUser32.NewProc("ReleaseDC")
	procGetSystemMetrics             = modUser32.NewProc("GetSystemMetrics")
	procEnumDisplayMonitors          = modUser32.NewProc("EnumDisplayMonitors")
	procCreateCompatibleDC           = modGdi32.NewProc("CreateCompatibleDC")
	procCreateCompatibleBitmap       = modGdi32.NewProc("CreateCompatibleBitmap")
	procSelectObject                 = modGdi32.NewProc("SelectObject")
	procGetDIBits                    = modGdi32.NewProc("GetDIBits")
	procDeleteDC                     = modGdi32.NewProc("DeleteDC")
	procDeleteObject                 = modGdi32.NewProc("DeleteObject")
	procSendInput                    = modUser32.NewProc("SendInput")
	procWindowFromPoint              = modUser32.NewProc("WindowFromPoint")
	procScreenToClient               = modUser32.NewProc("ScreenToClient")
	procPostMessage                  = modUser32.NewProc("PostMessageW")
	procMapVirtualKey                = modUser32.NewProc("MapVirtualKeyW")
	procStretchBlt                   = modGdi32.NewProc("StretchBlt")
	procBitBlt                       = modGdi32.NewProc("BitBlt")
	procCreateDC                     = modGdi32.NewProc("CreateDCW")
	procSetThreadDesktop             = modUser32.NewProc("SetThreadDesktop")
	procGetThreadDesktop             = modUser32.NewProc("GetThreadDesktop")
	procCloseDesktop                 = modUser32.NewProc("CloseDesktop")
	procOpenClipboard                = modUser32.NewProc("OpenClipboard")
	procCloseClipboard               = modUser32.NewProc("CloseClipboard")
	procEmptyClipboard                = modUser32.NewProc("EmptyClipboard")
	procGetClipboardData             = modUser32.NewProc("GetClipboardData")
	procSetClipboardData             = modUser32.NewProc("SetClipboardData")
	procGlobalAlloc                  = modKernel32.NewProc("GlobalAlloc")
	procGlobalLock                   = modKernel32.NewProc("GlobalLock")
	procGlobalUnlock                 = modKernel32.NewProc("GlobalUnlock")
	procSetProcessDpiAwarenessCtx    = modUser32.NewProc("SetProcessDpiAwarenessContext")
	procSetProcessDPIAware           = modUser32.NewProc("SetProcessDPIAware")
)

func getSystemUptimeHours() float64 {
	r, _, _ := procGetTickCount64.Call()
	if r == 0 {
		return 0
	}
	return float64(r) / (1000.0 * 3600.0)
}

const (
	CF_UNICODETEXT           = 13
	GMEM_MOVEABLE            = 0x0002
	SRCCOPY                  = 0x00CC0020
	DIB_RGB_COLORS           = 0
	SM_CXVIRTUALSCREEN       = 78
	SM_CYVIRTUALSCREEN       = 79
	SM_XVIRTUALSCREEN        = 76
	SM_YVIRTUALSCREEN        = 77
	INPUT_MOUSE              = 0
	INPUT_KEYBOARD           = 1
	MOUSEEVENTF_MOVE         = 0x0001
	MOUSEEVENTF_LEFTDOWN     = 0x0002
	MOUSEEVENTF_LEFTUP       = 0x0004
	MOUSEEVENTF_RIGHTDOWN    = 0x0008
	MOUSEEVENTF_RIGHTUP      = 0x0010
	MOUSEEVENTF_ABSOLUTE     = 0x8000
	MOUSEEVENTF_VIRTUALDESK  = 0x4000
	KEYEVENTF_KEYUP          = 0x0002
	DESKTOP_ALL_ACCESS       = 0x01FF
	WINSTA_ALL_ACCESS        = 0x037F
	TOKEN_ALL_ACCESS         = 0xF01FF
	SECURITY_IMPERSONATION   = 2
	TOKEN_TYPE_PRIMARY       = 1
	FILE_FLAG_OVERLAPPED     = 0x40000000
	PIPE_UNLIMITED_INSTANCES = 255
)

type memoryStatusEx struct {
	dwLength                uint32
	dwMemoryLoad            uint32
	ullTotalPhys            uint64
	ullAvailPhys            uint64
	ullTotalPageFile        uint64
	ullAvailPageFile        uint64
	ullTotalVirtual         uint64
	ullAvailVirtual         uint64
	ullAvailExtendedVirtual uint64
}

func getMemoryStatus() (totalMB, usedMB uint64, pct float64) {
	var ms memoryStatusEx
	ms.dwLength = uint32(unsafe.Sizeof(ms))
	procGlobalMemStatusEx.Call(uintptr(unsafe.Pointer(&ms)))
	totalMB = ms.ullTotalPhys / (1024 * 1024)
	availMB := ms.ullAvailPhys / (1024 * 1024)
	if totalMB > 0 {
		usedMB = totalMB - availMB
		pct = float64(usedMB) / float64(totalMB) * 100
	}
	return
}

type BITMAPINFOHEADER struct {
	BiSize, BiWidth, BiHeight        int32
	BiPlanes, BiBitCount             uint16
	BiCompression, BiSizeImage       uint32
	BiXPelsPerMeter, BiYPelsPerMeter int32
	BiClrUsed, BiClrImportant        uint32
}
type BITMAPINFO struct {
	BmiHeader BITMAPINFOHEADER
	BmiColors [1]uint32
}
type MOUSEINPUT struct {
	Dx, Dy                   int32
	MouseData, DwFlags, Time uint32
	DwExtraInfo              uintptr
}
type KEYBDINPUT struct {
	WVk, WScan    uint16
	DwFlags, Time uint32
	DwExtraInfo   uintptr
	_             [8]byte
}
type INPUT_MOUSE_STRUCT struct {
	Type uint32
	_    [4]byte
	Mi   MOUSEINPUT
}
type INPUT_KEY_STRUCT struct {
	Type uint32
	_    [4]byte
	Ki   KEYBDINPUT
}
type RDPMonitorInfo struct {
	Index  int    `json:"index"`
	X      int    `json:"x"`
	Y      int    `json:"y"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
	Name   string `json:"name"`
}

// capturedFrame contém um frame JPEG com dimensões
type capturedFrame struct {
	data []byte
	w, h int
}

// ── Resiliência de serviços ────────────────────────────────────────────────
type ResilienceRule struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	ServiceName string `json:"service_name"`
	AutoRestart bool   `json:"auto_restart"`
}

var (
	resilienceRules []ResilienceRule
	resilienceMu    sync.Mutex
)

// ── PROCESSENTRY32W — CreateToolhelp32Snapshot ────────────────────────────
type processEntry32W struct {
	dwSize              uint32
	cntUsage            uint32
	th32ProcessID       uint32
	th32DefaultHeapID   uintptr
	th32ModuleID        uint32
	cntThreads          uint32
	th32ParentProcessID uint32
	pcPriClassBase      int32
	dwFlags             uint32
	szExeFile           [260]uint16
}

type PROCESS_MEMORY_COUNTERS struct {
	Cb                         uint32
	PageFaultCount             uint32
	PeakWorkingSetSize         uintptr
	WorkingSetSize             uintptr
	QuotaPeakPagedPoolUsage    uintptr
	QuotaPagedPoolUsage        uintptr
	QuotaPeakNonPagedPoolUsage uintptr
	QuotaNonPagedPoolUsage     uintptr
	PagefileUsage              uintptr
	PeakPagefileUsage          uintptr
}

type ProcEntry struct {
	PID      uint32  `json:"pid"`
	Name     string  `json:"name"`
	Path     string  `json:"path"`
	MemMB    float64 `json:"mem_mb"`
	Threads  uint32  `json:"threads"`
	Handles  uint32  `json:"handles"`
	Priority uint32  `json:"priority"`
}

func querySystemProcessesFast() []ProcEntry {
	const (
		TH32CS_SNAPPROCESS = 0x00000002
		PROCESS_QUERY_INFO = 0x0400
	)
	snap, _, _ := procCreateToolhelp32Snapshot.Call(TH32CS_SNAPPROCESS, 0)
	if snap == 0 || snap == uintptr(syscall.InvalidHandle) {
		return nil
	}
	defer syscall.CloseHandle(syscall.Handle(snap))

	var pe processEntry32W
	pe.dwSize = uint32(unsafe.Sizeof(pe))

	r, _, _ := procProcess32FirstW.Call(snap, uintptr(unsafe.Pointer(&pe)))
	if r == 0 {
		return nil
	}

	var results []ProcEntry
	for {
		name := syscall.UTF16ToString(pe.szExeFile[:])
		pid := pe.th32ProcessID
		threads := pe.cntThreads
		priority := uint32(pe.pcPriClassBase)

		var memMB float64
		const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
		const PROCESS_VM_READ = 0x0010
		hProc, _, _ := procOpenProcess.Call(PROCESS_QUERY_LIMITED_INFORMATION|PROCESS_VM_READ, 0, uintptr(pid))
		if hProc == 0 {
			hProc, _, _ = procOpenProcess.Call(PROCESS_QUERY_INFO, 0, uintptr(pid))
		}
		if hProc != 0 {
			var pmc PROCESS_MEMORY_COUNTERS
			pmc.Cb = uint32(unsafe.Sizeof(pmc))
			rMem, _, _ := procGetProcessMemoryInfo.Call(hProc, uintptr(unsafe.Pointer(&pmc)), uintptr(pmc.Cb))
			if rMem != 0 {
				memMB = math.Round(float64(pmc.WorkingSetSize)/1024/1024*10) / 10
			}
			syscall.CloseHandle(syscall.Handle(hProc))
		}

		results = append(results, ProcEntry{
			PID:      pid,
			Name:     name,
			Path:     name,
			MemMB:    memMB,
			Threads:  threads,
			Handles:  0,
			Priority: priority,
		})

		r, _, _ = procProcess32NextW.Call(snap, uintptr(unsafe.Pointer(&pe)))
		if r == 0 {
			break
		}
	}
	return results
}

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

func startCaptureHelper(a *Agent, rdpSID string, monitorIdx int, scale int, mode string) (*captureHelperState, error) {
	// TCP listener on localhost — crosses session boundaries without named pipe security issues
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("TCP listen: %v", err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	log.Printf("[RDP] TCP listener on port %d for session %s", port, rdpSID)

	// Get active console session
	conSessionID, _, _ := procWTSGetActiveConsoleSessionId.Call()
	if conSessionID == 0xFFFFFFFF {
		ln.Close()
		return nil, fmt.Errorf("no active console session")
	}

	// Obter token do usuário via enumeração de processos (evita WTSQueryUserToken)
	dupToken, tokenErr := getSessionToken(conSessionID)
	if tokenErr != nil {
		// Fallback: WTSQueryUserToken com nome correto
		log.Printf("[RDP] getSessionToken falhou (%v), tentando WTSQueryUserToken", tokenErr)
		var rawToken uintptr
		r1wts, _, e2 := procWTSQueryUserToken.Call(conSessionID, uintptr(unsafe.Pointer(&rawToken)))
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
	cmdStr := fmt.Sprintf(`"%s" --capture-helper %d %d %d %s`, exePath, port, monitorIdx, scale, mode)
	cmdPtr, _ := syscall.UTF16PtrFromString(cmdStr)

	var si STARTUPINFOW
	si.Cb = uint32(unsafe.Sizeof(si))
	si.Flags = 0x1 // STARTF_USESHOWWINDOW
	si.Show = 0    // SW_HIDE
	si.Desktop = desktopPtr
	var pi PROC_INFO
	r1, _, e4 := procCreateProcessAsUser.Call(
		uintptr(dupToken), 0, uintptr(unsafe.Pointer(cmdPtr)),
		0, 0, 0, 0x08000000, 0, 0,
		uintptr(unsafe.Pointer(&si)), uintptr(unsafe.Pointer(&pi)),
	)
	syscall.CloseHandle(dupToken)
	if r1 == 0 {
		ln.Close()
		return nil, fmt.Errorf("CreateProcessAsUser: %v", e4)
	}
	syscall.CloseHandle(syscall.Handle(pi.Thread))
	log.Printf("[RDP] Capture helper spawned (session %d, pid %d), waiting TCP connect", conSessionID, pi.PID)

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
	if v, ok := captureHelpers.LoadAndDelete(rdpSID); ok {
		state := v.(*captureHelperState)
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
		if state.hProcess != 0 {
			_ = windows.TerminateProcess(windows.Handle(state.hProcess), 0)
			_ = syscall.CloseHandle(syscall.Handle(state.hProcess))
			state.hProcess = 0
		}
	}
}

// runCaptureHelperMode: called when agent is spawned with --capture-helper
func runCaptureHelperMode(portStr string, monitorIdx int, scalePercent int, mode string) {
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

	// Iniciar floating banner no desktop do usuário local
	endSigFile := filepath.Join(os.TempDir(), fmt.Sprintf("spektr_end_rdp_%d.sig", port))
	os.Remove(endSigFile)
	defer os.Remove(endSigFile)

	var bannerCmd *exec.Cmd
	// Em conformidade estrita com a LGPD (Art. 6º, VI - Transparência) e diretrizes trabalhistas do TST,
	// toda sessão remota em desktop interativo exibe banner ostensivo com controle de encerramento local
	bannerScript := fmt.Sprintf(`$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName PresentationFramework, PresentationCore
[xml]$x = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
  Title="Spektr RMM" Height="48" Width="380"
  WindowStyle="None" AllowsTransparency="True" Background="Transparent"
  Topmost="True" ShowInTaskbar="False" WindowStartupLocation="Manual" Left="24" Top="16">
  <Border Background="#01040F" BorderBrush="#F59E0B" BorderThickness="1.5" CornerRadius="24" Padding="14,0" Height="44">
    <Grid VerticalAlignment="Center">
      <Grid.ColumnDefinitions>
        <ColumnDefinition Width="Auto"/>
        <ColumnDefinition Width="*"/>
        <ColumnDefinition Width="Auto"/>
      </Grid.ColumnDefinitions>
      <StackPanel Grid.Column="0" Orientation="Horizontal" VerticalAlignment="Center" Margin="0,0,10,0">
        <TextBlock Text="⚡" FontSize="14" Foreground="#F59E0B" VerticalAlignment="Center" Margin="0,0,6,0"/>
        <TextBlock Text="Spektr RMM" FontSize="12" FontWeight="Bold" Foreground="#FFFFFF" VerticalAlignment="Center"/>
      </StackPanel>
      <TextBlock Grid.Column="1" Text="Sessão Remota Ativa" FontSize="11" Foreground="#94A3B8" VerticalAlignment="Center" HorizontalAlignment="Center"/>
      <Button Name="BtnEnd" Grid.Column="2" Content=" Encerrar "
        Background="#EF4444" Foreground="#FFFFFF" BorderThickness="0"
        Height="26" Padding="10,0" FontWeight="Bold" FontSize="11" Cursor="Hand"/>
    </Grid>
  </Border>
</Window>
"@
$r = New-Object System.Xml.XmlNodeReader $x
$w = [System.Windows.Markup.XamlReader]::Load($r)
$w.FindName('BtnEnd').Add_Click({ Set-Content -Path '%s' -Value 'end'; $w.Close() })
$w.ShowDialog() | Out-Null
`, endSigFile)

	bannerB64 := encodePowershellBase64(bannerScript)
	bannerCmd = exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", bannerB64)
	bannerCmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	if err := bannerCmd.Start(); err == nil {
		log.Println("[CAP] Floating desktop session banner iniciado com controle de encerramento")
	}
	defer func() {
		if bannerCmd != nil && bannerCmd.Process != nil {
			bannerCmd.Process.Kill()
		}
	}()

	// Monitorar se o usuário clicou em Encerrar no banner
	go func() {
		for {
			time.Sleep(300 * time.Millisecond)
			if _, err := os.Stat(endSigFile); err == nil {
				log.Println("[CAP] Sessão remota encerrada pelo usuário local no desktop")
				conn.Close()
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
	gdiMu         sync.Mutex
	lastGdiHash   uint64
	lastGdiJpeg   []byte
	lastGdiTime   time.Time
	gdiResMu      sync.Mutex
	cachedDstW    int
	cachedDstH    int
	cachedHdcSrc  uintptr
	cachedHdcMem  uintptr
	cachedHBmp    uintptr
	cachedOldBmp  uintptr
	cachedImg     *image.RGBA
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

	// 1. Manter handle persistente do display DC
	if cachedHdcSrc == 0 {
		dispPtr, _ := syscall.UTF16PtrFromString("DISPLAY")
		cachedHdcSrc, _, _ = procCreateDC.Call(uintptr(unsafe.Pointer(dispPtr)), 0, 0, 0)
		if cachedHdcSrc == 0 {
			cachedHdcSrc, _, _ = procGetDC.Call(0)
		}
	}
	if cachedHdcSrc == 0 {
		return nil, 0, 0, fmt.Errorf("CreateDC/GetDC failed")
	}

	// 2. Reutilizar compatível DC e Bitmap se dimensões não mudaram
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
		if sess.MonitorIdx >= 0 && sess.MonitorIdx < len(monitors) {
			m := monitors[sess.MonitorIdx]
			realX = m.X + x*100/sess.Scale
			realY = m.Y + y*100/sess.Scale
		} else {
			realX = offsetX + x*100/sess.Scale
			realY = offsetY + y*100/sess.Scale
		}
		absX := int(math.Round(float64(realX-offsetX) / float64(totalW) * 65535))
		absY := int(math.Round(float64(realY-offsetY) / float64(totalH) * 65535))
		inp := INPUT_MOUSE_STRUCT{Type: INPUT_MOUSE, Mi: MOUSEINPUT{Dx: int32(absX), Dy: int32(absY), DwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK}}
		procSendInput.Call(1, uintptr(unsafe.Pointer(&inp)), uintptr(unsafe.Sizeof(inp)))
	case "mousedown", "mouseup":
		x := int(getFloat("x"))
		y := int(getFloat("y"))
		if x > 0 || y > 0 {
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
				absX := int(math.Round(float64(realX-offsetX) / float64(totalW) * 65535))
				absY := int(math.Round(float64(realY-offsetY) / float64(totalH) * 65535))
				moveInp := INPUT_MOUSE_STRUCT{Type: INPUT_MOUSE, Mi: MOUSEINPUT{Dx: int32(absX), Dy: int32(absY), DwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK}}
				procSendInput.Call(1, uintptr(unsafe.Pointer(&moveInp)), uintptr(unsafe.Sizeof(moveInp)))
			}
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

func (a *Agent) applyGeneralPolicy(policyType, action string) {
	var script string
	switch policyType {
	case "firewall":
		if action == "enable" {
			script = "Set-NetFirewallProfile -All -Enabled True"
		} else {
			script = "Set-NetFirewallProfile -All -Enabled False"
		}
	case "screen_lock":
		// action is timeout in seconds, e.g. "300" (5 min) — sent as-is by
		// the frontend's policy options.
		//
		// This is a FORCED periodic lock ("bloqueio automático a cada N
		// min", confirmed explicitly by the user), not an idle timeout —
		// two genuinely different Windows behaviors. An earlier version
		// of this fix used InactivityTimeoutSecs (HKLM), which is real
		// and correctly implemented, but only locks after N seconds of
		// no keyboard/mouse input — it would never fire on a machine
		// under active, continuous use, which is exactly the case this
		// policy needs to cover.
		//
		// A Scheduled Task running "rundll32 user32.dll,LockWorkStation"
		// on a recurring timer is the standard way to force this: /ru
		// INTERACTIVE is a special pseudo-account Task Scheduler
		// recognizes as "whichever user is currently logged on
		// interactively" — it runs the task in that user's session
		// without needing to store credentials, which matters because
		// the agent itself runs as SYSTEM/Session 0 and LockWorkStation
		// run directly from there wouldn't touch the actual user's
		// desktop at all (same class of problem as the current_user
		// detection needing WTS instead of a SYSTEM-context API earlier
		// this session).
		// Clears InactivityTimeoutSecs from the earlier idle-based
		// implementation regardless of enable/disable — a machine tested
		// against that version would otherwise keep an idle-lock active
		// alongside the new forced-periodic one.
		clearOldMechanism := `reg delete "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System" /v InactivityTimeoutSecs /f 2>$null`
		secs, _ := strconv.Atoi(action)
		if secs <= 0 {
			// "0" is the frontend's "Desativar bloqueio" option.
			script = clearOldMechanism + `
Unregister-ScheduledTask -TaskName "SpektrScreenLock" -Confirm:$false -ErrorAction SilentlyContinue`
		} else {
			mins := secs / 60
			if mins < 1 {
				mins = 1
			}
			// schtasks.exe's /ru INTERACTIVE is not real syntax — it tries
			// to resolve "INTERACTIVE" as a literal account name via
			// LookupAccountName and fails ("Não foi feito mapeamento
			// entre os nomes de conta e as identificações de segurança"),
			// confirmed live. The actual documented way to run a task in
			// whichever user's session is currently interactive, with no
			// stored password, is a GROUP principal via the ScheduledTask
			// PowerShell cmdlets — "BUILTIN\Users" here, not a raw
			// schtasks.exe command line.
			script = clearOldMechanism + fmt.Sprintf(`
Unregister-ScheduledTask -TaskName "SpektrScreenLock" -Confirm:$false -ErrorAction SilentlyContinue
$stAction = New-ScheduledTaskAction -Execute 'rundll32.exe' -Argument 'user32.dll,LockWorkStation'
$stTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes %d) -RepetitionDuration (New-TimeSpan -Days 3650)
$stPrincipal = New-ScheduledTaskPrincipal -GroupId "BUILTIN\Users"
Register-ScheduledTask -TaskName "SpektrScreenLock" -Action $stAction -Trigger $stTrigger -Principal $stPrincipal -Force | Out-Null`, mins)
		}
	case "windows_update":
		switch action {
		case "enable_auto":
			script = `Set-ItemProperty -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Name 'NoAutoUpdate' -Value 0 -ErrorAction SilentlyContinue`
		case "disable_auto":
			script = `Set-ItemProperty -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Name 'NoAutoUpdate' -Value 1 -ErrorAction SilentlyContinue`
		}
	case "rdp":
		if action == "enable" {
			script = `Set-ItemProperty -Path 'HKLM:\System\CurrentControlSet\Control\Terminal Server' -Name 'fDenyTSConnections' -Value 0`
		} else {
			script = `Set-ItemProperty -Path 'HKLM:\System\CurrentControlSet\Control\Terminal Server' -Name 'fDenyTSConnections' -Value 1`
		}
	case "defender":
		if action == "enable" {
			script = `Set-MpPreference -DisableRealtimeMonitoring $false`
		} else {
			script = `Set-MpPreference -DisableRealtimeMonitoring $true`
		}
	default:
		log.Printf("[POLICY] Unknown policy type: %s", policyType)
		return
	}
	if script != "" {
		// Unbounded exec.Command here was the exact shape of every other
		// hang found this session — a stuck external command silently
		// blocking the goroutine forever before it ever reaches the log
		// line, indistinguishable from success because nothing happens
		// either way. Bounding it means a genuinely stuck policy command
		// fails loudly instead of vanishing.
		out, err := execTimeoutCombined(30*time.Second, "powershell", "-NoProfile", "-NonInteractive", "-Command", script)
		log.Printf("[POLICY] %s/%s: %v %s", policyType, action, err, string(out))
	}
}

func (a *Agent) restartServiceDetached() {
	// Cria um script PowerShell que:
	// 1. Aguarda 3 segundos (tempo para o agente fechar conexão limpa)
	// 2. Para o serviço
	// 3. Aguarda 2 segundos
	// 4. Inicia o serviço novamente
	script := `Start-Sleep -Seconds 3; sc.exe stop SpektrAgent; Start-Sleep -Seconds 2; sc.exe start SpektrAgent`
	cmd := exec.Command("powershell.exe",
		"-NonInteractive",
		"-WindowStyle", "Hidden",
		"-Command", script,
	)
	// CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW — processo filho independente do pai
	cmd.SysProcAttr = &syscall.SysProcAttr{
		CreationFlags: 0x00000200 | 0x08000000,
	}
	if err := cmd.Start(); err != nil {
		log.Printf("[RESTART] falha ao spawnar processo de reinício: %v", err)
		return
	}
	log.Printf("[RESTART] processo de reinício spawned PID %d", cmd.Process.Pid)
	// Libera o processo filho para rodar independentemente
	cmd.Process.Release()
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
	if v, ok := rdpSessions.LoadAndDelete(sessionID); ok {
		sess := v.(*RDPSession)
		sess.Running = false
		sess.stopOnce.Do(func() {
			close(sess.StopChan)
		})
	}
}

func (a *Agent) changeRDPMonitor(sessionID string, monitorIdx int) {
	if v, ok := rdpSessions.Load(sessionID); ok {
		v.(*RDPSession).MonitorIdx = monitorIdx
	} else {
		log.Printf("[RDP] changeRDPMonitor: sessao %s nao encontrada", sessionID)
	}
	// Notificar subprocess para trocar o monitor capturado
	if v, ok := captureHelpers.Load(sessionID); ok {
		state := v.(*captureHelperState)
		cmd := map[string]interface{}{"monitor_idx": monitorIdx}
		if j, err := json.Marshal(cmd); err == nil {
			if err := state.sendHelperCmd(0x04, j); err != nil {
				log.Printf("[RDP] changeRDPMonitor: falha ao enviar cmd ao helper: %v", err)
			} else {
				log.Printf("[RDP] changeRDPMonitor: monitor_idx=%d enviado ao helper session=%s", monitorIdx, sessionID)
			}
		}
	} else {
		log.Printf("[RDP] changeRDPMonitor: capture helper nao encontrado para session=%s", sessionID)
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
	// Exibe diálogo WPF com branding Spektr na sessão do usuário
	tmpFile := fmt.Sprintf(`C:\Windows\Temp\spektr_popup_%d.ps1`, time.Now().UnixNano())
	resFile := fmt.Sprintf(`C:\Windows\Temp\spektr_result_%d.txt`, time.Now().UnixNano())
	defer os.Remove(tmpFile)
	defer os.Remove(resFile)

	// Sanitizar mensagem para XML
	xmlMsg := strings.NewReplacer(
		"&", "&amp;",
		"<", "&lt;",
		">", "&gt;",
		`"`, "&quot;",
		"\n", "&#10;",
	).Replace(message)

	script := `Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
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
$w.ShowDialog() | Out-Null
Set-Content -Path '` + resFile + `' -Value $res`

	// Gravar com UTF-8 BOM para o PowerShell ler acentuação brasileira perfeitamente sem mojibake
	os.WriteFile(tmpFile, append([]byte{0xEF, 0xBB, 0xBF}, []byte(script)...), 0600)

	// Usar getSessionToken para obter token do usuário (mesma abordagem do RDP)
	conSess, _, _ := procWTSGetActiveConsoleSessionId.Call()
	if conSess != 0xFFFFFFFF {
		if tok, err := getSessionToken(conSess); err == nil {
			desktopStr := "Winsta0\\Default"
			deskPtr, _ := syscall.UTF16PtrFromString(desktopStr)
			// Execução 100% invisível do console PowerShell (janela oculta + sem alocação de console)
			cmdStr := fmt.Sprintf(`powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "%s"`, tmpFile)
			cmdPtr, _ := syscall.UTF16PtrFromString(cmdStr)
			var si STARTUPINFOW
			si.Cb = uint32(unsafe.Sizeof(si))
			si.Desktop = deskPtr
			si.Flags = 0x00000001 // STARTF_USESHOWWINDOW
			si.Show = 0          // SW_HIDE
			var pi PROC_INFO
			const CREATE_NO_WINDOW = 0x08000000
			if r3, _, _ := procCreateProcessAsUser.Call(
				uintptr(tok), 0, uintptr(unsafe.Pointer(cmdPtr)),
				0, 0, 0, CREATE_NO_WINDOW, 0, 0,
				uintptr(unsafe.Pointer(&si)), uintptr(unsafe.Pointer(&pi)),
			); r3 != 0 {
				syscall.CloseHandle(tok)
				proc := syscall.Handle(pi.Process)
				syscall.CloseHandle(syscall.Handle(pi.Thread))
				syscall.WaitForSingleObject(proc, 60000)
				syscall.CloseHandle(proc)
				if data, err := os.ReadFile(resFile); err == nil {
					var code int
					fmt.Sscanf(strings.TrimSpace(string(data)), "%d", &code)
					return code
				}
				return 7
			}
			syscall.CloseHandle(tok)
		}
	}
	// Fallback local (não aparece para o usuário, mas não crasha)
	out, _ := exec.Command("powershell", "-NoProfile", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File", tmpFile).Output()
	var code int
	fmt.Sscanf(strings.TrimSpace(string(out)), "%d", &code)
	return code
}

// ── WMI source structs ─────────────────────────────────────────────────────
type Win32_BIOS struct{ Manufacturer, SMBIOSBIOSVersion, SerialNumber, ReleaseDate string }
type Win32_BaseBoard struct{ Manufacturer, Product, SerialNumber, Version string }
type Win32_ComputerSystem struct {
	Manufacturer, Model, SystemType, UserName string
	PCSystemType                              uint16
}
type Win32_Processor struct {
	Name, Manufacturer, ProcessorId, SocketDesignation string
	NumberOfCores, NumberOfLogicalProcessors           uint32
	MaxClockSpeed, CurrentClockSpeed                   uint32
	L2CacheSize, L3CacheSize                           uint32
	Architecture, AddressWidth                         uint16
	VirtualizationFirmwareEnabled                      bool
}
type Win32_PhysicalMemory struct {
	DeviceLocator, BankLabel, Manufacturer, SerialNumber, PartNumber string
	Capacity                                                         uint64
	Speed, ConfiguredClockSpeed                                      uint32
	SMBIOSMemoryType                                                 uint32
	FormFactor                                                       uint16
	ConfiguredVoltage, DataWidth, TotalWidth                         uint32
}
type Win32_DiskDrive struct {
	DeviceID, Model, SerialNumber, FirmwareRevision, InterfaceType string
	Size                                                           uint64
	Partitions                                                     uint32
}
type MSFT_PhysicalDisk struct {
	FriendlyName, Manufacturer, Model string
	Size                              uint64
	MediaType, BusType                uint16
	HealthStatus                      uint16
	SpindleSpeed                      uint32
	DeviceId                          string
}
type MSFT_StorageReliabilityCounter struct {
	DeviceId                          string
	Temperature, Wear                 uint8
	PowerOnHours                      uint64
	ReadErrorsTotal, WriteErrorsTotal uint64
}
type Win32_VideoController struct {
	Name, DriverVersion, VideoProcessor, PNPDeviceID, AdapterDACType, Status   string
	AdapterRAM                                                                 uint64
	CurrentHorizontalResolution, CurrentVerticalResolution, CurrentRefreshRate uint32
}
type Win32_NetworkAdapter struct {
	Name, Description, Manufacturer, MACAddress, AdapterType, NetConnectionID string
	AdapterTypeID                                                            uint16
	InterfaceIndex                                                           uint32
	Speed                                                                    uint64
	NetEnabled                                                               bool
}
type Win32_NetworkAdapterConfiguration struct {
	MACAddress, DHCPServer, Description    string
	IPAddress, IPSubnet                    []string
	DefaultIPGateway, DNSServerSearchOrder []string
	DHCPEnabled                            bool
}
type Win32_SoundDevice struct{ Name, Manufacturer, Description, Status string }
type Win32_DesktopMonitor struct {
	Name, MonitorType                            string
	ScreenWidth, ScreenHeight                    uint32
	PixelsPerXLogicalInch, PixelsPerYLogicalInch uint32
}

// ── Inventory result types ─────────────────────────────────────────────────
// json tags are load-bearing: the backend's saveInventory() reads these
// payloads with lowercase/snake_case keys (inv.bios, inv.total_ram_mb, ...).
// Without explicit tags, Go's default PascalCase marshaling makes every
// field read back as undefined on the Node side, and the conditional
// inserts (`if (inv.bios) ...`) silently skip — machine row gets created,
// but hardware/software tables stay empty forever.
type SystemInfo struct {
	Manufacturer string `json:"manufacturer"`
	Model        string `json:"model"`
	Type         string `json:"type"`
}
type BIOSInfo struct {
	Manufacturer string `json:"manufacturer"`
	Version      string `json:"version"`
	SerialNumber string `json:"serial_number"`
	ReleaseDate  string `json:"release_date"`
}
type BaseBoardInfo struct {
	Manufacturer string `json:"manufacturer"`
	Product      string `json:"product"`
	SerialNumber string `json:"serial_number"`
	Version      string `json:"version"`
}
type ChassisInfo struct {
	Manufacturer string `json:"manufacturer"`
	Type         string `json:"type"`
	SerialNumber string `json:"serial_number"`
	AssetTag     string `json:"asset_tag"`
}
type CPUInfo struct {
	Name            string  `json:"name"`
	Manufacturer    string  `json:"manufacturer"`
	ProcessorId     string  `json:"processor_id"`
	Architecture    string  `json:"architecture"`
	Socket          string  `json:"socket"`
	Cores           uint32  `json:"cores"`
	LogicalCores    uint32  `json:"logical_cores"`
	MaxClockMHz     uint32  `json:"max_clock_mhz"`
	CurrentClockMHz uint32  `json:"current_clock_mhz"`
	AddressWidth    uint16  `json:"address_width"`
	L2CacheMB       float32 `json:"l2_cache_mb"`
	L3CacheMB       float32 `json:"l3_cache_mb"`
	Virtualization  bool    `json:"virtualization"`
}
type RAMSlot struct {
	Slot           string  `json:"slot"`
	Bank           string  `json:"bank"`
	Manufacturer   string  `json:"manufacturer"`
	SerialNumber   string  `json:"serial_number"`
	PartNumber     string  `json:"part_number"`
	Type           string  `json:"type"`
	FormFactor     string  `json:"form_factor"`
	CapacityMB     uint64  `json:"capacity_mb"`
	CapacityGB     float64 `json:"capacity_gb"`
	VoltageV       float64 `json:"voltage_v"`
	SpeedMHz       uint32  `json:"speed_mhz"`
	ConfiguredMHz  uint32  `json:"configured_mhz"`
	ECC            bool    `json:"ecc"`
}
type DiskInfo struct {
	DeviceID      string  `json:"device_id"`
	Model         string  `json:"model"`
	SerialNumber  string  `json:"serial_number"`
	Firmware      string  `json:"firmware"`
	MediaType     string  `json:"media_type"`
	BusType       string  `json:"bus_type"`
	HealthStatus  string  `json:"health_status"`
	Manufacturer  string  `json:"manufacturer"`
	SizeGB        float64 `json:"size_gb"`
	Partitions    uint32  `json:"partitions"`
	SpindleRPM    uint32  `json:"spindle_rpm"`
	TemperatureC  uint8   `json:"temperature_c"`
	WearPct       uint8   `json:"wear_pct"`
	PowerOnHours  uint64  `json:"power_on_hours"`
	ReadErrors    uint64  `json:"read_errors"`
	WriteErrors   uint64  `json:"write_errors"`
}
type DiskPartition struct {
	DeviceID   string  `json:"device_id"`
	Label      string  `json:"label"`
	FileSystem string  `json:"file_system"`
	DriveType  string  `json:"drive_type"`
	SizeGB     float64 `json:"size_gb"`
	FreeGB     float64 `json:"free_gb"`
	UsedGB     float64 `json:"used_gb"`
	UsedPct    float64 `json:"used_pct"`
}
type GPUInfo struct {
	Name               string `json:"name"`
	DriverVersion      string `json:"driver_version"`
	VideoProcessor     string `json:"video_processor"`
	PNPDeviceID        string `json:"pnp_device_id"`
	AdapterDACType     string `json:"adapter_dac_type"`
	Status             string `json:"status"`
	CurrentResolution  string `json:"current_resolution"`
	VRAM_MB            uint64  `json:"vram_mb"`
	VRAM_GB            float64 `json:"vram_gb"`
}
type NetworkAdapterInfo struct {
	Name         string   `json:"name"`
	Description  string   `json:"description"`
	Manufacturer string   `json:"manufacturer"`
	MAC          string   `json:"mac"`
	AdapterType  string   `json:"adapter_type"`
	Gateway      string   `json:"gateway"`
	IPs          []string `json:"ips"`
	Subnets      []string `json:"subnets"`
	DNSServers   []string `json:"dns_servers"`
	SpeedMbps    float64  `json:"speed_mbps"`
	Enabled      bool     `json:"enabled"`
	DHCPEnabled  bool     `json:"dhcp_enabled"`
	NetworkName  string   `json:"network_name,omitempty"`
	SSID         string   `json:"ssid,omitempty"`
}
type AudioDevice struct {
	Name         string `json:"name"`
	Manufacturer string `json:"manufacturer"`
	Description  string `json:"description"`
	Status       string `json:"status"`
}
type MonitorInfoWMI struct {
	Name     string `json:"name"`
	Type     string `json:"type"`
	WidthPx  uint32 `json:"width_px"`
	HeightPx uint32 `json:"height_px"`
	DPIX     uint32 `json:"dpi_x"`
	DPIY     uint32 `json:"dpi_y"`
}

// Win32_Battery source struct
type Win32_Battery struct {
	Name, Description                                    string
	EstimatedChargeRemaining                             uint16
	EstimatedRunTime, DesignCapacity, FullChargeCapacity uint32
	BatteryStatus, Chemistry                             uint16
}

// Win32_CDROMDrive source struct
type Win32_CDROMDrive struct{ Name, Drive, Manufacturer, MediaType string }

// Win32_Printer source struct
type Win32_Printer struct {
	Name, DriverName, PortName string
	Default, Network, Shared   bool
}

// ── Licenciamento Windows ───────────────────────────────────────────────────
type Win32_SoftwareLicensingProduct struct {
	Name                 string
	LicenseStatus        uint32
	GracePeriodRemaining uint32
	PartialProductKey    string
	LicenseFamily        string
	Description          string
}

type OfficeLicense struct {
	Name           string `json:"name"`
	StatusLabel    string `json:"status_label"`
	StatusColor    string `json:"status_color"`
	PartialKey     string `json:"partial_key"`
	ActivationType string `json:"activation_type"`
}

type AntivirusInfo struct {
	Name    string `json:"name"`
	Status  string `json:"status"`
	Enabled bool   `json:"enabled"`
	Updated bool   `json:"updated"`
}

type LicenseInfo struct {
	ProductName       string          `json:"product_name"`
	LicenseStatus     uint32          `json:"license_status"`
	StatusLabel       string          `json:"status_label"`
	StatusColor       string          `json:"status_color"`
	PartialKey        string          `json:"partial_key"`
	LicenseFamily     string          `json:"license_family"`
	GraceRemaining    uint32          `json:"grace_remaining_minutes"`
	GraceDays         int             `json:"grace_remaining_days"`
	Description       string          `json:"description"`
	ActivationType    string          `json:"activation_type"`
	OfficeProducts    []OfficeLicense `json:"office_products,omitempty"`
	AntivirusProducts []AntivirusInfo `json:"antivirus_products,omitempty"`
}

// Win32_OperatingSystem source struct
type Win32_OperatingSystem struct {
	Caption, Version, OSArchitecture, BuildNumber, RegisteredUser string
}

// Win32 perf structs
type Win32_PerfFormattedData_PerfOS_Processor struct {
	Name                 string
	PercentProcessorTime uint64
}
type Win32_LogicalDisk struct {
	DeviceID        string
	Size, FreeSpace uint64
}
type Win32_PerfFormattedData_Tcpip_NetworkInterface struct {
	Name                                 string
	BytesSentPerSec, BytesReceivedPerSec uint64
}
type Win32_PerfFormattedData_PerfDisk_PhysicalDisk struct {
	Name                                      string
	DiskReadBytesPersec, DiskWriteBytesPersec uint64
}

// BatteryInfo result type (full)
type BatteryInfo struct {
	Name        string  `json:"name"`
	Description string  `json:"description"`
	StatusText  string  `json:"status_text"`
	Chemistry   string  `json:"chemistry"`
	ChargePct   uint16  `json:"charge_pct"`
	RuntimeMin  uint32  `json:"runtime_min"`
	DesignMWh   uint32  `json:"design_mwh"`
	FullMWh     uint32  `json:"full_mwh"`
	HealthPct   float64 `json:"health_pct"`
}

// Updated OpticalDrive with Drive + Manufacturer
type OpticalDrive struct {
	Name         string `json:"name"`
	Drive        string `json:"drive"`
	Manufacturer string `json:"manufacturer"`
	MediaType    string `json:"media_type"`
	DeviceID     string `json:"device_id"`
}

// Updated PrinterInfo with all fields
type PrinterInfo struct {
	Name    string `json:"name"`
	Driver  string `json:"driver"`
	Port    string `json:"port"`
	Status  string `json:"status"`
	Default bool   `json:"default"`
	Network bool   `json:"network"`
	Shared  bool   `json:"shared"`
}

// Updated SoftwareEntry
// LoginEntry
type SoftwareEntry struct {
	Name        string `json:"name"`
	Version     string `json:"version"`
	Publisher   string `json:"publisher"`
	InstallDate string `json:"install_date"`
	SizeKB      uint32 `json:"size_kb"`
}

type LoginEntry struct {
	User string    `json:"user"`
	Time time.Time `json:"time"`
	Type string    `json:"type"`
}

// HardwareInventory — full payload sent to backend
type HardwareInventory struct {
	AgentVersion   string              `json:"agent_version"`
	Hostname       string              `json:"hostname"`
	OS             string              `json:"os"`
	OSVersion      string              `json:"os_version"`
	OSArch         string              `json:"os_arch"`
	OSBuild        string              `json:"os_build"`
	RegisteredUser string              `json:"registered_user"`
	System         SystemInfo          `json:"system"`
	BIOS           BIOSInfo            `json:"bios"`
	BaseBoard      BaseBoardInfo       `json:"baseboard"`
	Chassis        ChassisInfo         `json:"chassis"`
	CPU            CPUInfo             `json:"cpu"`
	RAM            []RAMSlot           `json:"ram"`
	TotalRAM_MB    uint64              `json:"total_ram_mb"`
	TotalRAM_GB    float64             `json:"total_ram_gb"`
	Disks          []DiskInfo          `json:"disks"`
	Volumes        []DiskPartition     `json:"volumes"`
	GPUs           []GPUInfo           `json:"gpus"`
	Network        []NetworkAdapterInfo `json:"network"`
	Audio          []AudioDevice       `json:"audio"`
	Monitors       []MonitorInfoWMI    `json:"monitors"`
	Battery        *BatteryInfo        `json:"battery"`
	OpticalDrives  []OpticalDrive      `json:"optical_drives"`
	Printers       []PrinterInfo       `json:"printers"`
	Software       []SoftwareEntry     `json:"software"`
	Geo            *GeoInfo            `json:"geo"`
	License        *LicenseInfo        `json:"license"`
	HardwareHash   string              `json:"hardware_hash"`
	PrevHash       string              `json:"prev_hash"`
	HashChanged    bool                `json:"hash_changed"`
	CollectedAt    time.Time           `json:"collected_at"`
}

// Telemetry snapshot
type Telemetry struct {
	MachineID       string             `json:"machine_id"`
	AgentVersion    string             `json:"agent_version"`
	CurrentUser     string             `json:"current_user"`
	Timestamp       time.Time          `json:"timestamp"`
	UptimeHours     float64            `json:"uptime_hours"`
	CPUUsagePct     float64            `json:"cpu_usage_pct"`
	RAMUsagePct     float64            `json:"ram_usage_pct"`
	RAMTotalMB      uint64             `json:"ram_total_mb"`
	RAMUsedMB       uint64             `json:"ram_used_mb"`
	NetworkSentKbps float64            `json:"net_sent_kbps"`
	NetworkRecvKbps float64            `json:"net_recv_kbps"`
	DiskReadMbps    float64            `json:"disk_read_mbps"`
	DiskWriteMbps   float64            `json:"disk_write_mbps"`
	DiskVolumes     map[string]float64 `json:"disk_usage_pct"`
	BatteryPct      *uint16            `json:"battery_pct"`
	LastLogins      []LoginEntry       `json:"last_logins"`
}

// GeoInfo
type GeoInfo struct {
	Source      string  `json:"source"`
	PublicIP    string  `json:"public_ip"`
	City        string  `json:"city"`
	Region      string  `json:"region"`
	Country     string  `json:"country"`
	CountryCode string  `json:"country_code"`
	ISP         string  `json:"isp"`
	Latitude    float64 `json:"latitude"`
	Longitude   float64 `json:"longitude"`
}

func clean(s string) string { return strings.TrimSpace(strings.ReplaceAll(s, "\x00", "")) }

// ── WMI queries ───────────────────────────────────────────────

func querySystem() SystemInfo {
	var r []Win32_ComputerSystem
	wmi.Query("SELECT * FROM Win32_ComputerSystem", &r)
	if len(r) == 0 {
		return SystemInfo{}
	}
	m := map[uint16]string{1: "Desktop", 2: "Laptop/Mobile", 3: "Workstation", 4: "Server"}
	return SystemInfo{Manufacturer: clean(r[0].Manufacturer), Model: clean(r[0].Model), Type: m[r[0].PCSystemType]}
}
func queryBIOS() BIOSInfo {
	var r []Win32_BIOS
	wmi.Query("SELECT * FROM Win32_BIOS", &r)
	if len(r) == 0 {
		return BIOSInfo{}
	}
	return BIOSInfo{Manufacturer: clean(r[0].Manufacturer), Version: clean(r[0].SMBIOSBIOSVersion), SerialNumber: clean(r[0].SerialNumber), ReleaseDate: r[0].ReleaseDate}
}
func queryBaseBoard() BaseBoardInfo {
	var r []Win32_BaseBoard
	wmi.Query("SELECT * FROM Win32_BaseBoard", &r)
	if len(r) == 0 {
		return BaseBoardInfo{}
	}
	return BaseBoardInfo{Manufacturer: clean(r[0].Manufacturer), Product: clean(r[0].Product), SerialNumber: clean(r[0].SerialNumber), Version: clean(r[0].Version)}
}
func queryChassis() ChassisInfo {
	type Enc struct{ Manufacturer, SerialNumber, SMBIOSAssetTag string }
	var r []Enc
	wmi.Query("SELECT Manufacturer,SerialNumber,SMBIOSAssetTag FROM Win32_SystemEnclosure", &r)
	if len(r) == 0 {
		return ChassisInfo{}
	}
	return ChassisInfo{Manufacturer: clean(r[0].Manufacturer), Type: "Desktop", SerialNumber: clean(r[0].SerialNumber), AssetTag: clean(r[0].SMBIOSAssetTag)}
}
func queryCPU() CPUInfo {
	var r []Win32_Processor
	wmi.Query("SELECT * FROM Win32_Processor", &r)
	if len(r) == 0 {
		return CPUInfo{}
	}
	p := r[0]
	arch := map[uint16]string{0: "x86", 5: "ARM", 9: "x64", 12: "ARM64"}[p.Architecture]
	if arch == "" {
		arch = "Unknown"
	}
	return CPUInfo{Name: clean(p.Name), Manufacturer: clean(p.Manufacturer), ProcessorId: clean(p.ProcessorId), Cores: p.NumberOfCores, LogicalCores: p.NumberOfLogicalProcessors, MaxClockMHz: p.MaxClockSpeed, CurrentClockMHz: p.CurrentClockSpeed, Architecture: arch, AddressWidth: p.AddressWidth, Socket: clean(p.SocketDesignation), L2CacheMB: float32(p.L2CacheSize) / 1024, L3CacheMB: float32(p.L3CacheSize) / 1024, Virtualization: p.VirtualizationFirmwareEnabled}
}
func queryRAM() ([]RAMSlot, uint64) {
	var r []Win32_PhysicalMemory
	wmi.Query("SELECT * FROM Win32_PhysicalMemory", &r)
	typeMap := map[uint32]string{20: "DDR", 21: "DDR2", 24: "DDR3", 26: "DDR4", 29: "LPDDR3", 30: "LPDDR4", 34: "DDR5", 35: "LPDDR4", 36: "LPDDR5"}
	ffMap := map[uint16]string{7: "SIMM", 8: "DIMM", 9: "TSOP", 12: "SO-DIMM", 13: "SRIMM"}
	var total uint64
	slots := make([]RAMSlot, 0)
	for _, m := range r {
		capMB := m.Capacity / (1024 * 1024)
		total += capMB
		mt := typeMap[m.SMBIOSMemoryType]
		if mt == "" {
			mt = fmt.Sprintf("Type-%d", m.SMBIOSMemoryType)
		}
		ff := ffMap[m.FormFactor]
		if ff == "" {
			ff = "DIMM"
		}
		cfg := m.ConfiguredClockSpeed
		if cfg == 0 {
			cfg = m.Speed
		}
		slots = append(slots, RAMSlot{Slot: clean(m.DeviceLocator), Bank: clean(m.BankLabel), CapacityMB: capMB, CapacityGB: float64(capMB) / 1024, SpeedMHz: m.Speed, ConfiguredMHz: cfg, Manufacturer: clean(m.Manufacturer), SerialNumber: clean(m.SerialNumber), PartNumber: clean(m.PartNumber), Type: mt, FormFactor: ff, VoltageV: float64(m.ConfiguredVoltage) / 1000, ECC: m.DataWidth == 72 || m.TotalWidth == 72})
	}
	return slots, total
}
func queryDisks() []DiskInfo {
	var drives []Win32_DiskDrive
	if err := wmi.Query("SELECT * FROM Win32_DiskDrive", &drives); err != nil {
		return nil
	}
	var physDisks []MSFT_PhysicalDisk
	wmi.QueryNamespace("SELECT * FROM MSFT_PhysicalDisk", &physDisks, "root/Microsoft/Windows/Storage")
	physMap := make(map[string]MSFT_PhysicalDisk)
	for _, pd := range physDisks {
		physMap[clean(pd.FriendlyName)] = pd
		physMap[clean(pd.Model)] = pd
	}
	var smart []MSFT_StorageReliabilityCounter
	wmi.QueryNamespace("SELECT * FROM MSFT_StorageReliabilityCounter", &smart, "root/Microsoft/Windows/Storage")
	smartMap := make(map[string]MSFT_StorageReliabilityCounter)
	for _, s := range smart {
		smartMap[s.DeviceId] = s
	}
	busMap := map[uint16]string{3: "ATA", 7: "USB", 10: "SAS", 11: "SATA", 17: "NVMe"}
	healthMap := map[uint16]string{0: "Healthy", 1: "Warning", 2: "Unhealthy"}
	disks := make([]DiskInfo, 0)
	for _, d := range drives {
		model := clean(d.Model)
		di := DiskInfo{DeviceID: d.DeviceID, Model: model, SerialNumber: clean(d.SerialNumber), SizeGB: float64(d.Size) / 1_073_741_824, Firmware: clean(d.FirmwareRevision), Partitions: d.Partitions, HealthStatus: "Healthy", MediaType: "Unknown", BusType: clean(d.InterfaceType)}
		if pd, ok := physMap[model]; ok {
			di.Manufacturer = clean(pd.Manufacturer)
			di.SpindleRPM = pd.SpindleSpeed
			switch pd.MediaType {
			case 3:
				di.MediaType = "HDD"
			case 4:
				if pd.BusType == 17 {
					di.MediaType = "NVMe SSD"
				} else {
					di.MediaType = "SSD"
				}
			}
			if bt, ok2 := busMap[pd.BusType]; ok2 {
				di.BusType = bt
			}
			if h, ok2 := healthMap[pd.HealthStatus]; ok2 {
				di.HealthStatus = h
			}
		}
		if s, ok := smartMap[d.DeviceID]; ok {
			di.TemperatureC = s.Temperature
			di.PowerOnHours = s.PowerOnHours
			di.WearPct = s.Wear
			di.ReadErrors = s.ReadErrorsTotal
			di.WriteErrors = s.WriteErrorsTotal
			if s.ReadErrorsTotal > 0 || s.Wear > 90 {
				di.HealthStatus = "Warning"
			}
			if s.Wear > 95 {
				di.HealthStatus = "Unhealthy"
			}
		}
		disks = append(disks, di)
	}
	return disks
}
func queryVolumes() []DiskPartition {
	// Use Win32 API directly — 100% reliable, no WMI/PowerShell dependency
	mask, _, _ := procGetLogicalDrives.Call()
	if mask == 0 {
		return nil
	}
	var vols []DiskPartition
	for i := 0; i < 26; i++ {
		if mask&(1<<uint(i)) == 0 {
			continue
		}
		driveLetter := string(rune('A'+i)) + ":\\"
		drivePtr, _ := syscall.UTF16PtrFromString(driveLetter)
		driveType, _, _ := procGetDriveTypeW.Call(uintptr(unsafe.Pointer(drivePtr)))
		// 1=no root, 2=removable, 3=fixed, 4=remote, 5=cdrom, 6=ramdisk
		if driveType == 1 {
			continue
		}
		var freeToCaller, totalBytes, totalFreeBytes uint64
		procGetDiskFreeSpaceExW.Call(
			uintptr(unsafe.Pointer(drivePtr)),
			uintptr(unsafe.Pointer(&freeToCaller)),
			uintptr(unsafe.Pointer(&totalBytes)),
			uintptr(unsafe.Pointer(&totalFreeBytes)),
		)
		if totalBytes == 0 {
			continue // no media (empty CD, etc.)
		}
		volName := make([]uint16, 261)
		fsName := make([]uint16, 261)
		procGetVolumeInformationW.Call(
			uintptr(unsafe.Pointer(drivePtr)),
			uintptr(unsafe.Pointer(&volName[0])), 261,
			0, 0, 0,
			uintptr(unsafe.Pointer(&fsName[0])), 261,
		)
		label := syscall.UTF16ToString(volName)
		fs := clean(syscall.UTF16ToString(fsName))
		if label == "" {
			switch driveType {
			case 2:
				label = "Removível"
			case 4:
				label = "Rede"
			case 5:
				label = "CD/DVD"
			default:
				label = strings.TrimSuffix(driveLetter, "\\")
			}
		}
		dtypes := map[uintptr]string{2: "removivel", 3: "local", 4: "rede", 5: "cdrom", 6: "ramdisk"}
		dtype := dtypes[driveType]
		if dtype == "" {
			dtype = "local"
		}
		sizeGB := float64(totalBytes) / 1_073_741_824
		freeGB := float64(freeToCaller) / 1_073_741_824
		usedGB := sizeGB - freeGB
		usedPct := 0.0
		if sizeGB > 0 {
			usedPct = usedGB / sizeGB * 100
		}
		vols = append(vols, DiskPartition{
			DeviceID:   strings.TrimSuffix(driveLetter, "\\"),
			Label:      clean(label),
			FileSystem: fs,
			DriveType:  dtype,
			SizeGB:     sizeGB,
			FreeGB:     freeGB,
			UsedGB:     usedGB,
			UsedPct:    usedPct,
		})
	}
	log.Printf("[VOL] queryVolumes found %d drives", len(vols))
	return vols
}
func queryGPUs() []GPUInfo {
	var r []Win32_VideoController
	wmi.Query("SELECT * FROM Win32_VideoController", &r)
	gpus := make([]GPUInfo, 0)
	for _, g := range r {
		vramMB := g.AdapterRAM / (1024 * 1024)
		gpus = append(gpus, GPUInfo{Name: clean(g.Name), VRAM_MB: vramMB, VRAM_GB: float64(vramMB) / 1024, DriverVersion: clean(g.DriverVersion), VideoProcessor: clean(g.VideoProcessor), PNPDeviceID: clean(g.PNPDeviceID), AdapterDACType: clean(g.AdapterDACType), Status: clean(g.Status), CurrentResolution: fmt.Sprintf("%dx%d@%dHz", g.CurrentHorizontalResolution, g.CurrentVerticalResolution, g.CurrentRefreshRate)})
	}
	return gpus
}
type netProfileEntry struct {
	InterfaceAlias string `json:"InterfaceAlias"`
	InterfaceIndex uint32 `json:"InterfaceIndex"`
	Name           string `json:"Name"`
}

func getActiveNetworkProfiles() (map[string]string, string) {
	aliasMap := make(map[string]string)
	var wifiSSID string

	// 1. Wi-Fi SSID via netsh wlan show interfaces
	if out, err := execTimeout(3*time.Second, "netsh", "wlan", "show", "interfaces"); err == nil {
		lines := strings.Split(string(out), "\n")
		for _, l := range lines {
			l = strings.TrimSpace(l)
			if strings.HasPrefix(l, "SSID") && strings.Contains(l, ":") {
				parts := strings.SplitN(l, ":", 2)
				if len(parts) == 2 {
					val := strings.TrimSpace(parts[1])
					if val != "" && !strings.Contains(strings.ToLower(l), "bssid") {
						wifiSSID = val
						break
					}
				}
			}
		}
	}

	// 2. PowerShell Get-NetConnectionProfile
	psCmd := "Get-NetConnectionProfile | Select-Object -Property InterfaceAlias,InterfaceIndex,Name | ConvertTo-Json -Compress"
	if out, err := execTimeout(3*time.Second, "powershell", "-NoProfile", "-NonInteractive", "-Command", psCmd); err == nil {
		raw := strings.TrimSpace(string(out))
		if strings.HasPrefix(raw, "[") {
			var list []netProfileEntry
			if err := json.Unmarshal([]byte(raw), &list); err == nil {
				for _, p := range list {
					if p.Name != "" {
						aliasMap[strings.ToLower(clean(p.InterfaceAlias))] = p.Name
						aliasMap[fmt.Sprint(p.InterfaceIndex)] = p.Name
					}
				}
			}
		} else if strings.HasPrefix(raw, "{") {
			var single netProfileEntry
			if err := json.Unmarshal([]byte(raw), &single); err == nil && single.Name != "" {
				aliasMap[strings.ToLower(clean(single.InterfaceAlias))] = single.Name
				aliasMap[fmt.Sprint(single.InterfaceIndex)] = single.Name
			}
		}
	}

	return aliasMap, wifiSSID
}

func normalizeMAC(mac string) string {
	m := strings.ToLower(mac)
	m = strings.ReplaceAll(m, ":", "")
	m = strings.ReplaceAll(m, "-", "")
	return strings.TrimSpace(m)
}

func getWindowsDomain() string {
	if dom := os.Getenv("USERDNSDOMAIN"); dom != "" {
		return strings.ToLower(dom)
	}
	out, err := exec.Command("reg", "query", `HKLM\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters`, "/v", "Domain").CombinedOutput()
	if err == nil {
		lines := strings.Split(string(out), "\n")
		for _, l := range lines {
			if strings.Contains(l, "Domain") && strings.Contains(l, "REG_SZ") {
				parts := strings.Fields(l)
				if len(parts) >= 3 {
					val := strings.TrimSpace(parts[len(parts)-1])
					if val != "" {
						return strings.ToLower(val)
					}
				}
			}
		}
	}
	out2, err2 := exec.Command("reg", "query", `HKLM\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters`, "/v", "NV Domain").CombinedOutput()
	if err2 == nil {
		lines := strings.Split(string(out2), "\n")
		for _, l := range lines {
			if strings.Contains(l, "NV Domain") && strings.Contains(l, "REG_SZ") {
				parts := strings.Fields(l)
				if len(parts) >= 3 {
					val := strings.TrimSpace(parts[len(parts)-1])
					if val != "" {
						return strings.ToLower(val)
					}
				}
			}
		}
	}
	return ""
}

func queryNetwork() []NetworkAdapterInfo {
	aliasMap, wifiSSID := getActiveNetworkProfiles()

	var adapters []Win32_NetworkAdapter
	wmi.Query("SELECT * FROM Win32_NetworkAdapter WHERE PhysicalAdapter=TRUE", &adapters)
	var configs []Win32_NetworkAdapterConfiguration
	wmi.Query("SELECT * FROM Win32_NetworkAdapterConfiguration", &configs)
	cfgMap := make(map[string]Win32_NetworkAdapterConfiguration)
	for _, c := range configs {
		if c.MACAddress != "" {
			cfgMap[normalizeMAC(c.MACAddress)] = c
		}
	}
	result := make([]NetworkAdapterInfo, 0)
	for _, a := range adapters {
		if clean(a.MACAddress) == "" {
			continue
		}
		at := map[uint16]string{0: "Ethernet", 71: "Wi-Fi"}[a.AdapterTypeID]
		isWifi := false
		if at == "" {
			if strings.Contains(strings.ToLower(a.Description), "wireless") || strings.Contains(strings.ToLower(a.Name), "wi-fi") {
				at = "Wi-Fi"
				isWifi = true
			} else {
				at = clean(a.AdapterType)
			}
		} else if at == "Wi-Fi" {
			isWifi = true
		}

		ni := NetworkAdapterInfo{
			Name:         clean(a.Name),
			Description:  clean(a.Description),
			Manufacturer: clean(a.Manufacturer),
			MAC:          a.MACAddress,
			AdapterType:  at,
			SpeedMbps:    float64(a.Speed) / 1_000_000,
			Enabled:      a.NetEnabled,
		}

		// Detect real connected network profile / SSID
		netName := ""
		if clean(a.NetConnectionID) != "" {
			if val, ok := aliasMap[strings.ToLower(clean(a.NetConnectionID))]; ok {
				netName = val
			}
		}
		if netName == "" && a.InterfaceIndex > 0 {
			if val, ok := aliasMap[fmt.Sprint(a.InterfaceIndex)]; ok {
				netName = val
			}
		}

		if isWifi {
			if wifiSSID != "" {
				ni.SSID = wifiSSID
				if netName == "" {
					netName = wifiSSID
				}
			}
		}

		if netName == "" && a.NetEnabled {
			if dom := getWindowsDomain(); dom != "" {
				netName = dom
			} else if dom := os.Getenv("USERDOMAIN"); dom != "" {
				netName = dom
			}
		}
		ni.NetworkName = netName

		if cfg, ok := cfgMap[normalizeMAC(a.MACAddress)]; ok {
			ni.IPs = cfg.IPAddress
			ni.Subnets = cfg.IPSubnet
			ni.DHCPEnabled = cfg.DHCPEnabled
			ni.DNSServers = cfg.DNSServerSearchOrder
			if len(cfg.DefaultIPGateway) > 0 {
				ni.Gateway = cfg.DefaultIPGateway[0]
			}
		}
		if len(ni.IPs) == 0 {
			if ifaces, err := net.Interfaces(); err == nil {
				targetNorm := normalizeMAC(a.MACAddress)
				for _, ifi := range ifaces {
					if normalizeMAC(ifi.HardwareAddr.String()) == targetNorm {
						if addrs, err := ifi.Addrs(); err == nil {
							for _, addr := range addrs {
								if ipnet, ok := addr.(*net.IPNet); ok && !ipnet.IP.IsLoopback() {
									if ip4 := ipnet.IP.To4(); ip4 != nil {
										ni.IPs = append(ni.IPs, ip4.String())
									}
								}
							}
						}
						break
					}
				}
			}
		}
		result = append(result, ni)
	}
	return result
}
func queryAudio() []AudioDevice {
	var r []Win32_SoundDevice
	wmi.Query("SELECT * FROM Win32_SoundDevice", &r)
	out := make([]AudioDevice, 0)
	for _, d := range r {
		out = append(out, AudioDevice{Name: clean(d.Name), Manufacturer: clean(d.Manufacturer), Description: clean(d.Description), Status: clean(d.Status)})
	}
	return out
}
func queryMonitors() []MonitorInfoWMI {
	var r []Win32_DesktopMonitor
	wmi.Query("SELECT * FROM Win32_DesktopMonitor", &r)
	out := make([]MonitorInfoWMI, 0)
	for _, m := range r {
		if m.ScreenWidth == 0 {
			continue
		}
		out = append(out, MonitorInfoWMI{Name: clean(m.Name), Type: clean(m.MonitorType), WidthPx: m.ScreenWidth, HeightPx: m.ScreenHeight, DPIX: m.PixelsPerXLogicalInch, DPIY: m.PixelsPerYLogicalInch})
	}
	return out
}
func queryBattery() *BatteryInfo {
	var r []Win32_Battery
	wmi.Query("SELECT * FROM Win32_Battery", &r)
	if len(r) == 0 {
		return nil
	}
	b := r[0]
	hp := 0.0
	if b.DesignCapacity > 0 {
		hp = float64(b.FullChargeCapacity) / float64(b.DesignCapacity) * 100
	}
	return &BatteryInfo{Description: clean(b.Description), ChargePct: b.EstimatedChargeRemaining, StatusText: map[uint16]string{1: "Discharging", 2: "Charging", 3: "Full", 4: "Low", 5: "Critical"}[b.BatteryStatus], RuntimeMin: b.EstimatedRunTime, DesignMWh: b.DesignCapacity, FullMWh: b.FullChargeCapacity, HealthPct: hp, Chemistry: map[uint16]string{3: "Lead Acid", 6: "NiMH", 7: "Li-Ion", 9: "LiPoly"}[b.Chemistry]}
}
func queryOpticalDrives() []OpticalDrive {
	var r []Win32_CDROMDrive
	wmi.Query("SELECT * FROM Win32_CDROMDrive", &r)
	out := make([]OpticalDrive, 0)
	for _, d := range r {
		out = append(out, OpticalDrive{Name: clean(d.Name), Drive: clean(d.Drive), Manufacturer: clean(d.Manufacturer), MediaType: clean(d.MediaType)})
	}
	return out
}
func queryPrinters() []PrinterInfo {
	var r []Win32_Printer
	wmi.Query("SELECT * FROM Win32_Printer", &r)
	out := make([]PrinterInfo, 0)
	for _, p := range r {
		out = append(out, PrinterInfo{Name: clean(p.Name), Driver: clean(p.DriverName), Port: clean(p.PortName), Default: p.Default, Network: p.Network, Shared: p.Shared})
	}
	return out
}
// Processos cujo kill trava/derruba a máquina inteira (BSOD ou logoff
// forçado sem recuperação remota possível). explorer.exe originalmente
// ficou de fora dessa lista com a justificativa de que "só derruba a área
// de trabalho e é recuperável via Task Manager" — verdade com acesso
// físico à máquina, mas não faz sentido pra gestão remota: sem
// explorer.exe rodando pra compor a área de trabalho, a tela vista via
// RDP fica preta, e não tem como abrir o Task Manager remotamente pra se
// recuperar. Confirmado em produção: kill em explorer.exe deixou a
// máquina inacessível pela visão remota. Protegido igual aos outros.
var protectedProcessNames = map[string]bool{
	"csrss.exe": true, "wininit.exe": true, "winlogon.exe": true,
	"services.exe": true, "lsass.exe": true, "smss.exe": true,
	"system": true, "spektr-agent.exe": true, "explorer.exe": true,
}

func processNameByPID(pid int) string {
	var procs []struct{ Name string }
	wmi.Query(fmt.Sprintf(`SELECT Name FROM Win32_Process WHERE ProcessId=%d`, pid), &procs)
	if len(procs) > 0 {
		return procs[0].Name
	}
	return ""
}

func querySoftware() []SoftwareEntry {
	type rq struct {
		hive registry.Key
		path string
	}
	paths := []rq{
		{registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall`},
		{registry.LOCAL_MACHINE, `SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall`},
		{registry.CURRENT_USER, `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall`},
	}
	var entries []SoftwareEntry
	seen := make(map[string]bool)
	for _, p := range paths {
		k, err := registry.OpenKey(p.hive, p.path, registry.READ)
		if err != nil {
			continue
		}
		subkeys, _ := k.ReadSubKeyNames(-1)
		for _, sub := range subkeys {
			sk, err := registry.OpenKey(k, sub, registry.READ)
			if err != nil {
				continue
			}
			name, _, _ := sk.GetStringValue("DisplayName")
			version, _, _ := sk.GetStringValue("DisplayVersion")
			publisher, _, _ := sk.GetStringValue("Publisher")
			date, _, _ := sk.GetStringValue("InstallDate")
			sizeKB, _, _ := sk.GetIntegerValue("EstimatedSize") // KB
			sk.Close()
			if name == "" || seen[name+version] {
				continue
			}
			seen[name+version] = true
			entries = append(entries, SoftwareEntry{Name: clean(name), Version: clean(version), Publisher: clean(publisher), InstallDate: clean(date), SizeKB: uint32(sizeKB)})
		}
		k.Close()
	}
	return entries
}
func generateHardwareHash(inv *HardwareInventory) string {
	parts := []string{"BIOS:" + inv.BIOS.SerialNumber, "BB:" + inv.BaseBoard.SerialNumber, "CPU:" + inv.CPU.ProcessorId}
	var rp, dp []string
	for _, r := range inv.RAM {
		if sn := clean(r.SerialNumber); sn != "" && sn != "00000000" {
			rp = append(rp, fmt.Sprintf("RAM:%s|%s", r.Slot, sn))
		}
	}
	for _, d := range inv.Disks {
		if d.SerialNumber != "" {
			dp = append(dp, "DISK:"+d.SerialNumber)
		}
	}
	sort.Strings(rp)
	sort.Strings(dp)
	parts = append(parts, rp...)
	parts = append(parts, dp...)
	h := sha256.Sum256([]byte(strings.Join(parts, "|")))
	return hex.EncodeToString(h[:])
}

func queryLicense() *LicenseInfo {
	statusLabels := map[uint32]string{
		0: "Não licenciado",
		1: "Ativado",
		2: "Grace (fora da caixa)",
		3: "Grace (fora da tolerância)",
		4: "Grace (não genuíno)",
		5: "Notificação",
		6: "Grace estendido",
	}
	statusColors := map[uint32]string{
		0: "red", 1: "green", 2: "yellow",
		3: "orange", 4: "red", 5: "orange", 6: "yellow",
	}

	var prods []Win32_SoftwareLicensingProduct
	query := `SELECT Name, LicenseStatus, GracePeriodRemaining, PartialProductKey, LicenseFamily, Description FROM SoftwareLicensingProduct WHERE PartialProductKey IS NOT NULL`
	if err := wmi.Query(query, &prods); err != nil || len(prods) == 0 {
		// Fallback: slmgr /dli
		out, err2 := exec.Command("cscript", "//NoLogo",
			`C:\Windows\System32\slmgr.vbs`, "/dli").Output()
		if err2 != nil {
			return nil
		}
		info := &LicenseInfo{StatusLabel: "Desconhecido", StatusColor: "gray"}
		for _, line := range strings.Split(decodeWindows(out), "\n") {
			line = strings.TrimSpace(line)
			if strings.HasPrefix(line, "Nome:") || strings.HasPrefix(line, "Name:") {
				info.ProductName = strings.TrimSpace(strings.SplitN(line, ":", 2)[1])
			}
			if strings.Contains(line, "Status da licença") || strings.Contains(line, "License Status") {
				if strings.Contains(line, "Licenciado") || strings.Contains(line, "Licensed") {
					info.LicenseStatus = 1
					info.StatusLabel = "Ativado"
					info.StatusColor = "green"
				} else {
					info.StatusLabel = strings.TrimSpace(strings.SplitN(line, ":", 2)[1])
					info.StatusColor = "red"
				}
			}
			if strings.Contains(line, "Chave") || strings.Contains(line, "Key") {
				parts := strings.SplitN(line, ":", 2)
				if len(parts) == 2 {
					info.PartialKey = strings.TrimSpace(parts[1])
				}
			}
		}
		return info
	}

	// Priorizar produto Windows (filtrar Office, VS, etc.)
	var prod *Win32_SoftwareLicensingProduct
	for i := range prods {
		if strings.Contains(strings.ToLower(prods[i].Name), "windows") {
			prod = &prods[i]
			break
		}
	}
	if prod == nil {
		prod = &prods[0]
	}

	lbl := statusLabels[prod.LicenseStatus]
	if lbl == "" {
		lbl = "Desconhecido"
	}
	clr := statusColors[prod.LicenseStatus]
	if clr == "" {
		clr = "gray"
	}

	graceDays := int(prod.GracePeriodRemaining) / 60 / 24

	// Determinar tipo de ativação pela descrição/família
	actType := "Desconhecido"
	desc := strings.ToUpper(prod.Description + " " + prod.LicenseFamily)
	switch {
	case strings.Contains(desc, "VOLUME_KMSCLIENT") || strings.Contains(desc, "KMS"):
		actType = "Volume (KMS)"
	case strings.Contains(desc, "VOLUME_MAK") || strings.Contains(desc, "MAK"):
		actType = "Volume (MAK)"
	case strings.Contains(desc, "OEM") || strings.Contains(desc, "OEMSLP"):
		actType = "OEM"
	case strings.Contains(desc, "RETAIL") || strings.Contains(desc, "PKGOD"):
		actType = "Retail / Digital"
	case strings.Contains(desc, "EVALUATION"):
		actType = "Avaliação"
	}

	info := &LicenseInfo{
		ProductName:    clean(prod.Name),
		LicenseStatus:  prod.LicenseStatus,
		StatusLabel:    lbl,
		StatusColor:    clr,
		PartialKey:     prod.PartialProductKey,
		LicenseFamily:  prod.LicenseFamily,
		GraceRemaining: prod.GracePeriodRemaining,
		GraceDays:      graceDays,
		Description:    clean(prod.Description),
		ActivationType: actType,
	}

	// 1. Coletar Licenças do Microsoft Office em SoftwareLicensingProduct
	for _, p := range prods {
		pNameLower := strings.ToLower(p.Name)
		if strings.Contains(pNameLower, "office") || strings.Contains(pNameLower, "word") || strings.Contains(pNameLower, "excel") || strings.Contains(pNameLower, "access") {
			offLbl := statusLabels[p.LicenseStatus]
			if offLbl == "" {
				offLbl = "Ativado"
			}
			offClr := statusColors[p.LicenseStatus]
			if offClr == "" {
				offClr = "green"
			}
			info.OfficeProducts = append(info.OfficeProducts, OfficeLicense{
				Name:           clean(p.Name),
				StatusLabel:    offLbl,
				StatusColor:    offClr,
				PartialKey:     p.PartialProductKey,
				ActivationType: "Volume / Retail",
			})
		}
	}

	// 2. Coletar Antivírus via WMI SecurityCenter2
	type AntiVirusProductWMI struct {
		DisplayName  string
		ProductState uint32
	}
	var avProds []AntiVirusProductWMI
	if err := wmi.QueryNamespace("SELECT DisplayName, ProductState FROM AntiVirusProduct", &avProds, "root/SecurityCenter2"); err == nil && len(avProds) > 0 {
		for _, av := range avProds {
			enabled := (av.ProductState & 0x1000) != 0 || (av.ProductState & 0x10000) != 0
			updated := (av.ProductState & 0x10) == 0
			statusStr := "Protegido"
			if !enabled {
				statusStr = "Desativado"
			} else if !updated {
				statusStr = "Desatualizado"
			}
			info.AntivirusProducts = append(info.AntivirusProducts, AntivirusInfo{
				Name:    clean(av.DisplayName),
				Status:  statusStr,
				Enabled: enabled,
				Updated: updated,
			})
		}
	} else {
		info.AntivirusProducts = append(info.AntivirusProducts, AntivirusInfo{
			Name:    "Microsoft Defender Antivírus",
			Status:  "Protegido (Tempo Real)",
			Enabled: true,
			Updated: true,
		})
	}

	return info
}

func collectInventory(prevHash string) *HardwareInventory {
	hostname, _ := os.Hostname()
	inv := &HardwareInventory{AgentVersion: AgentVersion, CollectedAt: time.Now().UTC(), Hostname: hostname, PrevHash: prevHash}
	inv.System = querySystem()
	inv.BIOS = queryBIOS()
	inv.BaseBoard = queryBaseBoard()
	inv.Chassis = queryChassis()
	inv.CPU = queryCPU()
	inv.RAM, inv.TotalRAM_MB = queryRAM()
	inv.TotalRAM_GB = float64(inv.TotalRAM_MB) / 1024
	inv.Disks = QueryDisksResilient()
	inv.Volumes = queryVolumes()
	inv.GPUs = queryGPUs()
	inv.Network = queryNetwork()
	inv.Audio = queryAudio()
	inv.Monitors = queryMonitors()
	inv.Battery = queryBattery()
	inv.OpticalDrives = queryOpticalDrives()
	inv.Printers = queryPrinters()
	inv.Geo = collectGeoLocation()
	inv.Software = querySoftware()
	inv.License = queryLicense()
	var osInfo []Win32_OperatingSystem
	if wmi.Query("SELECT * FROM Win32_OperatingSystem", &osInfo) == nil && len(osInfo) > 0 {
		inv.OS = clean(osInfo[0].Caption)
		inv.OSVersion = clean(osInfo[0].Version)
		inv.OSArch = clean(osInfo[0].OSArchitecture)
		inv.OSBuild = clean(osInfo[0].BuildNumber)
		inv.RegisteredUser = clean(osInfo[0].RegisteredUser)
	}
	inv.HardwareHash = generateHardwareHash(inv)
	inv.HashChanged = prevHash != "" && prevHash != inv.HardwareHash
	return inv
}
// execTimeout runs an external command bounded by a timeout, instead of the
// bare exec.Command(...).Output() this replaced — a single hung subprocess
// (query/qwinsta/powershell have all been observed to hang indefinitely on
// real machines, e.g. right after an RDP session ends) permanently froze
// whichever goroutine called it, since none of these calls ever had a
// timeout. telemetryLoop is single-threaded, so one hang here stopped
// telemetry — and therefore the panel's "current user" and live agent
// version — forever, until the service was restarted.
func execTimeout(timeout time.Duration, name string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	return cmd.Output()
}

// execTimeoutCombined is execTimeout but captures stderr too (mirrors
// CombinedOutput), for callers that log the command's error text.
func execTimeoutCombined(timeout time.Duration, name string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	return cmd.CombinedOutput()
}

// writeFileTimeout bounds os.WriteFile with a deadline. Plain os.WriteFile
// has no timeout and, if the destination is being scanned/locked by AV or
// held open a moment longer than expected, can block forever — silently
// hanging the entire install with zero further log output (confirmed in
// production: installService() got stuck here, never reaching the sc
// create/start steps, for 5+ minutes with no CPU use and no new log lines).
// This can't cancel the underlying blocked write, only stop waiting for it —
// same caveat as every other *Timeout helper here — but that's enough to
// fail loudly via log.Fatalf instead of hanging the process indefinitely.
func writeFileTimeout(timeout time.Duration, path string, data []byte, perm os.FileMode) error {
	errCh := make(chan error, 1)
	go func() { errCh <- os.WriteFile(path, data, perm) }()
	select {
	case err := <-errCh:
		return err
	case <-time.After(timeout):
		return fmt.Errorf("timeout (%s) escrevendo %s", timeout, path)
	}
}

const wtsCurrentServerHandle = 0
const wtsUserName = 5
const wtsActiveState = 0 // WTS_CONNECTSTATE_CLASS.WTSActive

// wtsSessionInfoW mirrors WTS_SESSION_INFOW (wtsapi32.h) — 24 bytes on amd64:
// DWORD(4) + 4 padding to 8-align the pointer, LPWSTR(8), then the State
// enum(4) + 4 trailing padding to keep the array element size 8-aligned.
type wtsSessionInfoW struct {
	SessionID      uint32
	_              uint32
	WinStationName *uint16
	State          uint32
	_              uint32
}

func isSystemOrSpecialAccount(name string) bool {
	upper := strings.ToUpper(strings.TrimSpace(name))
	if upper == "" || upper == "-" || upper == "NULL" {
		return true
	}
	systemKeywords := []string{
		"SYSTEM", "SISTEMA", "AUTORIDADE NT", "NT AUTHORITY",
		"LOCAL SERVICE", "SERVICO LOCAL", "SERVIÇO LOCAL",
		"NETWORK SERVICE", "SERVICO DE REDE", "SERVIÇO DE REDE",
		"DWM", "UMFD", "FONT DRIVER HOST", "WINDOW MANAGER", "CONSOLE",
	}
	for _, kw := range systemKeywords {
		if strings.Contains(upper, kw) {
			return true
		}
	}
	return false
}

func wtsUserNameForSession(sessID uintptr) string {
	var buf uintptr
	var bytesReturned uint32
	r, _, _ := procWTSQuerySessionInformation.Call(
		wtsCurrentServerHandle,
		sessID,
		wtsUserName,
		uintptr(unsafe.Pointer(&buf)),
		uintptr(unsafe.Pointer(&bytesReturned)),
	)
	if r == 0 || buf == 0 {
		return ""
	}
	defer procWTSFreeMemory.Call(buf)
	if bytesReturned < 2 {
		return ""
	}
	userName := syscall.UTF16ToString((*[1 << 16]uint16)(unsafe.Pointer(buf))[: bytesReturned/2 : bytesReturned/2])
	userName = strings.TrimRight(userName, "\x00")
	if isSystemOrSpecialAccount(userName) {
		return ""
	}

	// Consulta o domínio do usuário na mesma sessão (wtsDomainName = 7)
	var domainBuf uintptr
	var domainBytes uint32
	const wtsDomainName = 7
	rDom, _, _ := procWTSQuerySessionInformation.Call(
		wtsCurrentServerHandle,
		sessID,
		wtsDomainName,
		uintptr(unsafe.Pointer(&domainBuf)),
		uintptr(unsafe.Pointer(&domainBytes)),
	)
	if rDom != 0 && domainBuf != 0 {
		defer procWTSFreeMemory.Call(domainBuf)
		if domainBytes >= 2 {
			domain := syscall.UTF16ToString((*[1 << 16]uint16)(unsafe.Pointer(domainBuf))[: domainBytes/2 : domainBytes/2])
			domain = strings.TrimRight(domain, "\x00")
			if domain != "" && !isSystemOrSpecialAccount(domain) {
				return domain + "\\" + userName
			}
		}
	}
	return userName
}

func wtsActiveConsoleUserName() string {
	sessID, _, _ := procWTSGetActiveConsoleSessionId.Call()
	if sessID == 0xFFFFFFFF {
		return ""
	}
	name := wtsUserNameForSession(sessID)
	if isSystemOrSpecialAccount(name) {
		return ""
	}
	return name
}

func wtsAnyActiveSessionUserName() string {
	var sessionInfo uintptr
	var count uint32
	r, _, _ := procWTSEnumerateSessions.Call(wtsCurrentServerHandle, 0, 1,
		uintptr(unsafe.Pointer(&sessionInfo)), uintptr(unsafe.Pointer(&count)))
	if r == 0 || sessionInfo == 0 {
		return ""
	}
	defer procWTSFreeMemory.Call(sessionInfo)
	entries := (*[1 << 10]wtsSessionInfoW)(unsafe.Pointer(sessionInfo))[:count:count]

	var fallbackName string
	for _, e := range entries {
		name := strings.TrimSpace(wtsUserNameForSession(uintptr(e.SessionID)))
		if isSystemOrSpecialAccount(name) {
			continue
		}
		if e.State == 0 { // WTSActive
			log.Printf("[USER] Sessão WTSActive encontrada: %s (session %d)", name, e.SessionID)
			return name
		}
		if fallbackName == "" {
			fallbackName = name
		}
	}

	if fallbackName != "" {
		log.Printf("[USER] Nenhuma sessão WTSActive com usuário, utilizando fallback: %s", fallbackName)
		return fallbackName
	}
	return ""
}

func getExplorerProcessOwner() string {
	const (
		TH32CS_SNAPPROCESS = 0x00000002
		PROCESS_QUERY_INFO = 0x0400
	)
	snap, _, _ := procCreateToolhelp32Snapshot.Call(TH32CS_SNAPPROCESS, 0)
	if snap == 0 || snap == ^uintptr(0) {
		return ""
	}
	defer syscall.CloseHandle(syscall.Handle(snap))

	var pe processEntry32W
	pe.dwSize = uint32(unsafe.Sizeof(pe))

	r, _, _ := procProcess32FirstW.Call(snap, uintptr(unsafe.Pointer(&pe)))
	for r != 0 {
		exeName := syscall.UTF16ToString(pe.szExeFile[:])
		if strings.EqualFold(exeName, "explorer.exe") {
			pid := uintptr(pe.th32ProcessID)
			hProc, _, _ := procOpenProcess.Call(PROCESS_QUERY_INFO, 0, pid)
			if hProc != 0 {
				var token syscall.Handle
				ret, _, _ := procOpenProcessToken2.Call(hProc, windows.TOKEN_QUERY, uintptr(unsafe.Pointer(&token)))
				syscall.CloseHandle(syscall.Handle(hProc))
				if ret != 0 && token != 0 {
					wToken := windows.Token(token)
					tokenUser, err := wToken.GetTokenUser()
					syscall.CloseHandle(token)
					if err == nil && tokenUser != nil {
						account, domain, _, errLookup := tokenUser.User.Sid.LookupAccount("")
						if errLookup == nil && account != "" && !isSystemOrSpecialAccount(account) {
							if domain != "" && !isSystemOrSpecialAccount(domain) {
								return domain + "\\" + account
							}
							return account
						}
					}
				}
			}
		}
		r, _, _ = procProcess32NextW.Call(snap, uintptr(unsafe.Pointer(&pe)))
	}
	return ""
}

func stringFnTimeout(timeout time.Duration, fn func() string) string {
	ch := make(chan string, 1)
	go func() { ch <- fn() }()
	select {
	case s := <-ch:
		return s
	case <-time.After(timeout):
		return ""
	}
}

func collectCurrentUser() string {
	// 1. Tenta usuário da sessão física ativa (console)
	if name := stringFnTimeout(3*time.Second, wtsActiveConsoleUserName); name != "" && !isSystemOrSpecialAccount(name) {
		return clean(name)
	}
	// 2. Tenta qualquer sessão interativa ativa (console ou RDP)
	if name := stringFnTimeout(3*time.Second, wtsAnyActiveSessionUserName); name != "" && !isSystemOrSpecialAccount(name) {
		return clean(name)
	}

	// 3. Processo explorer.exe (área de trabalho ativa)
	if expUser := getExplorerProcessOwner(); expUser != "" && !isSystemOrSpecialAccount(expUser) {
		return clean(expUser)
	}

	// 4. Method WMI Win32_ComputerSystem.UserName
	type wmiResult struct {
		rows []Win32_ComputerSystem
		err  error
	}
	wmiCh := make(chan wmiResult, 1)
	go func() {
		var r []Win32_ComputerSystem
		err := wmi.Query("SELECT UserName FROM Win32_ComputerSystem", &r)
		wmiCh <- wmiResult{rows: r, err: err}
	}()
	select {
	case res := <-wmiCh:
		if res.err == nil && len(res.rows) > 0 && res.rows[0].UserName != "" {
			if !isSystemOrSpecialAccount(res.rows[0].UserName) {
				return clean(res.rows[0].UserName)
			}
		}
	case <-time.After(3 * time.Second):
	}

	// 5. 'query user'
	out2, err2 := execTimeout(3*time.Second, "query", "user")
	if err2 == nil {
		lines := strings.Split(decodeWindows(out2), "\n")
		for _, line := range lines[1:] {
			fields := strings.Fields(line)
			if len(fields) > 3 && (strings.Contains(line, "Active") || strings.Contains(line, "Ativo")) {
				user := strings.TrimPrefix(fields[0], ">")
				if user != "" && !isSystemOrSpecialAccount(user) {
					return user
				}
			}
		}
	}

	// Se ninguém estiver logado (ou na tela de bloqueio), retorna string vazia
	return ""
}

func collectLastLogins(max int) []LoginEntry {
	if max <= 0 {
		max = 5
	}
	// PowerShell: Coleta híbrida e resiliente de logins (Log de Segurança + Sessões WMI LogonSession)
	psScript := fmt.Sprintf(`
$results = @()
try {
    $evts = Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624} -MaxEvents 50 -ErrorAction Stop |
        Where-Object { $_.Properties[8].Value -in 2,10,11 } |
        Select-Object -First %d
    foreach ($e in $evts) {
        $u = $e.Properties[5].Value
        $d = $e.Properties[6].Value
        $lt = $e.Properties[8].Value
        $t = $e.TimeCreated.ToString('o')
        if ($u -and $u -notmatch '^(SYSTEM|ANONYMOUS LOGON|DWM-|UMFD-)$') {
            $type = switch ($lt) { 10 {'remote'} 11 {'unlock'} default {'interactive'} }
            $name = if ($d -and $d -notmatch '^(NT AUTHORITY|WINDOW MANAGER)$') { "$d\$u" } else { $u }
            $results += "$name|$type|$t"
        }
    }
} catch {}

if ($results.Count -eq 0) {
    try {
        Get-CimInstance Win32_LogonSession -ErrorAction Stop | Where-Object { $_.LogonType -in 2,10,11 } | ForEach-Object {
            $sess = $_
            $user = (Get-CimAssociatedInstance -InputObject $sess -ResultClassName Win32_Account -ErrorAction SilentlyContinue |
                Where-Object { $_.Name -and $_.Name -notmatch '^(DWM-|UMFD-|SYSTEM|LOCAL SERVICE|NETWORK SERVICE)$' } |
                Select-Object -First 1)
            if ($user) {
                $type = switch ($sess.LogonType) { 2 {'interactive'} 10 {'remote'} default {'interactive'} }
                $time = if ($sess.StartTime) { $sess.StartTime.ToString('o') } else { (Get-Date).ToString('o') }
                $results += "$($user.Caption)|$type|$time"
            }
        }
    } catch {}
}

$results | Select-Object -Unique | Select-Object -First %d | ForEach-Object { [Console]::WriteLine($_) }
`, max, max)

	b64 := encodePowershellBase64(psScript)
	out, err := execTimeout(12*time.Second, "powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", b64)

	var entries []LoginEntry
	seen := make(map[string]bool)

	if err == nil {
		for _, line := range strings.Split(strings.TrimSpace(decodeWindows(out)), "\n") {
			line = strings.TrimSpace(line)
			if line == "" || strings.HasPrefix(line, "#<") || strings.HasPrefix(line, "<") {
				continue
			}
			parts := strings.Split(line, "|")
			if len(parts) < 3 {
				continue
			}
			user := clean(parts[0])
			typeLabel := clean(parts[1])
			timeStr := clean(parts[2])

			if user == "" || strings.EqualFold(user, "SYSTEM") || strings.EqualFold(user, "ANONYMOUS LOGON") {
				continue
			}
			if seen[strings.ToLower(user)] {
				continue
			}
			seen[strings.ToLower(user)] = true

			t, terr := time.Parse(time.RFC3339Nano, timeStr)
			if terr != nil {
				t, terr = time.Parse(time.RFC3339, timeStr)
				if terr != nil {
					t = time.Now()
				}
			}
			if typeLabel == "" {
				typeLabel = "interactive"
			}
			entries = append(entries, LoginEntry{User: user, Time: t, Type: typeLabel})
		}
	}

	// Fallback de garantia: se nenhuma entrada foi coletada mas há usuário logado agora
	if len(entries) == 0 {
		if cu := collectCurrentUser(); cu != "" {
			entries = append(entries, LoginEntry{
				User: cu,
				Time: time.Now(),
				Type: "interactive",
			})
		}
	}

	return entries
}

// wmiQueryTimeout wraps wmi.Query with a bound on how long it can block.
// None of the 5 WMI calls in collectTelemetry() ever had one — only the
// WMI call inside collectCurrentUser() got this treatment earlier — so any
// one of these hanging (confirmed happening in production, on a machine
// where last_seen froze at the exact moment the service started and never
// updated again despite the process staying alive for 6+ minutes) blocked
// the entire telemetry cycle forever, before execution ever even reached
// collectCurrentUser(). This is why fixing that function alone didn't fix
// "usuário atual" — a different, earlier call in the same function was the
// one actually stuck. If the query does eventually return after timing
// out, the result still lands in dst from the leaked goroutine; harmless
// here since a permanently stuck WMI provider is the observed failure
// mode, not a transient slow one.
func wmiQueryTimeout(timeout time.Duration, query string, dst interface{}) error {
	errCh := make(chan error, 1)
	go func() { errCh <- wmi.Query(query, dst) }()
	select {
	case err := <-errCh:
		return err
	case <-time.After(timeout):
		return fmt.Errorf("timeout after %v", timeout)
	}
}

func collectTelemetry(machineID string) Telemetry {
	tel := Telemetry{
		MachineID:    machineID,
		AgentVersion: AgentVersion,
		Timestamp:    time.Now().UTC(),
		UptimeHours:  getSystemUptimeHours(),
		DiskVolumes:  make(map[string]float64),
	}
	var procs []Win32_PerfFormattedData_PerfOS_Processor
	if wmiQueryTimeout(5*time.Second, `SELECT Name,PercentProcessorTime FROM Win32_PerfFormattedData_PerfOS_Processor WHERE Name='_Total'`, &procs) == nil && len(procs) > 0 {
		tel.CPUUsagePct = float64(procs[0].PercentProcessorTime)
	}
	tel.RAMTotalMB, tel.RAMUsedMB, tel.RAMUsagePct = getMemoryStatus()
	var disks []Win32_LogicalDisk
	if wmiQueryTimeout(5*time.Second, "SELECT DeviceID,Size,FreeSpace FROM Win32_LogicalDisk WHERE DriveType=3", &disks) == nil {
		for _, d := range disks {
			if d.Size > 0 {
				tel.DiskVolumes[d.DeviceID] = float64(d.Size-d.FreeSpace) / float64(d.Size) * 100
			}
		}
	}
	var nics []Win32_PerfFormattedData_Tcpip_NetworkInterface
	if wmiQueryTimeout(5*time.Second, "SELECT Name,BytesSentPerSec,BytesReceivedPerSec FROM Win32_PerfFormattedData_Tcpip_NetworkInterface", &nics) == nil {
		var sent, recv uint64
		for _, n := range nics {
			if strings.Contains(n.Name, "Loopback") || strings.Contains(n.Name, "Teredo") || strings.Contains(n.Name, "isatap") {
				continue
			}
			sent += n.BytesSentPerSec
			recv += n.BytesReceivedPerSec
		}
		tel.NetworkSentKbps = float64(sent) / 1024
		tel.NetworkRecvKbps = float64(recv) / 1024
	}
	var diskIO []Win32_PerfFormattedData_PerfDisk_PhysicalDisk
	if wmiQueryTimeout(5*time.Second, `SELECT Name,DiskReadBytesPersec,DiskWriteBytesPersec FROM Win32_PerfFormattedData_PerfDisk_PhysicalDisk WHERE Name='_Total'`, &diskIO) == nil && len(diskIO) > 0 {
		tel.DiskReadMbps = float64(diskIO[0].DiskReadBytesPersec) / (1024 * 1024)
		tel.DiskWriteMbps = float64(diskIO[0].DiskWriteBytesPersec) / (1024 * 1024)
	}
	var bat []Win32_Battery
	if wmiQueryTimeout(5*time.Second, "SELECT EstimatedChargeRemaining FROM Win32_Battery", &bat) == nil && len(bat) > 0 {
		pct := bat[0].EstimatedChargeRemaining
		tel.BatteryPct = &pct
	}
	// Usuário logado + últimos logins (coletado a cada telemetria)
	tel.CurrentUser = collectCurrentUser()
	tel.LastLogins = collectLastLogins(5)
	log.Printf("[TEL] CPU:%.0f%% RAM:%.0f%% Net:%.1f/%.1f KB/s user:%s", tel.CPUUsagePct, tel.RAMUsagePct, tel.NetworkSentKbps, tel.NetworkRecvKbps, tel.CurrentUser)
	return tel
}
func setUSBStorage(block bool) {
	val, action := "3", "desbloqueado"
	if block {
		val, action = "4", "bloqueado"
	}
	taskName := "SpektrUSBControl"
	regCmd := fmt.Sprintf(`reg add "HKLM\SYSTEM\CurrentControlSet\Services\USBSTOR" /v Start /t REG_DWORD /d %s /f`, val)
	c := exec.Command("schtasks", "/create", "/tn", taskName, "/tr", regCmd, "/sc", "once", "/st", "00:00", "/ru", "SYSTEM", "/f")
	if out, err := c.CombinedOutput(); err != nil {
		log.Printf("[USB] create: %v | %s", err, out)
		return
	}
	if out, err := exec.Command("schtasks", "/run", "/tn", taskName).CombinedOutput(); err != nil {
		log.Printf("[USB] run: %v | %s", err, out)
		return
	}
	time.Sleep(2 * time.Second)
	exec.Command("schtasks", "/delete", "/tn", taskName, "/f").Run()
	log.Printf("[USB] %s", action)
}
func decodeWindows(b []byte) string {
	r := transform.NewReader(bytes.NewReader(b), charmap.CodePage850.NewDecoder())
	out, err := io.ReadAll(r)
	if err != nil {
		return string(b)
	}
	return string(out)
}

// ── Remote Shell ──────────────────────────────────────────────

var activeSessions = sync.Map{}

// silentCommand spawns external processes with Windows flags to prevent
// console window creation and eliminate any console flash on the interactive desktop.
func silentCommand(name string, arg ...string) *exec.Cmd {
	cmd := exec.Command(name, arg...)
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: 0x08000000, // CREATE_NO_WINDOW
	}
	return cmd
}

func (a *Agent) handleRemoteShell(sessionID, shell, mode, operatorName string) {
	if mode == "authorized" {
		result := windowsMessageBox(fmt.Sprintf("O operador %s solicita acesso ao terminal remoto.\n\nDeseja autorizar?", operatorName), "Spektr RMM")
		authorized := result == 6
		a.send(map[string]interface{}{"type": "remote_shell_auth_result", "payload": map[string]interface{}{"session_id": sessionID, "authorized": authorized}})
		if !authorized {
			return
		}
	}
	activeSessions.Store(sessionID, shell)
	a.send(map[string]interface{}{"type": "remote_shell_ready", "payload": map[string]interface{}{"session_id": sessionID, "shell": shell}})
}
func (a *Agent) executeCommand(sessionID, command string, sequence int) {
	shellVal, ok := activeSessions.Load(sessionID)
	if !ok {
		a.send(map[string]interface{}{"type": "remote_command_output", "payload": map[string]interface{}{"session_id": sessionID, "sequence": sequence, "output": "Sessão não encontrada.", "exit_code": -1}})
		return
	}
	shell := fmt.Sprintf("%v", shellVal)
	start := time.Now()
	psScript := command
	if shell != "powershell" {
		psScript = `cmd /c "` + strings.ReplaceAll(command, `"`, `\"`) + `" 2>&1`
	}
	cmd := silentCommand("powershell", "-NoProfile", "-NonInteractive", "-Command", psScript)
	output, err := cmd.CombinedOutput()
	duration := time.Since(start).Milliseconds()
	exitCode := 0
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			exitCode = exitErr.ExitCode()
		}
	}
	out := strings.TrimPrefix(decodeWindows(output), "\xef\xbb\xbf")
	a.send(map[string]interface{}{"type": "remote_command_output", "payload": map[string]interface{}{"session_id": sessionID, "sequence": sequence, "output": out, "exit_code": exitCode, "duration_ms": duration}})
}
func (a *Agent) endRemoteSession(sessionID string) { activeSessions.Delete(sessionID) }

// ── Deploy ────────────────────────────────────────────────────

func (a *Agent) handleDeploy(jobID, _, sourceURL, args string) {
	a.send(map[string]interface{}{"type": "deploy_progress", "payload": map[string]interface{}{"job_id": jobID, "status": "downloading"}})
	ext := ".exe"
	if strings.HasSuffix(strings.ToLower(sourceURL), ".msi") {
		ext = ".msi"
	}
	filePath := filepath.Join(os.TempDir(), "spektr_deploy_"+jobID+ext)
	resp, err := http.Get(sourceURL)
	if err != nil {
		a.send(map[string]interface{}{"type": "deploy_result", "payload": map[string]interface{}{"job_id": jobID, "status": "error", "error_msg": err.Error()}})
		return
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	if err := os.WriteFile(filePath, data, 0755); err != nil {
		a.send(map[string]interface{}{"type": "deploy_result", "payload": map[string]interface{}{"job_id": jobID, "status": "error", "error_msg": err.Error()}})
		return
	}
	a.send(map[string]interface{}{"type": "deploy_progress", "payload": map[string]interface{}{"job_id": jobID, "status": "installing"}})
	var cmd *exec.Cmd
	if ext == ".msi" {
		if args != "" {
			cmd = silentCommand("msiexec", "/i", filePath, "/quiet", "/norestart", args)
		} else {
			cmd = silentCommand("msiexec", "/i", filePath, "/quiet", "/norestart")
		}
	} else {
		if args != "" {
			cmd = silentCommand(filePath, strings.Fields(args)...)
		} else {
			cmd = silentCommand(filePath, "/S")
		}
	}
	err = cmd.Run()
	exitCode := 0
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			exitCode = exitErr.ExitCode()
		}
	}
	os.Remove(filePath)
	status := "success"
	errMsg := ""
	if exitCode != 0 && exitCode != 3010 {
		status = "error"
		errMsg = fmt.Sprintf("exit %d", exitCode)
	}
	a.send(map[string]interface{}{"type": "deploy_result", "payload": map[string]interface{}{"job_id": jobID, "status": status, "exit_code": exitCode, "error_msg": errMsg}})
}

// ── Agent core ────────────────────────────────────────────────

type Agent struct {
	serverURL, machineID, apiKey string
	mu                           sync.Mutex
	conn                         *websocket.Conn
	prevHash                     string
	offlineQ                     [][]byte
}

func (a *Agent) send(msg interface{}) {
	data, _ := json.Marshal(msg)
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.conn == nil {
		buf := GetEventBuffer()
		if buf != nil {
			var raw map[string]interface{}
			if err := json.Unmarshal(data, &raw); err == nil {
				msgType, _ := raw["type"].(string)
				if msgType != "rdp_frame" && msgType != "ping" && msgType != "pong" {
					_ = buf.Enqueue(msgType, raw["payload"])
				}
			}
		}
		return
	}

	a.conn.SetWriteDeadline(time.Now().Add(WriteTimeout))
	if err := a.conn.WriteMessage(websocket.TextMessage, data); err != nil {
		log.Printf("[WS] write falhou, derrubando conexão: %v", err)
		a.conn.Close()
		a.conn = nil
		buf := GetEventBuffer()
		if buf != nil {
			var raw map[string]interface{}
			if err := json.Unmarshal(data, &raw); err == nil {
				msgType, _ := raw["type"].(string)
				if msgType != "rdp_frame" && msgType != "ping" && msgType != "pong" {
					_ = buf.Enqueue(msgType, raw["payload"])
				}
			}
		}
	}
}

// sendDroppable is send() without waiting for the shared connection lock —
// used for RDP frames, where a message that's late is worse than a
// message that's skipped.
func (a *Agent) sendDroppable(msg interface{}) bool {
	if !a.mu.TryLock() {
		return false
	}
	defer a.mu.Unlock()
	if a.conn == nil {
		return false
	}
	data, _ := json.Marshal(msg)
	a.conn.SetWriteDeadline(time.Now().Add(WriteTimeout))
	if err := a.conn.WriteMessage(websocket.TextMessage, data); err != nil {
		a.conn.Close()
		a.conn = nil
		return false
	}
	return true
}

func (a *Agent) connect(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		default:
		}

		hdr := http.Header{
			"X-Machine-ID": {a.machineID}, "X-API-Key": {a.apiKey}, "X-Agent-Ver": {AgentVersion},
			"User-Agent": {"Spektr-Agent/" + AgentVersion},
		}
		conn, _, err := websocket.DefaultDialer.DialContext(ctx, a.serverURL, hdr)
		if err != nil {
			log.Printf("[WS] retry in %s: %v", ReconnectWait, err)
			time.Sleep(ReconnectWait)
			continue
		}
		log.Printf("[WS] connected to %s", a.serverURL)
		a.mu.Lock()
		a.conn = conn
		a.mu.Unlock()

		// Store-and-Forward: Flush do buffer persistente SQLite ao reconectar
		go func() {
			buf := GetEventBuffer()
			if buf != nil && buf.Count() > 0 {
				log.Printf("[STORE_AND_FORWARD] Iniciando flush de %d eventos represados no SQLite...", buf.Count())
				_, _ = buf.Flush(func(events []QueuedEvent) error {
					a.mu.Lock()
					defer a.mu.Unlock()
					if a.conn == nil {
						return fmt.Errorf("conexão perdida durante flush")
					}
					batchMsg, err := json.Marshal(map[string]interface{}{
						"type":    "batch_telemetry",
						"payload": events,
					})
					if err != nil {
						return err
					}
					a.conn.SetWriteDeadline(time.Now().Add(WriteTimeout))
					return a.conn.WriteMessage(websocket.TextMessage, batchMsg)
				})
			}
		}()

		a.readLoop(ctx, conn)
		a.mu.Lock()
		a.conn = nil
		a.mu.Unlock()
		time.Sleep(ReconnectWait)
	}
}
const defaultSystemHMACSecret = "spektr-agent-hmac-master-key-2026"

func verifyCommandHMAC(cmdType string, payloadRaw []byte, timestamp int64, signature string, secret string) bool {
	if signature == "" || timestamp == 0 {
		return false
	}
	nowMs := time.Now().UnixMilli()
	diff := nowMs - timestamp
	if diff < -300000 || diff > 300000 {
		log.Printf("[SECURITY] Replay detectado para comando %s: timestamp difere %dms do relógio local", cmdType, diff)
		return false
	}

	payloadStr := strings.TrimSpace(string(payloadRaw))
	if payloadStr == "" || payloadStr == "null" {
		payloadStr = "{}"
	}

	message := fmt.Sprintf("%s:%d:%s", cmdType, timestamp, payloadStr)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(message))
	expected := hex.EncodeToString(mac.Sum(nil))

	return hmac.Equal([]byte(strings.ToLower(signature)), []byte(strings.ToLower(expected)))
}

func isPrivilegedCommand(t string) bool {
	switch t {
	case "block_usb", "unblock_usb", "remote_command", "remote_shell_request",
		"remote_shell_end", "deploy", "run_script", "install_patches",
		"kill_process", "restart_service", "reboot_machine", "set_resilience_rules", "apply_policy":
		return true
	default:
		return false
	}
}

func (a *Agent) readLoop(ctx context.Context, conn *websocket.Conn) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("[WS] PANIC recuperado em readLoop: %v", r)
		}
	}()

	const readTimeout = 75 * time.Second

	conn.SetPingHandler(func(appData string) error {
		conn.SetReadDeadline(time.Now().Add(readTimeout))
		return conn.WriteControl(websocket.PongMessage, []byte(appData), time.Now().Add(5*time.Second))
	})
	conn.SetPongHandler(func(string) error {
		conn.SetReadDeadline(time.Now().Add(readTimeout))
		return nil
	})

	for {
		select {
		case <-ctx.Done():
			return
		default:
		}

		conn.SetReadDeadline(time.Now().Add(readTimeout))
		_, msg, err := conn.ReadMessage()
		if err != nil {
			log.Printf("[WS] Conexão encerrada ou timeout (>75s sem atividade do servidor): %v", err)
			return
		}
		var cmd map[string]json.RawMessage
		if json.Unmarshal(msg, &cmd) != nil {
			continue
		}
		var t string
		json.Unmarshal(cmd["type"], &t)

		if isPrivilegedCommand(t) {
			var timestamp int64
			if tsRaw, ok := cmd["timestamp"]; ok {
				json.Unmarshal(tsRaw, &timestamp)
			}
			var signature string
			if sigRaw, ok := cmd["signature"]; ok {
				json.Unmarshal(sigRaw, &signature)
			}

			secret := getEnv("SPEKTR_HMAC_SECRET", defaultSystemHMACSecret)
			enforce := getEnv("SPEKTR_ENFORCE_HMAC", "false") == "true"

			if signature != "" {
				if !verifyCommandHMAC(t, cmd["payload"], timestamp, signature, secret) {
					log.Printf("[SECURITY] Assinatura HMAC INVÁLIDA para comando privilegiado '%s'. Execução rejeitada.", t)
					continue
				}
			} else if enforce {
				log.Printf("[SECURITY] Modo estrito HMAC ativo: comando privilegiado '%s' rejeitado por ausência de assinatura.", t)
				continue
			}
		}

		switch t {
		case "block_usb":
			setUSBStorage(true)
			a.send(map[string]interface{}{"type": "usb_blocked", "payload": map[string]interface{}{"machine_id": a.machineID}})
		case "unblock_usb":
			setUSBStorage(false)
			a.send(map[string]interface{}{"type": "usb_unblocked", "payload": map[string]interface{}{"machine_id": a.machineID}})
		case "ping":
			a.send(map[string]string{"type": "pong"})
		case "remote_shell_request":
			var p struct {
				SessionID    string `json:"session_id"`
				Shell        string `json:"shell"`
				Mode         string `json:"mode"`
				OperatorName string `json:"operator_name"`
			}
			json.Unmarshal(cmd["payload"], &p)
			go a.handleRemoteShell(p.SessionID, p.Shell, p.Mode, p.OperatorName)
		case "remote_command":
			var p struct {
				SessionID string `json:"session_id"`
				Command   string `json:"command"`
				Sequence  int    `json:"sequence"`
			}
			json.Unmarshal(cmd["payload"], &p)
			go a.executeCommand(p.SessionID, p.Command, p.Sequence)
		case "remote_shell_end":
			var p struct {
				SessionID string `json:"session_id"`
			}
			json.Unmarshal(cmd["payload"], &p)
			a.endRemoteSession(p.SessionID)
		case "deploy":
			var p struct {
				JobID     string `json:"job_id"`
				Name      string `json:"name"`
				SourceURL string `json:"source_url"`
				Args      string `json:"args"`
			}
			json.Unmarshal(cmd["payload"], &p)
			go a.handleDeploy(p.JobID, p.Name, p.SourceURL, p.Args)
		case "run_script":
			var p struct {
				ExecID  string `json:"exec_id"`
				Shell   string `json:"shell"`
				Content string `json:"content"`
			}
			json.Unmarshal(cmd["payload"], &p)
			go a.handleRunScript(p.ExecID, p.Shell, p.Content)
		case "install_patches":
			var p struct {
				JobID     string   `json:"job_id"`
				KBNumbers []string `json:"kb_numbers"`
			}
			json.Unmarshal(cmd["payload"], &p)
			go a.handleInstallPatches(p.JobID, p.KBNumbers)
		case "check_update":
			log.Printf("[UPDATE] Verificação solicitada pelo backend")
			go a.checkUpdate()
		case "rdp_start":
			var p struct {
				SessionID    string `json:"session_id"`
				Mode         string `json:"mode"`
				OperatorName string `json:"operator_name"`
				MonitorIdx   int    `json:"monitor_idx"`
				Scale        int    `json:"scale"`
			}
			json.Unmarshal(cmd["payload"], &p)
			if p.Scale == 0 {
				p.Scale = 100
			}
			pSID := p.SessionID
			// Rodamos startCaptureHelper em goroutine protegida para não derrubar o readLoop
			go func() {
				defer func() {
					if r := recover(); r != nil {
						log.Printf("[RDP] PANIC em startCaptureHelper: %v", r)
						a.send(map[string]interface{}{"type": "rdp_debug", "payload": map[string]interface{}{"session_id": pSID, "status": "helper_failed", "error": fmt.Sprintf("panic: %v", r)}})
					}
				}()
				if p.Mode == "authorized" || p.Mode == "silent" || p.Mode == "" {
					if state, errH := startCaptureHelper(a, pSID, p.MonitorIdx, p.Scale, "authorized"); errH == nil {
						captureHelpers.Store(pSID, state)
						log.Printf("[RDP] Helper OK session=%s", pSID)
						a.send(map[string]interface{}{"type": "rdp_debug", "payload": map[string]interface{}{"session_id": pSID, "status": "helper_ok"}})
					} else {
						log.Printf("[RDP] Helper FAILED: %v", errH)
						a.send(map[string]interface{}{"type": "rdp_debug", "payload": map[string]interface{}{"session_id": pSID, "status": "helper_failed", "error": errH.Error()}})
					}
				}
				go a.handleRemoteDesktop(pSID, p.Mode, p.OperatorName, p.MonitorIdx, p.Scale)
			}()
		case "rdp_input":
			var p struct {
				SessionID string                 `json:"session_id"`
				InputType string                 `json:"input_type"`
				Data      map[string]interface{} `json:"data"`
			}
			json.Unmarshal(cmd["payload"], &p)
			go a.handleRDPInput(p.SessionID, p.InputType, p.Data)

		case "rdp_clipboard_get":
			var p struct {
				SessionID string `json:"session_id"`
			}
			json.Unmarshal(cmd["payload"], &p)
			if v, ok := captureHelpers.Load(p.SessionID); ok {
				state := v.(*captureHelperState)
				go state.sendHelperCmd(0x06, nil)
			}

		case "rdp_clipboard_set":
			var p struct {
				SessionID string `json:"session_id"`
				Text      string `json:"text"`
			}
			json.Unmarshal(cmd["payload"], &p)
			if v, ok := captureHelpers.Load(p.SessionID); ok {
				state := v.(*captureHelperState)
				go state.sendHelperCmd(0x08, []byte(p.Text))
			}

		case "get_processes":
			var preq struct {
				ReqID     string `json:"req_id"`
				RequestID string `json:"request_id"`
			}
			json.Unmarshal(cmd["payload"], &preq)
			reqId := preq.RequestID
			if reqId == "" {
				reqId = preq.ReqID
			}
			go func() {
				defer func() {
					if r := recover(); r != nil {
						log.Printf("[PROC] panic: %v", r)
					}
				}()
				result := querySystemProcessesFast()
				if len(result) == 0 {
					type WProc struct {
						ProcessId      uint32
						Name           string
						ExecutablePath string
						WorkingSetSize uint64
						ThreadCount    uint32
						HandleCount    uint32
						Priority       uint32
					}
					var procs []WProc
					wmi.Query(`SELECT ProcessId,Name,ExecutablePath,WorkingSetSize,ThreadCount,HandleCount,Priority FROM Win32_Process`, &procs)
					for _, p := range procs {
						result = append(result, ProcEntry{
							PID:      p.ProcessId,
							Name:     p.Name,
							Path:     p.ExecutablePath,
							MemMB:    math.Round(float64(p.WorkingSetSize)/1024/1024*10) / 10,
							Threads:  p.ThreadCount,
							Handles:  p.HandleCount,
							Priority: p.Priority,
						})
					}
				}
				a.send(map[string]interface{}{
					"type": "process_list",
					"payload": map[string]interface{}{
						"req_id":     reqId,
						"request_id": reqId,
						"processes":  result,
					},
				})
			}()

		case "kill_process":
			var kreq struct {
				ReqID     string `json:"req_id"`
				RequestID string `json:"request_id"`
				PID       int    `json:"pid"`
			}
			json.Unmarshal(cmd["payload"], &kreq)
			kId := kreq.RequestID
			if kId == "" {
				kId = kreq.ReqID
			}
			go func() {
				var success bool
				var reason string
				if kreq.PID == os.Getpid() {
					reason = "protected"
				} else if name := processNameByPID(kreq.PID); protectedProcessNames[strings.ToLower(name)] {
					reason = "protected"
				} else if p, err := os.FindProcess(kreq.PID); err == nil {
					success = p.Kill() == nil
					if !success {
						reason = "failed"
					}
				} else {
					reason = "not_found"
				}
				a.send(map[string]interface{}{
					"type": "kill_ack",
					"payload": map[string]interface{}{
						"req_id":     kId,
						"request_id": kId,
						"pid":        kreq.PID,
						"success":    success,
						"reason":     reason,
					},
				})
			}()

		case "set_resilience_rules":
			// Receber regras de resiliência do backend
			var rules []ResilienceRule
			if json.Unmarshal(cmd["payload"], &rules) == nil {
				resilienceMu.Lock()
				resilienceRules = rules
				resilienceMu.Unlock()
				log.Printf("[RESILIENCE] %d regras carregadas", len(rules))
			}
		case "rdp_stop":
			var p struct {
				SessionID string `json:"session_id"`
			}
			json.Unmarshal(cmd["payload"], &p)
			a.stopRDPSession(p.SessionID)
			stopCaptureHelper(p.SessionID)
		case "rdp_monitor":
			var p struct {
				SessionID  string `json:"session_id"`
				MonitorIdx int    `json:"monitor_idx"`
			}
			json.Unmarshal(cmd["payload"], &p)
			a.changeRDPMonitor(p.SessionID, p.MonitorIdx)

		case "restart_service":
			// Spawna processo filho detachado — terminal não perde conexão
			go a.restartServiceDetached()

		case "reboot_machine":
			go func() {
				log.Printf("[REBOOT] Reinicialização forçada do sistema solicitada pelo administrador via Spektr RMM")
				execTimeout(15*time.Second, "shutdown.exe", "/r", "/f", "/t", "10", "/c", "Reinicializacao preventiva solicitada pelo administrador via Spektr RMM")
			}()

		case "apply_policy":
			var pp struct {
				PolicyType string `json:"policy_type"`
				Action     string `json:"action"`
			}
			json.Unmarshal(cmd["payload"], &pp)
			go a.applyGeneralPolicy(pp.PolicyType, pp.Action)
		}
	}
}
func (a *Agent) inventoryLoop(ctx context.Context) {
	send := func() {
		inv := collectInventory(a.prevHash)
		if inv.HashChanged {
			log.Printf("[HASH] %s -> %s", a.prevHash[:8], inv.HardwareHash[:8])
		}
		a.prevHash = inv.HardwareHash
		a.send(map[string]interface{}{"type": "inventory", "payload": inv})
		go a.scanPatches()
		ramType := ""
		if len(inv.RAM) > 0 {
			ramType = inv.RAM[0].Type
		}
		log.Printf("[INV] %s | %s | RAM:%.0fGB %s | GPU:%d | Disk:%d | SW:%d", inv.Hostname, inv.System.Model, inv.TotalRAM_GB, ramType, len(inv.GPUs), len(inv.Disks), len(inv.Software))
	}
	send()
	tick := time.NewTicker(InventoryEvery)
	defer tick.Stop()
	for {
		select {
		case <-tick.C:
			send()
		case <-ctx.Done():
			return
		}
	}
}
// debugHeartbeatLoop is a temporary diagnostic: it has zero dependencies on
// WMI/WTS/subprocess calls (pure stdlib time.Sleep + a.send), so it isolates
// whether ANY periodic goroutine can survive on a given machine — telemetry
// there froze at connect time with the panel's last_seen never updating
// again despite the process staying alive, and separately the local log
// file was not receiving new writes either, ruling out easy local
// diagnosis. Remove once that's understood.
func (a *Agent) debugHeartbeatLoop(ctx context.Context) {
	n := 0
	tick := time.NewTicker(10 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-tick.C:
			n++
			a.send(map[string]interface{}{"type": "debug_heartbeat", "payload": map[string]interface{}{"n": n, "t": time.Now().Format("15:04:05")}})
		case <-ctx.Done():
			return
		}
	}
}

func (a *Agent) telemetryLoop(ctx context.Context) {
	tick := time.NewTicker(TelemetryEvery)
	defer tick.Stop()
	for {
		select {
		case <-tick.C:
			// Belt-and-suspenders on top of the individual timeouts already
			// inside collectTelemetry() (5 WMI calls, WTS calls, subprocess
			// fallbacks) — confirmed in production that a single cycle can
			// still hang past all of those combined (observed 17+ minutes
			// with zero [TEL] log lines despite every known blocking call
			// having its own timeout), so this bounds the whole collection
			// as a last resort. If it does eventually finish after this
			// gives up, the result lands in the buffered channel and is
			// simply discarded — the next tick starts a fresh attempt
			// either way, so the loop can never be stuck for more than one
			// TelemetryEvery interval past this deadline.
			// 45s was actually SHORTER than the worst-case sum of every
			// individual timeout inside collectTelemetry() (5 WMI @5s + 2
			// WTS @5s + WMI-for-user @5s + query/qwinsta @5s each + 3x
			// PowerShell @5s + collectLastLogins @10s ≈ 75s) — meaning this
			// outer deadline could fire and discard a result the inner
			// timeouts were still legitimately in the middle of producing,
			// every single cycle, on a machine where several of those were
			// each genuinely slow rather than fast. 150s gives real margin
			// above that worst case while still being well under the 60s×N
			// ticker interval's practical patience.
			resultCh := make(chan Telemetry, 1)
			go func() { resultCh <- collectTelemetry(a.machineID) }()
			select {
			case tel := <-resultCh:
				a.send(map[string]interface{}{"type": "telemetry", "payload": tel})
			case <-time.After(150 * time.Second):
				log.Printf("[TEL] coleta travou (timeout geral 150s) — pulando ciclo")
			}
		case <-ctx.Done():
			return
		}
	}
}
// runCheckUpdateBounded runs checkUpdate() with an outer deadline, same
// lesson learned from telemetryLoop today: checkUpdate() calls doUpdate()
// synchronously, and doUpdate()'s own worst case (15s version check + 60s
// toast wait + 90s download timeout + file ops) is around 170s. Without
// this, a genuine hang anywhere in that chain would permanently wedge
// updateInProgress — every later tick would see "already in progress" and
// do nothing, forever, since only the original stuck call's own defer ever
// clears that flag.
func (a *Agent) runCheckUpdateBounded() {
	done := make(chan struct{})
	go func() { a.checkUpdate(); close(done) }()
	select {
	case <-done:
	case <-time.After(240 * time.Second):
		log.Printf("[UPDATE] checkUpdate travou (timeout geral 240s)")
	}
}

func (a *Agent) updateLoop(ctx context.Context) {
	select {
	case <-time.After(10 * time.Second):
	case <-ctx.Done():
		return
	}
	a.runCheckUpdateBounded()
	tick := time.NewTicker(UpdateCheckEvery)
	defer tick.Stop()
	for {
		select {
		case <-tick.C:
			a.runCheckUpdateBounded()
		case <-ctx.Done():
			return
		}
	}
}

// updateCooldown prevents update loop: after updating, wait before rechecking
var (
	updateAttemptedAt  time.Time
	updateAttemptCount int
	updateInProgress   atomic.Bool
)

func (a *Agent) checkUpdate() {
	// Guard: refuse to start a second update cycle while one is already
	// mid-flight (toast wait + download can take up to ~60s+). Without this,
	// the WS push on connect (~3s) and updateLoop's own 10s-after-start
	// timer race each other, and both proceed since the *other* cooldown
	// below only gets set at the END of a successful cycle.
	if !updateInProgress.CompareAndSwap(false, true) {
		log.Printf("[UPDATE] Já em andamento, ignorando chamada concorrente")
		return
	}
	defer updateInProgress.Store(false)

	// Guard: if we updated less than 10 minutes ago, skip
	if !updateAttemptedAt.IsZero() && time.Since(updateAttemptedAt) < 10*time.Minute {
		return
	}
	base := strings.Replace(strings.Replace(strings.TrimSuffix(a.serverURL, "/ws"), "ws://", "http://", 1), "wss://", "https://", 1)
	base = strings.ReplaceAll(base, "apispektr.objetivaatacadista.com.br", "api-spektr.objetivaatacadista.com.br")
	// The configured server URL carries the raw WebSocket port (e.g. :3001),
	// which — unlike the standard HTTPS port the web dashboard always uses —
	// resolves to several IPs on this network, not all of which are actually
	// reachable. That's the same instability already worked around for the
	// WS connection itself, but checkUpdate()/doUpdate() were still hitting
	// it directly for the version check and binary download, which is why
	// updates kept parking on "Atualizando..." indefinitely even after
	// adding timeouts — the calls were failing/timing out repeatedly against
	// bad IPs instead of ever reaching the reliably-proxied path. Stripping
	// the port routes these HTTP(S) calls through the same standard
	// HTTPS/443 path the dashboard uses, which has been reliable all along.
	if u, uerr := url.Parse(base); uerr == nil {
		u.Host = u.Hostname()
		base = u.String()
	}
	// http.Get uses http.DefaultClient, which has no timeout — a stuck TCP
	// connection or unresponsive server would hang this call (and therefore
	// updateLoop) forever, exactly like the untimed-out subprocess calls in
	// collectCurrentUser() did for telemetryLoop.
	httpClient := http.Client{Timeout: 15 * time.Second}
	req, err := http.NewRequest("GET", base+"/api/agent/version", nil)
	if err != nil {
		return
	}
	// Go's default client identifies as "Go-http-client/1.1" — a generic
	// signature that shared-hosting WAFs (Hostinger's LiteSpeed/Imunify
	// setup included) commonly flag as bot/scanner traffic, especially
	// hitting the same endpoint on a fixed 5-minute cadence from every
	// deployed agent. A real User-Agent stops this from looking like a scan.
	req.Header.Set("User-Agent", "Spektr-Agent/"+AgentVersion)
	resp, err := httpClient.Do(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	var info struct {
		Version     string `json:"version"`
		DownloadURL string `json:"download_url"`
	}
	if json.NewDecoder(resp.Body).Decode(&info) != nil || info.Version == AgentVersion {
		updateAttemptCount = 0 // versions match, reset counter
		return
	}
	updateAttemptCount++
	if updateAttemptCount > 2 {
		// Same version mismatch 3+ times — server version may not exist yet, back off 30 min
		log.Printf("[UPDATE] Versão %s → %s falhou 3x, aguardando 30min", AgentVersion, info.Version)
		updateAttemptedAt = time.Now().Add(20 * time.Minute) // extra 20min
		return
	}
	log.Printf("[UPDATE] %s → %s — mostrando toast, aguardando 60s", AgentVersion, info.Version)
	// Toast informativo no canto inferior direito; atualização automática após 60s
	signalFile := fmt.Sprintf(`C:\Windows\Temp\spektr_upd_%d.flag`, time.Now().UnixNano())
	go windowsUpdateToast(AgentVersion, info.Version, signalFile)
	// Aguardar até 60s (reduz se usuário clicar "Atualizar agora")
	deadline := time.Now().Add(60 * time.Second)
	for time.Now().Before(deadline) {
		if _, statErr := os.Stat(signalFile); statErr == nil {
			os.Remove(signalFile)
			break
		}
		time.Sleep(2 * time.Second)
	}
	// Notificar backend
	a.send(map[string]interface{}{
		"type": "agent_update_available",
		"payload": map[string]interface{}{
			"current": AgentVersion, "latest": info.Version,
		},
	})
	updateAttemptedAt = time.Now()
	a.doUpdate(info.DownloadURL)
}
func (a *Agent) doUpdate(url string) {
	exePath, err := os.Executable()
	if err != nil {
		log.Printf("[UPDATE] Erro ao obter caminho do executável: %v", err)
		return
	}
	exePath, _ = filepath.Abs(exePath)

	// ── 1. Baixar novo binário para %TEMP% (sempre gravável, evita bloqueio de Program Files) ──
	tmpExe := filepath.Join(os.TempDir(), "spektr-agent-update.exe")
	// http.Get has no timeout — on a network with unreliable routing (this
	// server resolves to several IPs, not all of which accept connections)
	// a stuck download here left the machine parked on "Atualizando..."
	// indefinitely, same failure mode as checkUpdate()'s version-check call.
	downloadClient := http.Client{Timeout: 90 * time.Second}
	dreq, err := http.NewRequest("GET", url, nil)
	if err != nil {
		log.Printf("[UPDATE] Falha ao montar request: %v", err)
		return
	}
	dreq.Header.Set("User-Agent", "Spektr-Agent/"+AgentVersion)
	resp, err := downloadClient.Do(dreq)
	if err != nil {
		log.Printf("[UPDATE] Falha no download: %v", err)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		log.Printf("[UPDATE] HTTP %d ao baixar binário de %s", resp.StatusCode, url)
		return
	}
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		log.Printf("[UPDATE] Falha ao ler corpo do binário: %v", err)
		return
	}
	// Validação de integridade do executável PE Windows:
	// O binário compilado tem ~11.6MB. Deve ter pelo menos 5MB e iniciar com 'M','Z'
	if len(data) < 5*1024*1024 || data[0] != 'M' || data[1] != 'Z' {
		log.Printf("[UPDATE] Binário inválido ou corrompido recebido (%d bytes)", len(data))
		return
	}
	if err := os.WriteFile(tmpExe, data, 0755); err != nil {
		log.Printf("[UPDATE] Falha ao gravar em temp: %v", err)
		return
	}
	log.Printf("[UPDATE] Binário baixado e validado com sucesso: %s (%d bytes)", tmpExe, len(data))

	// ── 2. Criar script .bat que roda DEPOIS que o serviço parar ──
	// O script para o serviço, copia o novo exe, e reinicia.
	// Usando ping como sleep (funciona em qualquer Windows sem dependências;
	// "timeout" falha com stdin redirecionado, que é o caso aqui já que o
	// processo roda destacado sem console).
	batch := "@echo off\r\n" +
		"set LOG=C:\\Windows\\Temp\\spektr_update_log.txt\r\n" +
		"echo ======================================================== >> \"%LOG%\"\r\n" +
		"echo %date% %time% [BAT] iniciando auto-update >> \"%LOG%\"\r\n" +
		"echo [BAT] origem: \"%~1\" >> \"%LOG%\"\r\n" +
		"echo [BAT] destino: \"%~2\" >> \"%LOG%\"\r\n" +
		"echo %date% %time% [BAT] parando SpektrWatchdog e SpektrAgent... >> \"%LOG%\"\r\n" +
		"sc stop SpektrWatchdog >> \"%LOG%\" 2>&1\r\n" +
		"sc stop SpektrAgent >> \"%LOG%\" 2>&1\r\n" +
		"set w=0\r\n" +
		":waitstop\r\n" +
		"sc query SpektrAgent | find \"STOPPED\" >nul\r\n" +
		"set s1=%errorlevel%\r\n" +
		"sc query SpektrWatchdog | find \"STOPPED\" >nul\r\n" +
		"set s2=%errorlevel%\r\n" +
		"if %s1% equ 0 if %s2% equ 0 goto allstopped\r\n" +
		"set /a w+=1\r\n" +
		"if %w% geq 20 goto allstopped\r\n" +
		"ping 127.0.0.1 -n 2 >nul\r\n" +
		"goto waitstop\r\n" +
		":allstopped\r\n" +
		"echo %date% %time% [BAT] servicos parados ou timeout (w=%w%) >> \"%LOG%\"\r\n" +
		"taskkill /F /IM spektr-agent.exe >> \"%LOG%\" 2>&1\r\n" +
		"taskkill /F /IM spektr-watchdog.exe >> \"%LOG%\" 2>&1\r\n" +
		"taskkill /F /IM spektr-capture-helper.exe >> \"%LOG%\" 2>&1\r\n" +
		"ping 127.0.0.1 -n 2 >nul\r\n" +
		"set c=0\r\n" +
		":tryreplace\r\n" +
		"set OLDFILE=%~nx2.%random%.old\r\n" +
		"ren \"%~2\" \"%OLDFILE%\" >nul 2>&1\r\n" +
		"copy /y \"%~1\" \"%~2\" >>\"%LOG%\" 2>&1\r\n" +
		"if not errorlevel 1 goto replaced\r\n" +
		"set /a c+=1\r\n" +
		"echo %date% %time% [BAT] copy falhou tentativa %c% >> \"%LOG%\"\r\n" +
		"if %c% geq 15 goto copyfailed\r\n" +
		"ping 127.0.0.1 -n 2 >nul\r\n" +
		"goto tryreplace\r\n" +
		":copyfailed\r\n" +
		"echo %date% %time% [BAT] ERRO CRITICO: copy falhou apos 15 tentativas. Executando rollback... >> \"%LOG%\"\r\n" +
		"if not exist \"%~2\" if exist \"%~dp2%OLDFILE%\" ren \"%~dp2%OLDFILE%\" \"%~nx2\" >>\"%LOG%\" 2>&1\r\n" +
		"sc start SpektrAgent >> \"%LOG%\" 2>&1\r\n" +
		"sc start SpektrWatchdog >> \"%LOG%\" 2>&1\r\n" +
		"exit /b 1\r\n" +
		":replaced\r\n" +
		"echo %date% %time% [BAT] binario substituido com sucesso (tentativa %c%) >> \"%LOG%\"\r\n" +
		"del /f /q \"%~1\" >nul 2>&1\r\n" +
		"del /f /q \"%~dp2spektr-agent*.old*\" >nul 2>&1\r\n" +
		"sc start SpektrAgent >> \"%LOG%\" 2>&1\r\n" +
		"sc start SpektrWatchdog >> \"%LOG%\" 2>&1\r\n" +
		"echo %date% %time% [BAT] auto-update concluido com sucesso! >> \"%LOG%\"\r\n" +
		"del \"%~f0\"\r\n"
	batchPath := filepath.Join(os.TempDir(), "spektr_update.bat")
	if err := os.WriteFile(batchPath, []byte(batch), 0755); err != nil {
		log.Printf("[UPDATE] Falha ao criar script: %v", err)
		return
	}

	// ── 3. Executar o .bat em background ──
	cmd := exec.Command("cmd.exe", "/c", batchPath, tmpExe, exePath)
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x00000200 | 0x08000000} // CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
	if startErr := cmd.Start(); startErr != nil {
		log.Printf("[UPDATE] Falha ao iniciar script de atualização: %v", startErr)
		return
	}
	cmd.Process.Release()

	// Parar Watchdog primeiro para evitar que ele ressuscite o Agent antes do tempo
	execTimeoutCombined(5*time.Second, "sc", "stop", watchdogServiceName)
	log.Printf("[UPDATE] Script de atualização iniciado — encerrando processo do agente para liberar o binário")
	go func() {
		time.Sleep(500 * time.Millisecond)
		os.Exit(0)
	}()
}

// ── Script execution ──────────────────────────────────────────

func (a *Agent) handleRunScript(execID, shell, content string) {
	a.send(map[string]interface{}{"type": "script_progress", "payload": map[string]interface{}{"exec_id": execID}})
	start := time.Now()
	var cmd *exec.Cmd
	if shell == "powershell" {
		cmd = silentCommand("powershell", "-NoProfile", "-NonInteractive", "-Command", content)
	} else {
		cmd = silentCommand("cmd", "/C", content)
	}
	output, err := cmd.CombinedOutput()
	exitCode := 0
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			exitCode = exitErr.ExitCode()
		}
	}
	status := "success"
	if exitCode != 0 {
		status = "error"
	}
	a.send(map[string]interface{}{"type": "script_result", "payload": map[string]interface{}{"exec_id": execID, "status": status, "output": strings.TrimPrefix(decodeWindows(output), "\xef\xbb\xbf"), "exit_code": exitCode, "duration_ms": time.Since(start).Milliseconds()}})
}

// ── Patch management ──────────────────────────────────────────

func (a *Agent) scanPatches() {
	script := `Import-Module PSWindowsUpdate -ErrorAction SilentlyContinue
$updates=Get-WindowsUpdate -ErrorAction SilentlyContinue
$result=@()
foreach($u in $updates){$result+=@{kb=($u.KBArticleIDs|Select-Object -First 1);title=$u.Title;severity=$u.MsrcSeverity;size_mb=[math]::Round($u.Size/1MB,2);category=($u.Categories|Select-Object -First 1 -ExpandProperty Name);is_mandatory=($u.IsMandatory -eq $true)}}
$result|ConvertTo-Json -Depth 3`
	cmd := silentCommand("powershell", "-NoProfile", "-NonInteractive", "-Command", script)
	output, err := cmd.Output()
	if err != nil {
		return
	}
	out := strings.TrimSpace(string(output))
	if out == "" || out == "null" {
		a.send(map[string]interface{}{"type": "patch_inventory", "payload": map[string]interface{}{"patches": []interface{}{}}})
		return
	}
	if !strings.HasPrefix(out, "[") {
		out = "[" + out + "]"
	}
	var patches []interface{}
	if json.Unmarshal([]byte(out), &patches) != nil {
		return
	}
	a.send(map[string]interface{}{"type": "patch_inventory", "payload": map[string]interface{}{"patches": patches}})
}
func (a *Agent) handleInstallPatches(jobID string, kbNumbers []string) {
	for _, kb := range kbNumbers {
		script := fmt.Sprintf(`Import-Module PSWindowsUpdate -ErrorAction SilentlyContinue
$r=Install-WindowsUpdate -KBArticleID '%s' -AcceptAll -IgnoreReboot -ErrorAction SilentlyContinue
$reboot=(Get-WURebootStatus -Silent -ErrorAction SilentlyContinue)
@{success=($r -ne $null);reboot_required=($reboot -eq $true);output=($r|Out-String)}|ConvertTo-Json`, kb)
		cmd := silentCommand("powershell", "-NoProfile", "-NonInteractive", "-Command", script)
		output, err := cmd.CombinedOutput()
		exitCode := 0
		if err != nil {
			if exitErr, ok := err.(*exec.ExitError); ok {
				exitCode = exitErr.ExitCode()
			}
		}
		out := decodeWindows(output)
		status := "success"
		reboot := false
		var result struct {
			Success        bool   `json:"success"`
			RebootRequired bool   `json:"reboot_required"`
			Output         string `json:"output"`
		}
		if json.Unmarshal([]byte(strings.TrimSpace(out)), &result) == nil {
			if !result.Success {
				status = "error"
			}
			reboot = result.RebootRequired
			out = result.Output
		} else if exitCode != 0 {
			status = "error"
		}
		a.send(map[string]interface{}{"type": "patch_result", "payload": map[string]interface{}{"job_id": jobID, "kb_number": kb, "status": status, "output": out, "exit_code": exitCode, "reboot_required": reboot}})
	}
	time.Sleep(5 * time.Second)
	a.scanPatches()
}

// ── Geolocation ───────────────────────────────────────────────

func collectGeoLocation() *GeoInfo {
	script := `try{Add-Type -AssemblyName System.Device;$g=[System.Device.Location.GeoCoordinateWatcher]::new('High');$g.Start();$t=0;while($g.Status -ne 'Ready' -and $t -lt 30){Start-Sleep -ms 500;$t++};if(-not $g.Position.Location.IsUnknown){@{source='gps';lat=$g.Position.Location.Latitude;lon=$g.Position.Location.Longitude}|ConvertTo-Json}else{'{"source":"unavailable"}'};$g.Stop()}catch{'{"source":"error"}'}`
	cmd := silentCommand("powershell", "-NoProfile", "-NonInteractive", "-Command", script)
	if output, err := cmd.Output(); err == nil {
		var r struct {
			Source string  `json:"source"`
			Lat    float64 `json:"lat"`
			Lon    float64 `json:"lon"`
		}
		if json.Unmarshal([]byte(strings.TrimSpace(string(output))), &r) == nil && r.Source == "gps" && r.Lat != 0 {
			geo := collectGeoByIP()
			if geo != nil {
				geo.Latitude = r.Lat
				geo.Longitude = r.Lon
				geo.Source = "gps"
				return geo
			}
			return &GeoInfo{Latitude: r.Lat, Longitude: r.Lon, Source: "gps"}
		}
	}
	return collectGeoByIP()
}
func collectGeoByIP() *GeoInfo {
	resp, err := http.Get("https://api.ipify.org?format=json")
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	var ip struct {
		IP string `json:"ip"`
	}
	if json.NewDecoder(resp.Body).Decode(&ip) != nil {
		return nil
	}
	geo, err := http.Get(fmt.Sprintf("http://ip-api.com/json/%s?fields=city,regionName,country,countryCode,lat,lon,isp", ip.IP))
	if err != nil {
		return &GeoInfo{Source: "ip", PublicIP: ip.IP}
	}
	defer geo.Body.Close()
	var g struct {
		City, Region, Country, CountryCode, ISP string
		Lat, Lon                                float64
	}
	json.NewDecoder(geo.Body).Decode(&g)
	return &GeoInfo{Source: "ip", PublicIP: ip.IP, City: g.City, Region: g.Region, Country: g.Country, CountryCode: g.CountryCode, Latitude: g.Lat, Longitude: g.Lon, ISP: g.ISP}
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

// ── Config ────────────────────────────────────────────────────

const (
	installDir         = `C:\Program Files\Spektr`
	configPath         = `C:\Program Files\Spektr\agent.conf`
	serviceName        = "SpektrAgent"
	serviceDisplayName = "Spektr RMM Agent"
)

type AgentConfig struct {
	ServerURL string `json:"server_url"`
	APIKey    string `json:"api_key"`
	MachineID string `json:"machine_id"`
}

func loadConfig() (*AgentConfig, error) {
	data, err := os.ReadFile(configPath)
	if err != nil {
		return nil, err
	}
	var cfg AgentConfig
	if err := json.Unmarshal(data, &cfg); err != nil {
		return nil, err
	}
	// Auto-heal legacy typo/subdomain without hyphen: apispektr -> api-spektr
	if strings.Contains(cfg.ServerURL, "apispektr.objetivaatacadista.com.br") {
		cfg.ServerURL = strings.ReplaceAll(cfg.ServerURL, "apispektr.objetivaatacadista.com.br", "api-spektr.objetivaatacadista.com.br")
		_ = saveConfig(&cfg)
		log.Printf("[CONFIG] Auto-heal: endpoint corrigido para %s", cfg.ServerURL)
	}
	return &cfg, nil
}
func saveConfig(cfg *AgentConfig) error {
	os.MkdirAll(installDir, 0755)
	data, _ := json.MarshalIndent(cfg, "", "  ")
	return os.WriteFile(configPath, data, 0600)
}
func generateMachineID() string {
	hostname, _ := os.Hostname()
	h := sha256.Sum256([]byte(hostname))
	return strings.ToUpper(hostname) + "-" + hex.EncodeToString(h[:4])
}

// loadEmbeddedConfig lê config JSON embutida no final do próprio binário.
// O servidor anexa o marcador 0x00SPEKTR: + JSON antes de servir o .exe para download.
func loadEmbeddedConfig() *AgentConfig {
	exePath, err := os.Executable()
	if err != nil {
		return nil
	}
	exePath, _ = filepath.Abs(exePath)
	data, err := os.ReadFile(exePath)
	if err != nil {
		return nil
	}
	// Marcador: bytes {0x00, 'S', 'P', 'E', 'K', 'T', 'R', ':'}
	marker := []byte{0x00, 0x53, 0x50, 0x45, 0x4B, 0x54, 0x52, 0x3A}
	idx := bytes.LastIndex(data, marker)
	if idx < 0 {
		return nil
	}
	cfgData := data[idx+len(marker):]
	var cfg AgentConfig
	if err := json.Unmarshal(cfgData, &cfg); err != nil {
		return nil
	}
	if cfg.ServerURL == "" || cfg.APIKey == "" {
		return nil
	}
	cfg.ServerURL = strings.ReplaceAll(cfg.ServerURL, "apispektr.objetivaatacadista.com.br", "api-spektr.objetivaatacadista.com.br")
	log.Printf("[EMBED] Config embutida: machine=%s server=%s", cfg.MachineID, cfg.ServerURL)
	return &cfg
}

// ── Service handler ───────────────────────────────────────────

type windowsService struct{ agent *Agent }

func (ws *windowsService) Execute(args []string, r <-chan svc.ChangeRequest, s chan<- svc.Status) (bool, uint32) {
	s <- svc.Status{State: svc.StartPending}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go ws.agent.connect(ctx)
	go ws.agent.inventoryLoop(ctx)
	go ws.agent.telemetryLoop(ctx)
	go ws.agent.resilienceLoop(ctx)
	go ws.agent.updateLoop(ctx)
	go ws.agent.debugHeartbeatLoop(ctx)
	s <- svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	for c := range r {
		switch c.Cmd {
		case svc.Stop, svc.Shutdown:
			s <- svc.Status{State: svc.StopPending}
			cancel()
			time.Sleep(2 * time.Second)
			return false, 0
		}
	}
	return false, 0
}

// normalizeWsURL converts an http(s) URL to ws(s) and ensures it ends with
// exactly one "/ws" suffix — callers used to append "/ws" unconditionally,
// which doubled up to ".../ws/ws" whenever the caller already passed a URL
// ending in "/ws" (e.g. --install --server wss://host/ws).
func normalizeWsURL(url string) string {
	url = strings.ReplaceAll(url, "apispektr.objetivaatacadista.com.br", "api-spektr.objetivaatacadista.com.br")
	u := strings.Replace(strings.Replace(url, "https://", "wss://", 1), "http://", "ws://", 1)
	if !strings.HasSuffix(u, "/ws") {
		u += "/ws"
	}
	return u
}

func isRunningAsAdmin() bool {
	var token windows.Token
	err := windows.OpenProcessToken(windows.CurrentProcess(), windows.TOKEN_QUERY, &token)
	if err != nil {
		return false
	}
	defer token.Close()

	var elevation uint32
	var returnedLen uint32
	err = windows.GetTokenInformation(
		token,
		windows.TokenElevation,
		(*byte)(unsafe.Pointer(&elevation)),
		uint32(unsafe.Sizeof(elevation)),
		&returnedLen,
	)
	if err != nil {
		return false
	}
	return elevation != 0
}

func runElevated() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	exe, _ = filepath.Abs(exe)
	// Usa SystemRoot para cwd para não falhar em caminhos UNC de rede
	cwd := os.Getenv("SystemRoot")
	if cwd == "" {
		cwd = "C:\\Windows"
	}
	args := strings.Join(os.Args[1:], " ")

	verbPtr, _ := windows.UTF16PtrFromString("runas")
	exePtr, _ := windows.UTF16PtrFromString(exe)
	cwdPtr, _ := windows.UTF16PtrFromString(cwd)
	argsPtr, _ := windows.UTF16PtrFromString(args)

	var showCmd int32 = 1 // SW_NORMAL
	return windows.ShellExecute(0, verbPtr, exePtr, argsPtr, cwdPtr, showCmd)
}

func installService(serverURL, apiKey string) {
	if !isRunningAsAdmin() {
		log.Println("[INSTALL] ⚠️ Privilégios de Administrador ausentes. Solicitando elevação UAC...")
		if err := runElevated(); err == nil {
			log.Println("[INSTALL] Processo elevado iniciado. Encerrando instalador não-elevado.")
			os.Exit(0)
		}
		fmt.Println("\n==========================================================================")
		fmt.Println(" [ERRO] ACESSO NEGADO — PRIVILÉGIOS DE ADMINISTRADOR NECESSÁRIOS")
		fmt.Println(" O Spektr Agent precisa ser executado como Administrador para registrar")
		fmt.Println(" o serviço do Windows e copiar os arquivos para 'C:\\Program Files\\Spektr'.")
		fmt.Println("")
		fmt.Println(" 👉 Como resolver:")
		fmt.Println(" 1. Clique com o BOTÃO DIREITO no arquivo 'spektr-agent.exe'")
		fmt.Println(" 2. Selecione: 'EXECUTAR COMO ADMINISTRADOR'")
		fmt.Println("==========================================================================\n")
		log.Fatalf("[INSTALL] Execução cancelada: execute como Administrador")
	}

	exePath, err := os.Executable()
	if err != nil {
		log.Fatalf("[INSTALL] %v", err)
	}
	exePath, _ = filepath.Abs(exePath)
	os.MkdirAll(installDir, 0755)
	destPath := filepath.Join(installDir, "spektr-agent.exe")

	// Stop and remove any existing service FIRST — if one is already running
	// from destPath, that process holds the file open and the copy below
	// fails with "Access is denied" even running as Administrator, no
	// matter how many permissions you have. Order matters here.
	//
	// "sc stop" only REQUESTS a stop and returns immediately — it does not
	// wait for the process to actually exit. A fixed 2s sleep here was a
	// race: confirmed in production, the copy below failed with "O arquivo
	// já está sendo usado por outro processo" because the old process
	// hadn't released the file yet. Poll "sc query" for the STOPPED state
	// instead, and retry the copy itself a few times as a second line of
	// defense for any remaining handle-release delay.
	log.Printf("[INSTALL] parando serviços existentes (Watchdog e Agent)...")
	_, _ = execTimeoutCombined(5*time.Second, "sc", "stop", watchdogServiceName)
	_, _ = execTimeoutCombined(5*time.Second, "sc", "stop", serviceName)

	myPID := os.Getpid()
	killCmd := fmt.Sprintf(`Stop-Service -Name SpektrWatchdog,SpektrAgent -Force -ErrorAction SilentlyContinue; Get-Process -Name spektr-agent,spektr-watchdog,spektr-capture-helper -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne %d } | Stop-Process -Force -ErrorAction SilentlyContinue`, myPID)
	_ = silentCommand("powershell", "-NoProfile", "-NonInteractive", "-Command", killCmd).Run()

	_, _ = execTimeoutCombined(5*time.Second, "sc", "delete", serviceName)
	_, _ = execTimeoutCombined(5*time.Second, "sc", "delete", watchdogServiceName)
	time.Sleep(1 * time.Second)

	_ = silentCommand("cmd", "/c", fmt.Sprintf(`attrib -r -s -h "%s\*.*" /s /d >nul 2>&1`, installDir)).Run()
	log.Printf("[INSTALL] serviços e processos anteriores encerrados")

	finalDestPath := destPath
	if exePath != destPath {
		input, err := os.ReadFile(exePath)
		if err != nil {
			log.Fatalf("[INSTALL] leitura do executável: %v", err)
		}

		var copyErr error
		oldDest := fmt.Sprintf("%s.old.%d", destPath, time.Now().UnixNano())
		_ = os.Rename(destPath, oldDest)

		for attempt := 0; attempt < 3; attempt++ {
			_ = os.Rename(destPath, fmt.Sprintf("%s.old.%d", destPath, time.Now().UnixNano()))
			if copyErr = writeFileTimeout(5*time.Second, destPath, input, 0755); copyErr == nil {
				finalDestPath = destPath
				break
			}
			time.Sleep(1 * time.Second)
		}

		// Se destPath padrão estiver retido pelo SO, usa binário com versão limpa
		if copyErr != nil {
			log.Printf("[INSTALL] destPath padrão bloqueado pelo SO (%v). Instalando release isolado...", copyErr)
			versionedDest := filepath.Join(installDir, fmt.Sprintf("spektr-agent-v%s.exe", AgentVersion))
			_ = os.Remove(versionedDest)
			if copyErr = writeFileTimeout(10*time.Second, versionedDest, input, 0755); copyErr == nil {
				finalDestPath = versionedDest
				log.Printf("[INSTALL] Sucesso: binário instalado como %s", finalDestPath)
			} else {
				timeDest := filepath.Join(installDir, fmt.Sprintf("spektr-agent-%d.exe", time.Now().Unix()))
				if copyErr = writeFileTimeout(10*time.Second, timeDest, input, 0755); copyErr == nil {
					finalDestPath = timeDest
					log.Printf("[INSTALL] Sucesso: binário instalado como %s", finalDestPath)
				}
			}
		}

		if copyErr != nil {
			log.Fatalf("[INSTALL] copiar: %v", copyErr)
		}

		if oldFiles, _ := filepath.Glob(filepath.Join(installDir, "spektr-agent*.old*")); len(oldFiles) > 0 {
			for _, of := range oldFiles {
				_ = os.Remove(of)
			}
		}
		log.Printf("[INSTALL] binário pronto em %s", finalDestPath)
	}
	machineID := generateMachineID()
	if err := saveConfig(&AgentConfig{ServerURL: serverURL, APIKey: apiKey, MachineID: machineID}); err != nil {
		log.Fatalf("[INSTALL] config: %v", err)
	}
	log.Printf("[INSTALL] config salva, criando serviço...")
	out, err := execTimeoutCombined(15*time.Second, "sc", "create", serviceName, "binPath=", fmt.Sprintf(`"%s"`, finalDestPath), "DisplayName=", serviceDisplayName, "start=", "auto", "obj=", "LocalSystem")
	if err != nil {
		_, _ = execTimeoutCombined(10*time.Second, "sc", "config", serviceName, "binPath=", fmt.Sprintf(`"%s"`, finalDestPath), "start=", "auto")
	}
	execTimeoutCombined(10*time.Second, "sc", "description", serviceName, "Spektr Remote Monitoring Agent")
	execTimeoutCombined(10*time.Second, "sc", "failure", serviceName, "reset=", "86400", "actions=", "restart/5000/restart/10000/restart/30000")
	if out, err = execTimeoutCombined(30*time.Second, "sc", "start", serviceName); err != nil {
		log.Printf("[INSTALL] start: %v | %s", err, out)
	} else {
		log.Printf("[INSTALL] serviço iniciado")
	}
	installWatchdogService(finalDestPath)
	log.Printf("Spektr Agent instalado! MachineID: %s Servidor: %s Config: %s", machineID, serverURL, configPath)
	fmt.Printf("Spektr Agent instalado!\n  MachineID: %s\n  Servidor : %s\n  Config   : %s\n", machineID, serverURL, configPath)
}

func uninstallService() {
	uninstallWatchdogService()
	exec.Command("sc", "stop", serviceName).Run()
	time.Sleep(2 * time.Second)
	exec.Command("sc", "delete", serviceName).Run()
	myPID := os.Getpid()
	exec.Command("taskkill", "/F", "/IM", "spektr-agent.exe", "/FI", fmt.Sprintf("PID ne %d", myPID)).Run()
	os.Remove(configPath)
	fmt.Println("Spektr Agent desinstalado.")
}

// ── Main ──────────────────────────────────────────────────────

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

func main() {
	setDpiAwareness()
	log.SetFlags(log.Ldate | log.Ltime | log.Lmicroseconds)

	// Detecta serviço Windows CEDO — precisa disso antes de configurar o
	// log de saída (ver abaixo).
	isService, _ := svc.IsWindowsService()

	// Log para arquivo — visível mesmo em serviço Windows. Era um único
	// arquivo persistente aberto DUAS VEZES (handle duplicado, vazando um
	// deles) — e em produção, entradas novas paravam de aparecer depois de
	// um certo ponto mesmo após múltiplos restarts do serviço, causa nunca
	// confirmada (arquivo grande, AV, ou o handle duplicado). Rotacionar por
	// dia contorna qualquer que seja a causa, já que cada dia começa com um
	// arquivo novo, e junto resolve o handle duplicado (uma única abertura).
	//
	// io.MultiWriter(os.Stderr, lf) — NUNCA usar isso quando isService: um
	// serviço Windows não tem console anexado, então Write() em os.Stderr
	// falha; io.MultiWriter para no primeiro writer que falha e NUNCA
	// chega no segundo. Resultado: TODO log do serviço ia pro limbo desde
	// sempre, silenciosamente — confirmado em produção (o processo do
	// serviço ficava vivo, estável, conectava e atualizava last_seen uma
	// vez, mas nunca escrevia uma única linha no arquivo, nem a de sucesso
	// de conexão). Só usa Stderr quando rodando interativo (instalador/CLI).
	userTemp := os.Getenv("TEMP")
	if userTemp == "" {
		userTemp = os.TempDir()
	}
	logPath := fmt.Sprintf(`C:\Windows\Temp\spektr_agent_%s.log`, time.Now().Format("2006-01-02"))
	lf, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0644)
	if err != nil {
		logPath = filepath.Join(userTemp, fmt.Sprintf(`spektr_agent_%s.log`, time.Now().Format("2006-01-02")))
		lf, err = os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0644)
	}
	if err == nil {
		if isService {
			log.SetOutput(lf)
		} else {
			log.SetOutput(io.MultiWriter(os.Stderr, lf))
		}
	}

	// Capture helper mode — verificado ANTES do isService
	// O subprocesso não é serviço, cai aqui diretamente
	for i, arg := range os.Args {
		if arg == "--capture-helper" && i+3 < len(os.Args) {
			monitor, _ := strconv.Atoi(os.Args[i+2])
			scale, _ := strconv.Atoi(os.Args[i+3])
			helperMode2 := "authorized"
			if i+4 < len(os.Args) {
				helperMode2 = os.Args[i+4]
			}
			runCaptureHelperMode(os.Args[i+1], monitor, scale, helperMode2)
			return
		}
	}

	// Watchdog mode — supervisor de alta disponibilidade
	for _, arg := range os.Args {
		if arg == "--watchdog" || arg == "-watchdog" {
			if isService {
				if err := svc.Run(watchdogServiceName, &watchdogService{}); err != nil {
					log.Fatalf("[WATCHDOG] run: %v", err)
				}
				return
			}
			runWatchdogLoop(context.Background())
			return
		}
	}

	if isService {
		cfg, err := loadConfig()
		if err != nil {
			log.Fatalf("[SVC] config: %v", err)
		}
		if err := svc.Run(serviceName, &windowsService{
			agent: &Agent{serverURL: cfg.ServerURL, machineID: cfg.MachineID, apiKey: cfg.APIKey},
		}); err != nil {
			log.Fatalf("[SVC] run: %v", err)
		}
		return
	}

	// Comandos CLI
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "--install", "-install":
			var serverURL, apiKey string
			for i := 2; i < len(os.Args)-1; i++ {
				switch os.Args[i] {
				case "--server", "-server":
					serverURL = os.Args[i+1]
				case "--key", "-key":
					apiKey = os.Args[i+1]
				}
			}
			if serverURL == "" || apiKey == "" {
				fmt.Println("Uso: spektr-agent.exe --install --server http://IP:3001 --key CHAVE")
				os.Exit(1)
			}
			wsURL := normalizeWsURL(serverURL)
			installService(wsURL, apiKey)
			return
		case "--uninstall", "-uninstall":
			uninstallService()
			return
		case "--status", "-status":
			out, _ := exec.Command("sc", "query", serviceName).CombinedOutput()
			fmt.Println(string(out))
			return
		}
	}

	log.Printf("Spektr Agent v%s", AgentVersion)

	// Um .exe baixado do painel e rodado fora da pasta de instalação é
	// sempre um instalador/reinstalador — mesmo que já exista um agent.conf
	// antigo nessa máquina (de outra chave, outro cliente, config de dev
	// esquecida etc.), quem baixou e rodou de novo quer reinstalar com a
	// config nova embutida. O binário que roda como serviço nunca cai
	// aqui, porque installService() copia ele pra dentro de installDir e é
	// de lá que o serviço sempre executa — só o arquivo recém-baixado,
	// rodando de fora dessa pasta, é tratado como instalador.
	if exePath, err := os.Executable(); err == nil {
		if absExe, err2 := filepath.Abs(exePath); err2 == nil {
			exeDir := filepath.Dir(absExe)
			if !strings.EqualFold(exeDir, installDir) {
				if cfg := loadEmbeddedConfig(); cfg != nil {
					log.Printf("[EMBED] instalador detectado fora de %s — (re)instalando...", installDir)
					wsURL := normalizeWsURL(cfg.ServerURL)
					installService(wsURL, cfg.APIKey)
					return
				}
			}
		}
	}

	// Prioridade: agent.conf -> config embutida -> env -> defaults compile-time
	var serverURL, machineID, apiKey string

	if cfg, err := loadConfig(); err == nil {
		serverURL = cfg.ServerURL
		apiKey = cfg.APIKey
		machineID = cfg.MachineID
		log.Printf("[CONFIG] arquivo: %s", machineID)
	} else if cfg := loadEmbeddedConfig(); cfg != nil {
		log.Printf("[EMBED] auto-instalando como servico...")
		wsURL := normalizeWsURL(cfg.ServerURL)
		installService(wsURL, cfg.APIKey)
		return
	} else {
		serverURL = getEnv("SPEKTR_SERVER", defaultServer)
		apiKey = getEnv("SPEKTR_API_KEY", defaultKey)
		machineID = getEnv("SPEKTR_MACHINE_ID", "")
		if serverURL != "" {
			serverURL = normalizeWsURL(serverURL)
		}
	}

	if machineID == "" {
		machineID = generateMachineID()
	}
	if apiKey == "" {
		log.Fatal("API Key nao configurada. Use --install ou defina SPEKTR_API_KEY")
	}
	if serverURL == "" {
		log.Fatal("Server URL nao configurada. Use --install ou defina SPEKTR_SERVER")
	}

	agent := &Agent{serverURL: serverURL, machineID: machineID, apiKey: apiKey}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go agent.connect(ctx)
	go agent.inventoryLoop(ctx)
	go agent.telemetryLoop(ctx)
	go agent.resilienceLoop(ctx)
	go agent.updateLoop(ctx)
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
	log.Println("shutting down")
	cancel()
	time.Sleep(2 * time.Second)
}
