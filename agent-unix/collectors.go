package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net"
	"os"
	"os/exec"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"
)

func execBounded(timeout time.Duration, name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	out, err := exec.CommandContext(ctx, name, args...).CombinedOutput()
	return strings.TrimSpace(string(out)), err
}

func parseOSRelease(content string) (prettyName, versionID string) {
	sc := bufio.NewScanner(strings.NewReader(content))
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if strings.HasPrefix(line, "PRETTY_NAME=") {
			prettyName = strings.Trim(strings.TrimPrefix(line, "PRETTY_NAME="), `"`)
		} else if strings.HasPrefix(line, "VERSION_ID=") {
			versionID = strings.Trim(strings.TrimPrefix(line, "VERSION_ID="), `"`)
		}
	}
	return
}

func parseLinuxMemInfo(content string) (totalMB uint64, usedPct float64) {
	var totalKB, availKB, freeKB uint64
	sc := bufio.NewScanner(strings.NewReader(content))
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) < 2 {
			continue
		}
		v, _ := strconv.ParseUint(fields[1], 10, 64)
		switch fields[0] {
		case "MemTotal:":
			totalKB = v
		case "MemAvailable:":
			availKB = v
		case "MemFree:":
			freeKB = v
		}
	}
	if totalKB == 0 {
		return 0, 0
	}
	if availKB == 0 {
		availKB = freeKB
	}
	totalMB = totalKB / 1024
	usedKB := uint64(0)
	if totalKB > availKB {
		usedKB = totalKB - availKB
	}
	usedPct = float64(usedKB) * 100.0 / float64(totalKB)
	return
}

func collectOSInfo() (osName, osVer, osArch string) {
	osArch = runtime.GOARCH
	if runtime.GOOS == "darwin" {
		prod, _ := execBounded(3*time.Second, "sw_vers", "-productName")
		ver, _ := execBounded(3*time.Second, "sw_vers", "-productVersion")
		if prod == "" {
			prod = "macOS"
		}
		return strings.TrimSpace(prod + " " + ver), ver, osArch
	}
	if raw, err := os.ReadFile("/etc/os-release"); err == nil {
		name, ver := parseOSRelease(string(raw))
		if name != "" {
			return name, ver, osArch
		}
	}
	u, _ := execBounded(3*time.Second, "uname", "-sr")
	if u == "" {
		u = "Linux"
	}
	return u, "", osArch
}

func collectCPUModel() string {
	if runtime.GOOS == "darwin" {
		if out, err := execBounded(3*time.Second, "sysctl", "-n", "machdep.cpu.brand_string"); err == nil && out != "" {
			return out
		}
		return "Apple Silicon / macOS CPU"
	}
	if raw, err := os.ReadFile("/proc/cpuinfo"); err == nil {
		sc := bufio.NewScanner(strings.NewReader(string(raw)))
		for sc.Scan() {
			line := sc.Text()
			if strings.HasPrefix(line, "model name") || strings.HasPrefix(line, "Model") {
				if idx := strings.Index(line, ":"); idx >= 0 {
					return strings.TrimSpace(line[idx+1:])
				}
			}
		}
	}
	return fmt.Sprintf("%s/%s CPU", runtime.GOOS, runtime.GOARCH)
}

func collectMemory() (totalMB uint64, usedPct float64) {
	if runtime.GOOS == "darwin" {
		out, err := execBounded(3*time.Second, "sysctl", "-n", "hw.memsize")
		if err == nil {
			if b, err2 := strconv.ParseUint(strings.TrimSpace(out), 10, 64); err2 == nil {
				totalMB = b / (1024 * 1024)
			}
		}
		return totalMB, 0
	}
	if raw, err := os.ReadFile("/proc/meminfo"); err == nil {
		return parseLinuxMemInfo(string(raw))
	}
	return 0, 0
}

func collectCPUPct() float64 {
	if runtime.GOOS == "linux" {
		readStat := func() (idle, total uint64) {
			raw, err := os.ReadFile("/proc/stat")
			if err != nil {
				return
			}
			first := strings.SplitN(string(raw), "\n", 2)[0]
			fields := strings.Fields(first)
			if len(fields) < 5 {
				return
			}
			for i := 1; i < len(fields); i++ {
				v, _ := strconv.ParseUint(fields[i], 10, 64)
				total += v
				if i == 4 || i == 5 {
					idle += v
				}
			}
			return
		}
		i1, t1 := readStat()
		time.Sleep(250 * time.Millisecond)
		i2, t2 := readStat()
		dt := t2 - t1
		if dt > 0 {
			return float64(dt-(i2-i1)) * 100.0 / float64(dt)
		}
	}
	if out, err := execBounded(3*time.Second, "sh", "-c", "ps -A -o %cpu | awk '{s+=$1} END {print s}'"); err == nil {
		if v, err2 := strconv.ParseFloat(strings.TrimSpace(out), 64); err2 == nil {
			cores := float64(runtime.NumCPU())
			if cores > 0 {
				v = v / cores
			}
			if v > 100 {
				v = 100
			}
			return v
		}
	}
	return 0
}

func collectRootDisk() (totalGB float64, usedPct float64) {
	out, err := execBounded(4*time.Second, "df", "-Pk", "/")
	if err != nil {
		return 0, 0
	}
	lines := strings.Split(out, "\n")
	if len(lines) < 2 {
		return 0, 0
	}
	fields := strings.Fields(lines[1])
	if len(fields) < 5 {
		return 0, 0
	}
	blocksKB, _ := strconv.ParseFloat(fields[1], 64)
	pctStr := strings.TrimSuffix(fields[4], "%")
	pct, _ := strconv.ParseFloat(pctStr, 64)
	return blocksKB / (1024 * 1024), pct
}

func collectUptimeHours() float64 {
	if runtime.GOOS == "linux" {
		if raw, err := os.ReadFile("/proc/uptime"); err == nil {
			fields := strings.Fields(string(raw))
			if len(fields) > 0 {
				if sec, err2 := strconv.ParseFloat(fields[0], 64); err2 == nil {
					return sec / 3600.0
				}
			}
		}
	}
	if runtime.GOOS == "darwin" {
		if out, err := execBounded(3*time.Second, "sysctl", "-n", "kern.boottime"); err == nil {
			if idx := strings.Index(out, "sec = "); idx >= 0 {
				rest := out[idx+6:]
				if comma := strings.Index(rest, ","); comma > 0 {
					if bootSec, err2 := strconv.ParseInt(strings.TrimSpace(rest[:comma]), 10, 64); err2 == nil {
						return time.Since(time.Unix(bootSec, 0)).Hours()
					}
				}
			}
		}
	}
	return 0
}

func collectCurrentUser() string {
	out, err := execBounded(2*time.Second, "who")
	if err == nil && out != "" {
		fields := strings.Fields(strings.Split(out, "\n")[0])
		if len(fields) > 0 {
			return fields[0]
		}
	}
	return ""
}

func collectNetworkInterfaces() []map[string]interface{} {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	var out []map[string]interface{}
	for _, iface := range ifaces {
		if iface.Flags&net.FlagLoopback != 0 || iface.Flags&net.FlagUp == 0 {
			continue
		}
		addrs, _ := iface.Addrs()
		var ipv4 string
		for _, a := range addrs {
			if ipnet, ok := a.(*net.IPNet); ok && ipnet.IP.To4() != nil {
				ipv4 = ipnet.IP.String()
				break
			}
		}
		if ipv4 == "" {
			continue
		}
		out = append(out, map[string]interface{}{
			"name":         iface.Name,
			"mac":          iface.HardwareAddr.String(),
			"ipv4":         ipv4,
			"adapter_type": "Ethernet",
			"status":       "up",
		})
	}
	return out
}

func collectInventoryPayload(prevHash string) (map[string]interface{}, string) {
	hostname, _ := os.Hostname()
	osName, osVer, osArch := collectOSInfo()
	cpuModel := collectCPUModel()
	ramMB, _ := collectMemory()
	diskGB, _ := collectRootDisk()
	nets := collectNetworkInterfaces()

	hashSrc := fmt.Sprintf("%s|%s|%d|%d|%.0f", hostname, cpuModel, runtime.NumCPU(), ramMB, diskGB)
	sum := sha256.Sum256([]byte(hashSrc))
	hwHash := hex.EncodeToString(sum[:])

	inv := map[string]interface{}{
		"agent_version": AgentVersion,
		"collected_at":  time.Now().UTC(),
		"hostname":      hostname,
		"os":            osName,
		"os_version":    osVer,
		"os_arch":       osArch,
		"cpu": map[string]interface{}{
			"name":          cpuModel,
			"cores":         runtime.NumCPU(),
			"logical_cores": runtime.NumCPU(),
		},
		"total_ram_mb":  ramMB,
		"total_ram_gb":  float64(ramMB) / 1024.0,
		"disks": []map[string]interface{}{
			{"model": "Root Volume", "size_gb": diskGB, "media_type": "SSD"},
		},
		"network":       nets,
		"hardware_hash": hwHash,
		"prev_hash":     prevHash,
		"hash_changed":  prevHash != "" && prevHash != hwHash,
	}
	return inv, hwHash
}

func collectTelemetryPayload() map[string]interface{} {
	cpuPct := collectCPUPct()
	ramMB, ramPct := collectMemory()
	_, diskPct := collectRootDisk()
	return map[string]interface{}{
		"cpu_usage_pct": cpuPct,
		"ram_usage_pct": ramPct,
		"ram_total_mb":  ramMB,
		"disk_usage_pct": diskPct,
		"uptime_hours":  collectUptimeHours(),
		"current_user":  collectCurrentUser(),
		"agent_version": AgentVersion,
		"recorded_at":   time.Now().UTC(),
	}
}

func collectUnixListeningPorts() []int {
	portSet := map[int]struct{}{}
	if runtime.GOOS == "linux" {
		if raw, err := os.ReadFile("/proc/net/tcp"); err == nil {
			sc := bufio.NewScanner(strings.NewReader(string(raw)))
			sc.Scan() // header
			for sc.Scan() {
				fields := strings.Fields(sc.Text())
				if len(fields) < 4 || fields[3] != "0A" { // 0A = TCP_LISTEN
					continue
				}
				parts := strings.Split(fields[1], ":")
				if len(parts) != 2 || strings.HasSuffix(parts[0], "7F") { // skip 127.0.0.1
					continue
				}
				if p, err2 := strconv.ParseInt(parts[1], 16, 32); err2 == nil && p > 0 && p < 49152 {
					portSet[int(p)] = struct{}{}
				}
			}
		}
	} else {
		out, err := execBounded(4*time.Second, "lsof", "-nP", "-iTCP", "-sTCP:LISTEN")
		if err == nil {
			for _, line := range strings.Split(out, "\n") {
				if !strings.Contains(line, "*:") {
					continue
				}
				idx := strings.LastIndex(line, "*:")
				rest := strings.Fields(line[idx+2:])
				if len(rest) > 0 {
					if p, err2 := strconv.Atoi(rest[0]); err2 == nil && p > 0 && p < 49152 {
						portSet[p] = struct{}{}
					}
				}
			}
		}
	}
	ports := make([]int, 0, len(portSet))
	for p := range portSet {
		ports = append(ports, p)
	}
	sort.Ints(ports)
	if len(ports) > 40 {
		ports = ports[:40]
	}
	return ports
}

func collectUnixSecurityPosture() map[string]interface{} {
	fwEnabled := false
	encEnabled := false
	encStatus := "Desativado"
	avName := "Nativo OS"
	avEnabled := false
	var risks []string

	if runtime.GOOS == "darwin" {
		if out, err := execBounded(3*time.Second, "fdesetup", "status"); err == nil && strings.Contains(out, "FileVault is On") {
			encEnabled = true
			encStatus = "FileVault Ativo"
		} else {
			encStatus = "FileVault Desativado"
		}
		if out, err := execBounded(3*time.Second, "/usr/libexec/ApplicationFirewall/socketfilterfw", "--getglobalstate"); err == nil && strings.Contains(strings.ToLower(out), "enabled") {
			fwEnabled = true
		}
		avName = "macOS XProtect"
		avEnabled = true
	} else {
		// Firewall: UFW ou firewalld
		if out, err := execBounded(3*time.Second, "ufw", "status"); err == nil && strings.Contains(strings.ToLower(out), "status: active") {
			fwEnabled = true
		} else if out, err := execBounded(3*time.Second, "firewall-cmd", "--state"); err == nil && strings.Contains(strings.ToLower(out), "running") {
			fwEnabled = true
		}
		// Criptografia: LUKS / dm-crypt
		if out, err := execBounded(3*time.Second, "lsblk", "-o", "TYPE"); err == nil && strings.Contains(out, "crypt") {
			encEnabled = true
			encStatus = "LUKS/dm-crypt Ativo"
		} else {
			encStatus = "LUKS Desativado"
		}
		// AV / MAC: ClamAV / AppArmor / SELinux
		if _, err := exec.LookPath("clamd"); err == nil {
			avName = "ClamAV"
			avEnabled = true
		} else if out, err := execBounded(2*time.Second, "getenforce"); err == nil && strings.EqualFold(out, "Enforcing") {
			avName = "SELinux (Enforcing)"
			avEnabled = true
		} else if raw, err := os.ReadFile("/sys/module/apparmor/parameters/enabled"); err == nil && strings.TrimSpace(string(raw)) == "Y" {
			avName = "AppArmor Ativo"
			avEnabled = true
		} else {
			avName = "Sem AV/MAC ativo"
		}
	}

	ports := collectUnixListeningPorts()
	score := 15 // baseline UAC/sudo + NLA
	if avEnabled {
		score += 25
	} else {
		risks = append(risks, "Proteção AV/AppArmor/SELinux inativa")
	}
	if fwEnabled {
		score += 25
	} else {
		risks = append(risks, "Firewall (UFW/firewalld/PF) desativado")
	}
	if encEnabled {
		score += 20
	} else {
		risks = append(risks, "Criptografia de disco (LUKS/FileVault) desativada")
	}
	netPts := 15
	for _, p := range ports {
		if p == 21 || p == 23 || p == 5900 {
			netPts -= 8
			risks = append(risks, fmt.Sprintf("Porta crítica exposta: %d", p))
		}
	}
	if netPts < 0 {
		netPts = 0
	}
	score += netPts
	if score > 100 {
		score = 100
	}

	return map[string]interface{}{
		"collected_at":         time.Now().UTC(),
		"score":                score,
		"bitlocker_enabled":    encEnabled,
		"bitlocker_status":     encStatus,
		"antivirus_name":       avName,
		"antivirus_enabled":    avEnabled,
		"antivirus_up_to_date": avEnabled,
		"firewall_domain":      fwEnabled,
		"firewall_private":     fwEnabled,
		"firewall_public":      fwEnabled,
		"uac_enabled":          true,
		"rdp_nla_enabled":      true,
		"open_ports":           ports,
		"risk_flags":           risks,
	}
}
