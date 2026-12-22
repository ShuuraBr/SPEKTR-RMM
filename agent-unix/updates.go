package main

import (
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"runtime"
	"strings"
	"time"
)

var validUnixPkgRegex = regexp.MustCompile(`^[a-zA-Z0-9._+\-@/:]{1,120}$`)

// ── 1. Wake-on-LAN no agente Linux/macOS (acorda PCs Windows na mesma LAN) ──

func sendUnixWakeOnLAN(macStr, broadcast string) map[string]interface{} {
	clean := strings.ToUpper(strings.TrimSpace(macStr))
	clean = strings.ReplaceAll(clean, "-", "")
	clean = strings.ReplaceAll(clean, ":", "")
	if len(clean) != 12 {
		return map[string]interface{}{"ok": false, "error": "MAC inválido"}
	}
	mac, err := hex.DecodeString(clean)
	if err != nil || len(mac) != 6 {
		return map[string]interface{}{"ok": false, "error": "MAC inválido"}
	}
	pkt := make([]byte, 102)
	for i := 0; i < 6; i++ {
		pkt[i] = 0xFF
	}
	for i := 0; i < 16; i++ {
		copy(pkt[6+i*6:], mac)
	}
	target := strings.TrimSpace(broadcast)
	if target == "" {
		target = "255.255.255.255:9"
	} else if !strings.Contains(target, ":") {
		target += ":9"
	}
	conn, err := net.DialTimeout("udp4", target, 2*time.Second)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	defer conn.Close()
	if _, err := conn.Write(pkt); err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	return map[string]interface{}{"ok": true, "mac": macStr, "broadcasts": []string{target}}
}

// ── 2. Patch Management Linux (apt/dnf) & macOS (brew) ──────────────────────

type UnixPendingPackage struct {
	PackageID        string `json:"package_id"`
	Name             string `json:"name"`
	InstalledVersion string `json:"installed_version"`
	AvailableVersion string `json:"available_version"`
	Source           string `json:"source"`
}

func parseAptUpgradable(output string) []UnixPendingPackage {
	var pkgs []UnixPendingPackage
	for _, line := range strings.Split(output, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "Listing") || strings.HasPrefix(line, "Listando") {
			continue
		}
		// Formato: openssl/noble-updates 3.0.13-0ubuntu3.4 amd64 [upgradable from: 3.0.13-0ubuntu3.2]
		slash := strings.Index(line, "/")
		if slash <= 0 {
			continue
		}
		name := line[:slash]
		fields := strings.Fields(line[slash+1:])
		if len(fields) < 2 {
			continue
		}
		avail := fields[1]
		inst := ""
		if idx := strings.Index(line, "from:"); idx >= 0 {
			inst = strings.Trim(strings.TrimSpace(line[idx+5:]), "]")
		}
		if validUnixPkgRegex.MatchString(name) {
			pkgs = append(pkgs, UnixPendingPackage{
				PackageID:        name,
				Name:             name,
				InstalledVersion: inst,
				AvailableVersion: avail,
				Source:           "apt",
			})
		}
	}
	return pkgs
}

func scanUnixPendingPatches() []UnixPendingPackage {
	if runtime.GOOS == "darwin" {
		if _, err := exec.LookPath("brew"); err == nil {
			out, err := execBounded(30*time.Second, "brew", "outdated", "--json=v2")
			if err == nil && strings.HasPrefix(out, "{") {
				var parsed struct {
					Formulae []struct {
						Name              string   `json:"name"`
						InstalledVersions []string `json:"installed_versions"`
						CurrentVersion    string   `json:"current_version"`
					} `json:"formulae"`
				}
				if json.Unmarshal([]byte(out), &parsed) == nil {
					var list []UnixPendingPackage
					for _, f := range parsed.Formulae {
						inst := ""
						if len(f.InstalledVersions) > 0 {
							inst = f.InstalledVersions[0]
						}
						list = append(list, UnixPendingPackage{
							PackageID:        f.Name,
							Name:             f.Name,
							InstalledVersion: inst,
							AvailableVersion: f.CurrentVersion,
							Source:           "brew",
						})
					}
					return list
				}
			}
		}
		return nil
	}

	if _, err := exec.LookPath("apt"); err == nil {
		_, _ = execBounded(45*time.Second, "apt-get", "update", "-qq")
		out, _ := execBounded(20*time.Second, "apt", "list", "--upgradable")
		return parseAptUpgradable(out)
	}
	if _, err := exec.LookPath("dnf"); err == nil {
		out, _ := execBounded(30*time.Second, "dnf", "-q", "check-update")
		return parseDnfCheckUpdate(out)
	}
	return nil
}

func parseDnfCheckUpdate(output string) []UnixPendingPackage {
	var list []UnixPendingPackage
	for _, line := range strings.Split(output, "\n") {
		f := strings.Fields(strings.TrimSpace(line))
		if len(f) >= 2 && strings.Contains(f[0], ".") && validUnixPkgRegex.MatchString(f[0]) {
			list = append(list, UnixPendingPackage{
				PackageID:        f[0],
				Name:             f[0],
				AvailableVersion: f[1],
				Source:           "dnf",
			})
		}
	}
	return list
}

func installUnixPatches(pkgIDs []string) (string, int) {
	var safe []string
	for _, id := range pkgIDs {
		id = strings.TrimSpace(id)
		if validUnixPkgRegex.MatchString(id) {
			safe = append(safe, id)
		}
	}
	if runtime.GOOS == "darwin" {
		if _, err := exec.LookPath("brew"); err != nil {
			return "brew não encontrado", 1
		}
		args := append([]string{"upgrade"}, safe...)
		out, err := execBounded(300*time.Second, "brew", args...)
		if err != nil {
			return out, 1
		}
		return out, 0
	}
	if _, err := exec.LookPath("apt-get"); err == nil {
		var args []string
		if len(safe) == 0 {
			args = []string{"upgrade", "-y"}
		} else {
			args = append([]string{"install", "-y", "--only-upgrade"}, safe...)
		}
		cmd := exec.Command("apt-get", args...)
		cmd.Env = append(os.Environ(), "DEBIAN_FRONTEND=noninteractive")
		outBytes, err := cmd.CombinedOutput()
		if err != nil {
			return string(outBytes), 1
		}
		return string(outBytes), 0
	}
	if _, err := exec.LookPath("dnf"); err == nil {
		args := append([]string{"upgrade", "-y"}, safe...)
		out, err := execBounded(300*time.Second, "dnf", args...)
		if err != nil {
			return out, 1
		}
		return out, 0
	}
	return "nenhum gerenciador apt/dnf/brew disponível", 1
}

// ── 3. Auto-Update Seguro (validação ELF/Mach-O + atomic rename) ────────────

func isValidUnixBinaryHeader(b []byte) bool {
	if len(b) < 4 {
		return false
	}
	// ELF (Linux): 0x7F 'E' 'L' 'F'
	if b[0] == 0x7F && b[1] == 'E' && b[2] == 'L' && b[3] == 'F' {
		return true
	}
	// Mach-O 64-bit / Universal (macOS)
	if (b[0] == 0xCF && b[1] == 0xFA && b[2] == 0xED && b[3] == 0xFE) ||
		(b[0] == 0xFE && b[1] == 0xED && b[2] == 0xFA && b[3] == 0xCF) ||
		(b[0] == 0xCA && b[1] == 0xFE && b[2] == 0xBA && b[3] == 0xBE) {
		return true
	}
	return false
}

func (a *UnixAgent) checkUnixUpdate() {
	baseHTTP := strings.Replace(strings.Replace(a.cfg.ServerURL, "wss://", "https://", 1), "ws://", "http://", 1)
	baseHTTP = strings.TrimSuffix(baseHTTP, "/ws")

	client := &http.Client{Timeout: 20 * time.Second}
	resp, err := client.Get(baseHTTP + "/api/agent/version")
	if err != nil {
		return
	}
	defer resp.Body.Close()
	var ver struct {
		Version string `json:"version"`
	}
	if json.NewDecoder(resp.Body).Decode(&ver) != nil || ver.Version == "" || ver.Version == AgentVersion {
		return
	}

	binURL := fmt.Sprintf("%s/download/spektr-agent-%s-%s", baseHTTP, runtime.GOOS, runtime.GOARCH)
	dlResp, err := client.Get(binURL)
	if err != nil || dlResp.StatusCode != 200 {
		if dlResp != nil {
			dlResp.Body.Close()
		}
		return
	}
	defer dlResp.Body.Close()

	exePath, err := os.Executable()
	if err != nil {
		return
	}
	tmpPath := exePath + ".new"
	data, err := io.ReadAll(io.LimitReader(dlResp.Body, 40*1024*1024))
	if err != nil || len(data) < 512*1024 || !isValidUnixBinaryHeader(data) {
		log.Printf("[UPDATE] Binário Unix inválido ou corrompido (%d bytes)", len(data))
		return
	}
	if err := os.WriteFile(tmpPath, data, 0755); err != nil {
		log.Printf("[UPDATE] Falha ao gravar %s: %v", tmpPath, err)
		return
	}
	if err := os.Rename(tmpPath, exePath); err != nil {
		_ = os.Remove(tmpPath)
		log.Printf("[UPDATE] Falha ao substituir binário: %v", err)
		return
	}
	log.Printf("[UPDATE] Atualizado %s -> %s com sucesso! Encerrando para reinício via systemd/launchd...", AgentVersion, ver.Version)
	os.Exit(0)
}
