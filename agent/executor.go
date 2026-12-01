package main

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
)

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


// ── Script execution ──────────────────────────────────────────

func (a *Agent) handleRunScript(execID, shell, content, contentHash string) {
	if contentHash != "" {
		h := sha256.Sum256([]byte(content))
		calculatedHash := hex.EncodeToString(h[:])
		if !strings.EqualFold(calculatedHash, contentHash) {
			log.Printf("[SECURITY] Script %s rejeitado: hash do script diverge do hash assinado! Esperado=%s Calculado=%s", execID, contentHash, calculatedHash)
			a.send(map[string]interface{}{
				"type": "script_result",
				"payload": map[string]interface{}{
					"exec_id":     execID,
					"status":      "error",
					"output":      "Falha de integridade criptográfica: o conteúdo do script diverge do hash assinado pelo servidor.",
					"exit_code":   1,
					"duration_ms": 0,
				},
			})
			return
		}
	}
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

// ── RDP File Transfer & Privacy Curtain ───────────────────────

const maxRDPFileUploadBytes = 10 * 1024 * 1024 // 10 MB

func sanitizeRDPFilename(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || strings.Contains(trimmed, ":") {
		return ""
	}
	base := filepath.Base(trimmed)
	if base == "" || base == "." || base == ".." || strings.ContainsAny(base, `/\:*?"<>|`) {
		return ""
	}
	return base
}

func (a *Agent) handleRDPFileUpload(reqID, filename, contentBase64 string) {
	safeName := sanitizeRDPFilename(filename)
	if safeName == "" {
		a.send(map[string]interface{}{
			"type": "rdp_file_result",
			"payload": map[string]interface{}{
				"req_id":     reqID,
				"request_id": reqID,
				"ok":         false,
				"error":      "Nome de arquivo inválido",
			},
		})
		return
	}
	data, err := base64.StdEncoding.DecodeString(contentBase64)
	if err != nil {
		a.send(map[string]interface{}{
			"type": "rdp_file_result",
			"payload": map[string]interface{}{
				"req_id":     reqID,
				"request_id": reqID,
				"ok":         false,
				"error":      "Payload base64 inválido",
			},
		})
		return
	}
	if len(data) > maxRDPFileUploadBytes {
		a.send(map[string]interface{}{
			"type": "rdp_file_result",
			"payload": map[string]interface{}{
				"req_id":     reqID,
				"request_id": reqID,
				"ok":         false,
				"error":      "Arquivo excede o limite de 10 MB",
			},
		})
		return
	}
	targetDir := `C:\Users\Public\Downloads\Spektr`
	if err := os.MkdirAll(targetDir, 0755); err != nil {
		targetDir = os.TempDir()
	}
	destPath := filepath.Join(targetDir, safeName)
	if err := os.WriteFile(destPath, data, 0644); err != nil {
		a.send(map[string]interface{}{
			"type": "rdp_file_result",
			"payload": map[string]interface{}{
				"req_id":     reqID,
				"request_id": reqID,
				"ok":         false,
				"error":      err.Error(),
			},
		})
		return
	}
	log.Printf("[RDP] Arquivo recebido e salvo em %s (%d bytes)", destPath, len(data))
	a.send(map[string]interface{}{
		"type": "rdp_file_result",
		"payload": map[string]interface{}{
			"req_id":     reqID,
			"request_id": reqID,
			"ok":         true,
			"path":       destPath,
			"size_bytes": len(data),
		},
	})
}

var (
	user32CurtainDLL = syscall.NewLazyDLL("user32.dll")
	procBlockInput   = user32CurtainDLL.NewProc("BlockInput")
)

// handleRDPCurtain bloqueia ou libera entrada física local (teclado/mouse do usuário)
// durante manutenção sensível. O Windows sempre permite desbloqueio de emergência com Ctrl+Alt+Del.
func handleRDPCurtain(enabled bool) {
	var flag uintptr
	if enabled {
		flag = 1
	}
	_, _, _ = procBlockInput.Call(flag)
	log.Printf("[RDP] Modo privacidade (BlockInput) alterado para: %v", enabled)
}

