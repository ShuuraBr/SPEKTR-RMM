package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"github.com/gorilla/websocket"
	"github.com/yusufpapurcu/wmi"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
	"io"
	"log"
	"math"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

// Defaults opcionais embutidos via -ldflags
var defaultServer = ""
var defaultKey = ""

// Bump AgentVersion together with CODE_AGENT_VERSION in backend/src/index.ts.
// (Their divergence drove auto-update out of sync for 7 releases.)
const (
	AgentVersion     = "2.50.66"
	TelemetryEvery   = 60 * time.Second
	InventoryEvery   = 6 * time.Hour
	ReconnectWait    = 15 * time.Second
	WriteTimeout     = 10 * time.Second
	UpdateCheckEvery = 5 * time.Minute
)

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

// sendDroppableBinary envia um frame binário bruto (WebSocket BinaryMessage) sem JSON/Base64.
// Reduz banda em ~33% e elimina alocações de string no transporte de vídeo RDP.
func (a *Agent) sendDroppableBinary(data []byte) bool {
	if len(data) == 0 {
		return false
	}
	if !a.mu.TryLock() {
		return false
	}
	defer a.mu.Unlock()
	if a.conn == nil {
		return false
	}
	a.conn.SetWriteDeadline(time.Now().Add(WriteTimeout))
	if err := a.conn.WriteMessage(websocket.BinaryMessage, data); err != nil {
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
		tlsCfg, mtlsErr := loadAgentMtlsConfig("", "", "")
		if mtlsErr != nil {
			log.Printf("[MTLS] Falha ao carregar certificado cliente: %v", mtlsErr)
		}
		dialer := websocket.Dialer{
			HandshakeTimeout:  15 * time.Second,
			ReadBufferSize:    64 * 1024,
			WriteBufferSize:   128 * 1024, // 128 KB: frame RDP sai em 1 syscall em vez de 32 syscalls de 4 KB
			EnableCompression: false,      // Sem perMessageDeflate: zero CPU desperdiçada recomprimindo JPEG
			TLSClientConfig:   tlsCfg,
		}
		conn, _, err := dialer.DialContext(ctx, a.serverURL, hdr)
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
		"winget_upgrade", "scan_third_party_patches",
		"rdp_file_upload", "rdp_curtain",
		"kill_process", "restart_service", "reboot_machine", "shutdown_machine", "set_resilience_rules", "apply_policy":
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
		case "rdp_ack":
			var p struct {
				SessionID string `json:"session_id"`
			}
			if json.Unmarshal(cmd["payload"], &p) == nil && p.SessionID != "" {
				a.handleRDPAck(p.SessionID)
			}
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
				JobID      string `json:"job_id"`
				Name       string `json:"name"`
				SourceType string `json:"source_type"`
				SourceURL  string `json:"source_url"`
				PackageID  string `json:"package_id"`
				Args       string `json:"args"`
			}
			json.Unmarshal(cmd["payload"], &p)
			if p.SourceType == "winget" || p.PackageID != "" || strings.HasPrefix(p.SourceURL, "winget://") {
				pkgID := p.PackageID
				if pkgID == "" && strings.HasPrefix(p.SourceURL, "winget://") {
					pkgID = strings.TrimPrefix(p.SourceURL, "winget://")
				}
				go a.handleWingetDeploy(p.JobID, p.Name, pkgID, p.Args)
			} else {
				go a.handleDeploy(p.JobID, p.Name, p.SourceURL, p.Args)
			}
		case "winget_upgrade":
			var p struct {
				JobID      string   `json:"job_id"`
				PackageIDs []string `json:"package_ids"`
			}
			json.Unmarshal(cmd["payload"], &p)
			go a.handleWingetUpgrade(p.JobID, p.PackageIDs)
		case "scan_third_party_patches":
			go a.scanThirdPartyPatches()
		case "run_script":
			var p struct {
				ExecID      string `json:"exec_id"`
				Shell       string `json:"shell"`
				Content     string `json:"content"`
				ContentHash string `json:"content_hash"`
			}
			json.Unmarshal(cmd["payload"], &p)
			go a.handleRunScript(p.ExecID, p.Shell, p.Content, p.ContentHash)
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
					if state, errH := startCaptureHelper(a, pSID, p.MonitorIdx, p.Scale, "authorized", p.OperatorName); errH == nil {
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
			handleRDPCurtain(false)
			a.stopRDPSession(p.SessionID)
			stopCaptureHelper(p.SessionID)
		case "rdp_file_upload":
			var p struct {
				RequestID     string `json:"request_id"`
				ReqID         string `json:"req_id"`
				Filename      string `json:"filename"`
				ContentBase64 string `json:"content_base64"`
			}
			json.Unmarshal(cmd["payload"], &p)
			reqID := p.RequestID
			if reqID == "" {
				reqID = p.ReqID
			}
			go a.handleRDPFileUpload(reqID, p.Filename, p.ContentBase64)
		case "rdp_curtain":
			var p struct {
				Enabled bool `json:"enabled"`
			}
			json.Unmarshal(cmd["payload"], &p)
			handleRDPCurtain(p.Enabled)
		case "rdp_monitor":
			var p struct {
				SessionID  string `json:"session_id"`
				MonitorIdx int    `json:"monitor_idx"`
			}
			json.Unmarshal(cmd["payload"], &p)
			a.changeRDPMonitor(p.SessionID, p.MonitorIdx)
		case "rdp_quality":
			var p struct {
				SessionID string `json:"session_id"`
				Scale     int    `json:"scale"`
				Quality   int    `json:"quality"`
			}
			json.Unmarshal(cmd["payload"], &p)
			a.changeRDPQuality(p.SessionID, p.Scale, p.Quality)
		case "rdp_chat":
			var p struct {
				SessionID string `json:"session_id"`
				Sender    string `json:"sender"`
				Text      string `json:"text"`
			}
			json.Unmarshal(cmd["payload"], &p)
			go a.handleRDPChat(p.SessionID, p.Sender, p.Text)
		case "rdp_input_lock":
			var p struct {
				SessionID string `json:"session_id"`
				Locked    bool   `json:"locked"`
			}
			json.Unmarshal(cmd["payload"], &p)
			a.handleRDPInputLock(p.SessionID, p.Locked)
		case "backstage_op":
			var p map[string]interface{}
			if json.Unmarshal(cmd["payload"], &p) == nil {
				reqID, _ := p["request_id"].(string)
				op, _ := p["op"].(string)
				go a.handleBackstageRequest(reqID, op, p)
			}
		case "scan_security_posture":
			go a.sendSecurityPosture()
		case "collect_print_jobs":
			go a.sendPrintJobsReport()
		case "wol_wake":
			var p struct {
				RequestID string `json:"request_id"`
				MAC       string `json:"mac"`
				Broadcast string `json:"broadcast"`
			}
			if json.Unmarshal(cmd["payload"], &p) == nil {
				go func() {
					res := sendWakeOnLAN(p.MAC, p.Broadcast)
					res["request_id"] = p.RequestID
					a.send(map[string]interface{}{"type": "backstage_result", "payload": res})
				}()
			}
		case "net_probe":
			var p struct {
				RequestID string               `json:"request_id"`
				Targets   []NetworkProbeTarget `json:"targets"`
			}
			if json.Unmarshal(cmd["payload"], &p) == nil {
				go func() {
					results := probeNetworkDevicesBatch(p.Targets)
					a.send(map[string]interface{}{
						"type":    "backstage_result",
						"payload": map[string]interface{}{"ok": true, "request_id": p.RequestID, "results": results},
					})
				}()
			}
		case "net_discover":
			var p struct {
				RequestID string `json:"request_id"`
				Subnet    string `json:"subnet"`
			}
			if json.Unmarshal(cmd["payload"], &p) == nil {
				go func() {
					res := discoverLANDevices(p.Subnet)
					res["request_id"] = p.RequestID
					a.send(map[string]interface{}{"type": "backstage_result", "payload": res})
				}()
			}

		case "restart_service":
			// Spawna processo filho detachado — terminal não perde conexão
			go a.restartServiceDetached()

		case "reboot_machine":
			go func() {
				log.Printf("[REBOOT] Reinicialização forçada do sistema solicitada pelo administrador via Spektr RMM")
				execTimeout(15*time.Second, "shutdown.exe", "/r", "/f", "/t", "10", "/c", "Reinicializacao preventiva solicitada pelo administrador via Spektr RMM")
			}()

		case "shutdown_machine":
			go func() {
				log.Printf("[SHUTDOWN] Desligamento forçado do sistema solicitado pelo administrador via Spektr RMM")
				execTimeout(15*time.Second, "shutdown.exe", "/s", "/f", "/t", "10", "/c", "Desligamento solicitado pelo administrador via Spektr RMM")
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

	// Guard: cooldown curto (90s) entre tentativas reais — evita travar 10 min quando o CI acabou de publicar o binário
	if !updateAttemptedAt.IsZero() && time.Since(updateAttemptedAt) < 90*time.Second {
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
		SHA256      string `json:"sha256"`
		SizeBytes   int64  `json:"size_bytes"`
	}
	if json.NewDecoder(resp.Body).Decode(&info) != nil || info.Version == "" || info.Version == AgentVersion {
		updateAttemptCount = 0 // versions match, reset counter
		return
	}
	// Pré-checagem SHA-256 ZERO-BANDA: se o servidor ainda está servindo o mesmo binário
	// enquanto o GitHub Actions compila a nova versão, NÃO baixar 12MB, NÃO ativar cooldown
	// e NÃO disparar "Atualizando..." no painel — tenta de novo no próximo check_update!
	if info.SHA256 != "" {
		if exePath, eerr := os.Executable(); eerr == nil {
			if absPath, aerr := filepath.Abs(exePath); aerr == nil {
				if curHash := fileSHA256Hex(absPath); curHash != "" && strings.EqualFold(curHash, strings.TrimSpace(info.SHA256)) {
					log.Printf("[UPDATE] API anunciou v%s mas binário ainda é o atual (%s) — aguardando CI concluir sem cooldown.", info.Version, curHash[:12])
					updateAttemptCount = 0
					updateAttemptedAt = time.Time{}
					return
				}
			}
		}
	}
	updateAttemptCount++
	if updateAttemptCount > 3 {
		// Same version mismatch 4+ times — back off 10 min
		log.Printf("[UPDATE] Versão %s → %s falhou 4x, aguardando 10min", AgentVersion, info.Version)
		updateAttemptedAt = time.Now().Add(8 * time.Minute)
		updateAttemptCount = 0
		return
	}
	log.Printf("[UPDATE] %s → %s — iniciando atualização automática blindada (zero-bat)", AgentVersion, info.Version)
	signalFile := fmt.Sprintf(`C:\Windows\Temp\spektr_upd_%d.flag`, time.Now().UnixNano())
	go windowsUpdateToast(AgentVersion, info.Version, signalFile)

	// Notificar backend
	a.send(map[string]interface{}{
		"type": "agent_update_available",
		"payload": map[string]interface{}{
			"current": AgentVersion, "latest": info.Version,
		},
	})
	updateAttemptedAt = time.Now()
	a.doUpdate(info.DownloadURL, info.Version, info.SHA256)
}

func cleanupOldUpdateBinaries(dir string) {
	patterns := []string{
		filepath.Join(dir, "*.old.*"),
		filepath.Join(dir, "*.old"),
	}
	for _, pat := range patterns {
		if files, _ := filepath.Glob(pat); len(files) > 0 {
			for _, f := range files {
				_ = os.Remove(f)
			}
		}
	}
}

func fileSHA256Hex(path string) string {
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}

func (a *Agent) doUpdate(downloadURL, targetVersion, expectedSHA256 string) {
	exePath, err := os.Executable()
	if err != nil {
		log.Printf("[UPDATE] Erro ao obter caminho do executável: %v", err)
		return
	}
	exePath, _ = filepath.Abs(exePath)
	installDir := filepath.Dir(exePath)
	cleanupOldUpdateBinaries(installDir)

	// ── 1. Baixar novo binário diretamente em memória (zero arquivo .bat / zero race de defer) ──
	downloadClient := http.Client{Timeout: 90 * time.Second}
	dreq, err := http.NewRequest("GET", downloadURL, nil)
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
		log.Printf("[UPDATE] HTTP %d ao baixar binário de %s", resp.StatusCode, downloadURL)
		return
	}
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		log.Printf("[UPDATE] Falha ao ler corpo do binário: %v", err)
		return
	}

	// Validação PE Windows: >= 5MB e cabeçalho 'MZ'
	if len(data) < 5*1024*1024 || data[0] != 'M' || data[1] != 'Z' {
		log.Printf("[UPDATE] Binário inválido ou corrompido recebido (%d bytes) — abortando sem encerrar agente", len(data))
		return
	}

	// Validação criptográfica SHA-256 contra corrupção e contra loop enquanto CI compila
	sum := sha256.Sum256(data)
	downloadedHash := hex.EncodeToString(sum[:])
	if expectedSHA256 != "" && !strings.EqualFold(downloadedHash, strings.TrimSpace(expectedSHA256)) {
		log.Printf("[UPDATE] SHA-256 diverge do anunciado (esperado=%s recebido=%s) — abortando", expectedSHA256, downloadedHash)
		return
	}
	if currentHash := fileSHA256Hex(exePath); currentHash != "" && strings.EqualFold(currentHash, downloadedHash) {
		log.Printf("[UPDATE] Servidor ainda está servindo o mesmo binário (%s). Liberando cooldown para próximo ciclo.", downloadedHash[:12])
		updateAttemptCount = 0
		updateAttemptedAt = time.Time{}
		return
	}
	log.Printf("[UPDATE] Binário v%s validado (%d bytes, sha256=%s...)", targetVersion, len(data), downloadedHash[:12])

	// ── 2. Substituição Atômica In-Place (NTFS permite renomear executável em uso) ──
	// REGRA ANTI-SUICÍDIO: se o rename ou a escrita falhar (permissão ou AV),
	// reverte e MANTÉM o agente atual vivo e online!
	oldExe := fmt.Sprintf("%s.old.%d", exePath, time.Now().UnixNano())
	if renameErr := os.Rename(exePath, oldExe); renameErr != nil {
		log.Printf("[UPDATE] Não foi possível renomear %s (%v) — mantendo agente atual vivo!", exePath, renameErr)
		return
	}
	if writeErr := os.WriteFile(exePath, data, 0755); writeErr != nil {
		log.Printf("[UPDATE] Falha ao gravar novo binário em %s (%v) — revertendo e mantendo agente vivo!", exePath, writeErr)
		_ = os.Rename(oldExe, exePath)
		return
	}
	log.Printf("[UPDATE] Novo binário v%s gravado com sucesso em %s (backup: %s)", targetVersion, exePath, filepath.Base(oldExe))

	// ── 3. Reinício Limpo Nativo (Zero cmd.exe / Zero .bat — Imune a heurística dropper de EDR) ──
	isService, _ := svc.IsWindowsService()
	if isService {
		// Garante política de auto-restart do SCM (3s) antes de encerrar com exit code != 0
		_, _ = execTimeoutCombined(10*time.Second, "sc", "failure", serviceName, "reset=", "86400", "actions=", "restart/3000/restart/5000/restart/10000")
		log.Printf("[UPDATE] Modo Serviço Windows: encerrando com exit(1) para o SCM subir v%s em 3s", targetVersion)
		go func() {
			time.Sleep(500 * time.Millisecond)
			os.Exit(1)
		}()
		return
	}

	// Modo Autônomo (usuário/segundo plano, ex: spektr-service.exe):
	// Sobe o NOVO processo diretamente e SÓ encerra o antigo se o novo iniciar com sucesso!
	cmd := exec.Command(exePath)
	cmd.Dir = installDir
	cmd.SysProcAttr = &syscall.SysProcAttr{
		CreationFlags: 0x00000008 | 0x00000200 | 0x08000000, // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
	}
	if startErr := cmd.Start(); startErr != nil {
		log.Printf("[UPDATE] Falha ao iniciar novo processo %s (%v) — revertendo para binário anterior e mantendo agente vivo!", exePath, startErr)
		_ = os.Remove(exePath)
		_ = os.Rename(oldExe, exePath)
		return
	}
	newPID := cmd.Process.Pid
	_ = cmd.Process.Release()
	log.Printf("[UPDATE] Novo processo v%s iniciado com sucesso (PID %d). Encerrando versão antiga %s.", targetVersion, newPID, AgentVersion)
	go func() {
		time.Sleep(500 * time.Millisecond)
		os.Exit(0)
	}()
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
	go ws.agent.traySupervisorLoop(ctx, true)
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
		fmt.Println("==========================================================================")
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
	log.Printf("[INSTALL] config salva, registrando serviço Windows via SCM nativo...")
	svcStarted := false
	if m, err := mgr.Connect(); err == nil {
		defer m.Disconnect()
		// Remove ou atualiza serviço anterior se existir
		if existing, errOpen := m.OpenService(serviceName); errOpen == nil {
			_, _ = existing.Control(svc.Stop)
			time.Sleep(1 * time.Second)
			_ = existing.Delete()
			existing.Close()
			time.Sleep(1 * time.Second)
		}
		s, errCreate := m.CreateService(serviceName, finalDestPath, mgr.Config{
			DisplayName: serviceDisplayName,
			Description: "Spektr Remote Monitoring Agent",
			StartType:   mgr.StartAutomatic,
		})
		if errCreate != nil {
			// Se o serviço estava marcado para deleção ou ainda existia, tenta atualizar config
			if existing, errOpen := m.OpenService(serviceName); errOpen == nil {
				s = existing
				errCreate = s.UpdateConfig(mgr.Config{
					BinaryPathName: fmt.Sprintf(`"%s"`, finalDestPath),
					DisplayName:    serviceDisplayName,
					Description:    "Spektr Remote Monitoring Agent",
					StartType:      mgr.StartAutomatic,
				})
			}
		}
		if errCreate != nil {
			log.Printf("[INSTALL] Falha ao registrar serviço %s no SCM: %v", serviceName, errCreate)
		} else {
			defer s.Close()
			_ = s.SetRecoveryActions([]mgr.RecoveryAction{
				{Type: mgr.ServiceRestart, Delay: 3 * time.Second},
				{Type: mgr.ServiceRestart, Delay: 10 * time.Second},
				{Type: mgr.ServiceRestart, Delay: 30 * time.Second},
			}, 86400)
			if errStart := s.Start(); errStart != nil {
				log.Printf("[INSTALL] Falha ao iniciar serviço %s: %v", serviceName, errStart)
			} else {
				log.Printf("[INSTALL] serviço %s instalado e iniciado com sucesso!", serviceName)
				svcStarted = true
			}
		}
	} else {
		log.Printf("[INSTALL] Sem acesso ao SCM (%v) — usando modo autônomo", err)
	}

	if !svcStarted {
		log.Printf("[INSTALL] Modo serviço indisponível — iniciando agente em modo autônomo em segundo plano...")
		bg := exec.Command(finalDestPath)
		bg.Dir = installDir
		bg.SysProcAttr = &syscall.SysProcAttr{
			CreationFlags: 0x00000008 | 0x00000200 | 0x08000000, // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
		}
		if errBg := bg.Start(); errBg != nil {
			log.Printf("[INSTALL] Falha no fallback autônomo: %v", errBg)
		} else {
			_ = bg.Process.Release()
			log.Printf("[INSTALL] Agente iniciado em modo autônomo (PID %d)", bg.Process.Pid)
		}
	} else {
		installWatchdogService(finalDestPath)
	}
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
			operatorName := "Operador"
			if i+5 < len(os.Args) {
				if unescaped, err := url.QueryUnescape(os.Args[i+5]); err == nil && unescaped != "" {
					operatorName = unescaped
				} else {
					operatorName = os.Args[i+5]
				}
			}
			runCaptureHelperMode(os.Args[i+1], monitor, scale, helperMode2, operatorName)
			return
		}
	}

	// Tray helper mode — ícone da bandeja ("Pedir Suporte TI") na sessão do usuário
	for i, arg := range os.Args {
		if arg == "--tray-helper" && i+4 < len(os.Args) {
			apiBase, _ := url.QueryUnescape(os.Args[i+1])
			mID, _ := url.QueryUnescape(os.Args[i+2])
			aKey, _ := url.QueryUnescape(os.Args[i+3])
			hName, _ := url.QueryUnescape(os.Args[i+4])
			runTrayHelperMode(apiBase, mID, aKey, hName)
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
	cleanupOldUpdateBinaries(installDir)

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
	go agent.traySupervisorLoop(ctx, false)
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
	log.Println("shutting down")
	cancel()
	time.Sleep(2 * time.Second)
}
