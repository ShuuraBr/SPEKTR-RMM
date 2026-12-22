package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/gorilla/websocket"
)

const (
	AgentVersion             = "2.50.66"
	defaultSystemHMACSecret  = "spektr-agent-hmac-master-key-2026"
	defaultConfigPath        = "/etc/spektr/agent.conf"
	reconnectWait            = 10 * time.Second
	writeTimeout             = 15 * time.Second
	telemetryEvery           = 60 * time.Second
	inventoryEvery           = 6 * time.Hour
)

func resolveHMACSecret() string {
	if s := strings.TrimSpace(os.Getenv("AGENT_HMAC_SECRET")); s != "" {
		return s
	}
	return defaultSystemHMACSecret
}

type Config struct {
	ServerURL    string `json:"server_url"`
	APIKey       string `json:"api_key"`
	MachineID    string `json:"machine_id"`
	TLSCertFile  string `json:"tls_cert_file,omitempty"`
	TLSKeyFile   string `json:"tls_key_file,omitempty"`
	TLSCAFile    string `json:"tls_ca_file,omitempty"`
}

type UnixAgent struct {
	cfg             Config
	mu              sync.Mutex
	conn            *websocket.Conn
	prevHash        string
	resMu           sync.RWMutex
	resilienceRules []UnixResilienceRule
}

func verifyCommandHMAC(cmdType string, payloadRaw []byte, timestamp int64, signature string, secret string) bool {
	if signature == "" || timestamp == 0 {
		return false
	}
	diff := time.Now().UnixMilli() - timestamp
	if diff < -300000 || diff > 300000 {
		return false
	}
	payloadStr := strings.TrimSpace(string(payloadRaw))
	if payloadStr == "" || payloadStr == "null" {
		payloadStr = "{}"
	}
	data := fmt.Sprintf("%s:%d:%s", cmdType, timestamp, payloadStr)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(data))
	expected := hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(expected), []byte(signature))
}

func (a *UnixAgent) send(msg interface{}) {
	data, err := json.Marshal(msg)
	if err != nil {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.conn == nil {
		return
	}
	_ = a.conn.SetWriteDeadline(time.Now().Add(writeTimeout))
	if err := a.conn.WriteMessage(websocket.TextMessage, data); err != nil {
		_ = a.conn.Close()
		a.conn = nil
	}
}

func (a *UnixAgent) sendInventoryAndPosture() {
	inv, newHash := collectInventoryPayload(a.prevHash)
	a.prevHash = newHash
	a.send(map[string]interface{}{"type": "inventory", "payload": inv})
	a.send(map[string]interface{}{"type": "security_posture", "payload": collectUnixSecurityPosture()})
	if pkgs := scanUnixPendingPatches(); len(pkgs) > 0 {
		a.send(map[string]interface{}{"type": "third_party_patch_inventory", "payload": map[string]interface{}{"apps": pkgs}})
	}
}

func (a *UnixAgent) handleCommand(cmdType string, rawPayload json.RawMessage) {
	switch cmdType {
	case "ping":
		a.send(map[string]interface{}{"type": "pong"})
	case "scan_security_posture":
		go a.send(map[string]interface{}{"type": "security_posture", "payload": collectUnixSecurityPosture()})
	case "scan_third_party_patches":
		go func() {
			pkgs := scanUnixPendingPatches()
			a.send(map[string]interface{}{"type": "third_party_patch_inventory", "payload": map[string]interface{}{"apps": pkgs}})
		}()
	case "set_resilience_rules":
		var rules []UnixResilienceRule
		if json.Unmarshal(rawPayload, &rules) == nil {
			a.setResilienceRules(rules)
		}
	case "winget_upgrade":
		var p struct {
			JobID      string   `json:"job_id"`
			PackageIDs []string `json:"package_ids"`
		}
		_ = json.Unmarshal(rawPayload, &p)
		go func() {
			out, code := installUnixPatches(p.PackageIDs)
			status := "success"
			if code != 0 {
				status = "error"
			}
			a.send(map[string]interface{}{
				"type": "patch_result",
				"payload": map[string]interface{}{
					"job_id":    p.JobID,
					"kb_number": strings.Join(p.PackageIDs, ","),
					"status":    status,
					"exit_code": code,
					"output":    out,
				},
			})
			pkgs := scanUnixPendingPatches()
			a.send(map[string]interface{}{"type": "third_party_patch_inventory", "payload": map[string]interface{}{"apps": pkgs}})
		}()
	case "wol_wake":
		var p struct {
			RequestID string `json:"request_id"`
			MAC       string `json:"mac"`
			Broadcast string `json:"broadcast"`
		}
		if json.Unmarshal(rawPayload, &p) == nil {
			go func() {
				res := sendUnixWakeOnLAN(p.MAC, p.Broadcast)
				res["request_id"] = p.RequestID
				a.send(map[string]interface{}{"type": "backstage_result", "payload": res})
			}()
		}
	case "remote_shell_start":
		var p struct {
			SessionID string `json:"session_id"`
		}
		_ = json.Unmarshal(rawPayload, &p)
		a.send(map[string]interface{}{
			"type":    "remote_shell_ready",
			"payload": map[string]interface{}{"session_id": p.SessionID, "shell": "bash", "os": runtime.GOOS},
		})
	case "remote_command":
		var p struct {
			SessionID string `json:"session_id"`
			Command   string `json:"command"`
			Sequence  int    `json:"sequence"`
		}
		_ = json.Unmarshal(rawPayload, &p)
		go func() {
			start := time.Now()
			out, err := execBounded(60*time.Second, "/bin/sh", "-c", p.Command)
			code := 0
			if err != nil {
				code = 1
			}
			a.send(map[string]interface{}{
				"type": "remote_command_output",
				"payload": map[string]interface{}{
					"session_id":  p.SessionID,
					"sequence":    p.Sequence,
					"output":      out,
					"exit_code":   code,
					"duration_ms": time.Since(start).Milliseconds(),
				},
			})
		}()
	case "run_script":
		var p struct {
			ExecID      string `json:"exec_id"`
			Content     string `json:"content"`
			ContentHash string `json:"content_hash"`
		}
		_ = json.Unmarshal(rawPayload, &p)
		go func() {
			if p.ContentHash != "" {
				sum := sha256.Sum256([]byte(p.Content))
				if !strings.EqualFold(hex.EncodeToString(sum[:]), p.ContentHash) {
					a.send(map[string]interface{}{
						"type":    "script_result",
						"payload": map[string]interface{}{"exec_id": p.ExecID, "status": "error", "exit_code": -1, "output": "SHA-256 mismatch"},
					})
					return
				}
			}
			a.send(map[string]interface{}{"type": "script_progress", "payload": map[string]interface{}{"exec_id": p.ExecID}})
			out, err := execBounded(120*time.Second, "/bin/sh", "-c", p.Content)
			status, code := "success", 0
			if err != nil {
				status, code = "error", 1
			}
			a.send(map[string]interface{}{
				"type":    "script_result",
				"payload": map[string]interface{}{"exec_id": p.ExecID, "status": status, "exit_code": code, "output": out},
			})
		}()
	case "get_processes":
		var p struct {
			RequestID string `json:"request_id"`
		}
		_ = json.Unmarshal(rawPayload, &p)
		go func() {
			out, _ := execBounded(6*time.Second, "ps", "-axo", "pid=,comm=,%cpu=,rss=")
			var list []map[string]interface{}
			for _, line := range strings.Split(out, "\n") {
				f := strings.Fields(line)
				if len(f) < 4 {
					continue
				}
				pid, _ := strconv.Atoi(f[0])
				cpu, _ := strconv.ParseFloat(f[2], 64)
				rssKB, _ := strconv.ParseFloat(f[3], 64)
				list = append(list, map[string]interface{}{
					"pid":    pid,
					"name":   f[1],
					"cpu":    cpu,
					"mem_mb": rssKB / 1024.0,
				})
			}
			a.send(map[string]interface{}{
				"type":    "process_list",
				"payload": map[string]interface{}{"request_id": p.RequestID, "processes": list},
			})
		}()
	case "kill_process":
		var p struct {
			RequestID string `json:"request_id"`
			PID       int    `json:"pid"`
		}
		_ = json.Unmarshal(rawPayload, &p)
		go func() {
			ok := false
			errMsg := ""
			if !isSafeKillPID(p.PID) {
				errMsg = "PID inválido ou protegido (<= 1)"
			} else if proc, err := os.FindProcess(p.PID); err == nil {
				if kerr := proc.Kill(); kerr == nil {
					ok = true
				} else {
					errMsg = kerr.Error()
				}
			}
			a.send(map[string]interface{}{
				"type":    "kill_ack",
				"payload": map[string]interface{}{"request_id": p.RequestID, "ok": ok, "error": errMsg},
			})
		}()
	case "backstage_op":
		var p map[string]interface{}
		if json.Unmarshal(rawPayload, &p) == nil {
			reqID, _ := p["request_id"].(string)
			op, _ := p["op"].(string)
			str := func(k string) string {
				if v, ok := p[k].(string); ok {
					return v
				}
				return ""
			}
			go func() {
				var res map[string]interface{}
				switch op {
				case "fs_list":
					res = unixFSList(str("path"))
				case "fs_download":
					res = unixFSDownload(str("path"))
				case "fs_upload":
					res = unixFSUpload(str("dir"), str("filename"), str("content_base64"))
				case "fs_mkdir":
					res = unixFSMkdir(str("path"))
				case "fs_delete":
					res = unixFSDelete(str("path"))
				case "svc_list":
					res = unixServicesList()
				case "svc_control":
					res = unixServiceControl(str("name"), str("action"))
				default:
					res = map[string]interface{}{"ok": false, "error": "operação não suportada em Unix/macOS"}
				}
				res["request_id"] = reqID
				a.send(map[string]interface{}{"type": "backstage_result", "payload": res})
			}()
		}
	case "reboot_machine":
		go func() { _, _ = execBounded(10*time.Second, "reboot") }()
	case "shutdown_machine":
		go func() { _, _ = execBounded(10*time.Second, "shutdown", "-h", "now") }()
	}
}

func (a *UnixAgent) run(ctx context.Context) {
	go func() {
		t := time.NewTicker(telemetryEvery)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				a.send(map[string]interface{}{"type": "telemetry", "payload": collectTelemetryPayload()})
			}
		}
	}()

	go func() {
		t := time.NewTicker(inventoryEvery)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				a.sendInventoryAndPosture()
			}
		}
	}()

	go a.resilienceLoop(ctx)

	for {
		select {
		case <-ctx.Done():
			return
		default:
		}
		hdr := http.Header{
			"X-Machine-ID": {a.cfg.MachineID},
			"X-API-Key":    {a.cfg.APIKey},
			"X-Agent-Ver":  {AgentVersion},
			"User-Agent":   {"Spektr-Agent-Unix/" + AgentVersion + " (" + runtime.GOOS + "/" + runtime.GOARCH + ")"},
		}
		dialer, derr := loadUnixMtlsDialer(a.cfg)
		if derr != nil {
			log.Printf("[MTLS] erro ao carregar certificado cliente: %v", derr)
			dialer = websocket.DefaultDialer
		}
		conn, _, err := dialer.DialContext(ctx, a.cfg.ServerURL, hdr)
		if err != nil {
			log.Printf("[WS] reconectando em %s: %v", reconnectWait, err)
			time.Sleep(reconnectWait)
			continue
		}
		a.mu.Lock()
		a.conn = conn
		a.mu.Unlock()
		log.Printf("[WS] conectado: machine=%s (%s/%s)", a.cfg.MachineID, runtime.GOOS, runtime.GOARCH)

		go a.sendInventoryAndPosture()
		go a.send(map[string]interface{}{"type": "telemetry", "payload": collectTelemetryPayload()})

		for {
			_, raw, rerr := conn.ReadMessage()
			if rerr != nil {
				break
			}
			var envelope struct {
				Type      string          `json:"type"`
				Payload   json.RawMessage `json:"payload"`
				Timestamp int64           `json:"timestamp"`
				Signature string          `json:"signature"`
			}
			if json.Unmarshal(raw, &envelope) != nil {
				continue
			}
			if envelope.Type == "ping" {
				a.send(map[string]interface{}{"type": "pong"})
				continue
			}
			if envelope.Type == "pong" {
				continue
			}
			if envelope.Type == "check_update" {
				go a.checkUnixUpdate()
				continue
			}
			if !verifyCommandHMAC(envelope.Type, envelope.Payload, envelope.Timestamp, envelope.Signature, resolveHMACSecret()) &&
				!verifyCommandHMAC(envelope.Type, envelope.Payload, envelope.Timestamp, envelope.Signature, a.cfg.APIKey) {
				log.Printf("[SECURITY] assinatura HMAC inválida para comando %s", envelope.Type)
				continue
			}
			a.handleCommand(envelope.Type, envelope.Payload)
		}

		a.mu.Lock()
		_ = conn.Close()
		a.conn = nil
		a.mu.Unlock()
		time.Sleep(reconnectWait)
	}
}

func installUnixService(serverURL, apiKey string) error {
	hostname, _ := os.Hostname()
	if hostname == "" {
		hostname = "unix-host"
	}
	sum := sha256.Sum256([]byte(hostname + runtime.GOOS + runtime.GOARCH))
	mid := fmt.Sprintf("%s-%s", hostname, hex.EncodeToString(sum[:4]))

	if err := os.MkdirAll(filepath.Dir(defaultConfigPath), 0700); err != nil {
		return err
	}
	cfgBytes, _ := json.MarshalIndent(Config{ServerURL: serverURL, APIKey: apiKey, MachineID: mid}, "", "  ")
	if err := os.WriteFile(defaultConfigPath, cfgBytes, 0600); err != nil {
		return err
	}

	exePath, err := os.Executable()
	if err != nil {
		return err
	}
	destBin := "/usr/local/bin/spektr-agent"
	if exePath != destBin {
		if raw, rerr := os.ReadFile(exePath); rerr == nil {
			_ = os.WriteFile(destBin, raw, 0755)
		}
	}

	if runtime.GOOS == "linux" {
		unit := fmt.Sprintf(`[Unit]
Description=Spektr RMM Agent (Linux)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=%s -config %s
Restart=always
RestartSec=5
User=root

[Install]
WantedBy=multi-user.target
`, destBin, defaultConfigPath)
		if err := os.WriteFile("/etc/systemd/system/spektr-agent.service", []byte(unit), 0644); err != nil {
			return err
		}
		_, _ = execBounded(10*time.Second, "systemctl", "daemon-reload")
		_, _ = execBounded(10*time.Second, "systemctl", "enable", "--now", "spektr-agent")
		log.Printf("[INSTALL] Serviço systemd spektr-agent ativo! MachineID=%s", mid)
		return nil
	}

	if runtime.GOOS == "darwin" {
		plist := fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>br.com.objetiva.spektr.agent</string>
  <key>ProgramArguments</key>
  <array>
    <string>%s</string>
    <string>-config</string>
    <string>%s</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict>
</plist>
`, destBin, defaultConfigPath)
		plistPath := "/Library/LaunchDaemons/br.com.objetiva.spektr.agent.plist"
		if err := os.WriteFile(plistPath, []byte(plist), 0644); err != nil {
			return err
		}
		_, _ = execBounded(10*time.Second, "launchctl", "unload", plistPath)
		_, _ = execBounded(10*time.Second, "launchctl", "load", "-w", plistPath)
		log.Printf("[INSTALL] Daemon launchd spektr-agent ativo! MachineID=%s", mid)
		return nil
	}
	return fmt.Errorf("OS não suportado: %s", runtime.GOOS)
}

func main() {
	cfgPath := flag.String("config", defaultConfigPath, "Caminho do agent.conf")
	doInstall := flag.Bool("install", false, "Instalar serviço systemd/launchd")
	serverURL := flag.String("server", "wss://api-spektr.objetivaatacadista.com.br/ws", "URL WebSocket do servidor")
	apiKey := flag.String("key", "", "Chave API do cliente")
	flag.Parse()

	if *doInstall {
		if strings.TrimSpace(*apiKey) == "" {
			log.Fatal("informe -key=<CHAVE_API>")
		}
		if err := installUnixService(*serverURL, *apiKey); err != nil {
			log.Fatalf("falha na instalação: %v", err)
		}
		return
	}

	raw, err := os.ReadFile(*cfgPath)
	if err != nil {
		log.Fatalf("falha ao ler %s: %v", *cfgPath, err)
	}
	var cfg Config
	if err := json.Unmarshal(raw, &cfg); err != nil {
		log.Fatalf("config inválida: %v", err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	agent := &UnixAgent{cfg: cfg}
	go agent.run(ctx)

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
	cancel()
}
