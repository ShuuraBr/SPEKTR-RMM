package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"
)

var validWingetIDRegex = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._+-]{1,120}$`)

// ThirdPartyApp representa um software de terceiros com atualização disponível via Winget.
type ThirdPartyApp struct {
	PackageID        string `json:"package_id"`
	Name             string `json:"name"`
	InstalledVersion string `json:"installed_version"`
	AvailableVersion string `json:"available_version"`
	Source           string `json:"source"`
}

func isValidWingetID(id string) bool {
	return validWingetIDRegex.MatchString(strings.TrimSpace(id))
}

// resolveWingetPath localiza winget.exe mesmo rodando sob conta NT AUTHORITY\SYSTEM,
// onde %LOCALAPPDATA%\Microsoft\WindowsApps não está no PATH padrão.
func resolveWingetPath() string {
	if p, err := exec.LookPath("winget.exe"); err == nil && p != "" {
		return p
	}
	if p, err := exec.LookPath("winget"); err == nil && p != "" {
		return p
	}
	matches, _ := filepath.Glob(`C:\Program Files\WindowsApps\Microsoft.DesktopAppInstaller_*_x64__8wekyb3d8bbwe\winget.exe`)
	if len(matches) == 0 {
		matches, _ = filepath.Glob(`C:\Program Files\WindowsApps\Microsoft.DesktopAppInstaller_*\winget.exe`)
	}
	if len(matches) > 0 {
		sort.Strings(matches)
		return matches[len(matches)-1]
	}
	if localAppData := os.Getenv("LOCALAPPDATA"); localAppData != "" {
		candidate := filepath.Join(localAppData, `Microsoft\WindowsApps\winget.exe`)
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}
	}
	return ""
}

func runWingetCmd(timeout time.Duration, wingetPath string, args ...string) (string, int) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, wingetPath, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: 0x08000000, // CREATE_NO_WINDOW
	}
	outBytes, err := cmd.CombinedOutput()
	exitCode := 0
	if ctx.Err() == context.DeadlineExceeded {
		return "Timeout executando winget", -1
	}
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			exitCode = exitErr.ExitCode()
		} else {
			exitCode = 1
		}
	}
	out := strings.TrimPrefix(decodeWindows(outBytes), "\xef\xbb\xbf")
	return out, exitCode
}

func isWingetAlreadyUpToDate(exitCode int, output string) bool {
	// 0x8A15002B (-1978335189) = UPDATE_NOT_APPLICABLE / already installed & latest
	// 0x8A150061 (-1978335135) = no applicable upgrade found
	if exitCode == -1978335189 || exitCode == 2316632107 {
		return true
	}
	low := strings.ToLower(output)
	return strings.Contains(low, "already installed") ||
		strings.Contains(low, "já instalado") ||
		strings.Contains(low, "no applicable update") ||
		strings.Contains(low, "nenhuma atualização aplicável") ||
		strings.Contains(low, "no available upgrade")
}

func truncateOutput(s string, maxLen int) string {
	s = strings.TrimSpace(s)
	if len(s) <= maxLen {
		return s
	}
	return s[len(s)-maxLen:]
}

// handleWingetDeploy instala um aplicativo corporativo via Winget com 1 clique.
func (a *Agent) handleWingetDeploy(jobID, name, packageID, extraArgs string) {
	pkg := strings.TrimSpace(packageID)
	if !isValidWingetID(pkg) {
		a.send(map[string]interface{}{
			"type": "deploy_result",
			"payload": map[string]interface{}{
				"job_id":    jobID,
				"status":    "error",
				"exit_code": 1,
				"error_msg": "ID de pacote Winget inválido",
			},
		})
		return
	}

	wingetPath := resolveWingetPath()
	if wingetPath == "" {
		a.send(map[string]interface{}{
			"type": "deploy_result",
			"payload": map[string]interface{}{
				"job_id":    jobID,
				"status":    "error",
				"exit_code": 1,
				"error_msg": "Winget (App Installer) não encontrado nesta máquina Windows",
			},
		})
		return
	}

	a.send(map[string]interface{}{
		"type":    "deploy_progress",
		"payload": map[string]interface{}{"job_id": jobID, "status": "installing"},
	})
	log.Printf("[WINGET] Instalando %s (%s) job=%s", name, pkg, jobID)

	baseArgs := []string{
		"install", "--id", pkg, "--exact", "--silent",
		"--accept-package-agreements", "--accept-source-agreements",
		"--disable-interactivity",
	}
	// Primeiro tenta escopo machine (ideal para SYSTEM/todos os usuários)
	argsMachine := append(append([]string{}, baseArgs...), "--scope", "machine")
	if strings.TrimSpace(extraArgs) != "" {
		argsMachine = append(argsMachine, "--override", strings.TrimSpace(extraArgs))
	}
	out, exitCode := runWingetCmd(15*time.Minute, wingetPath, argsMachine...)

	// Se o pacote não suportar --scope machine, tenta fallback sem --scope
	if exitCode != 0 && exitCode != 3010 && !isWingetAlreadyUpToDate(exitCode, out) {
		low := strings.ToLower(out)
		if strings.Contains(low, "applicable installer") || strings.Contains(low, "scope") || exitCode == -1978335216 {
			fallbackArgs := append([]string{}, baseArgs...)
			if strings.TrimSpace(extraArgs) != "" {
				fallbackArgs = append(fallbackArgs, "--override", strings.TrimSpace(extraArgs))
			}
			out, exitCode = runWingetCmd(15*time.Minute, wingetPath, fallbackArgs...)
		}
	}

	status := "success"
	errMsg := ""
	if exitCode != 0 && exitCode != 3010 && !isWingetAlreadyUpToDate(exitCode, out) {
		status = "error"
		errMsg = fmt.Sprintf("winget exit %d: %s", exitCode, truncateOutput(out, 300))
	}

	log.Printf("[WINGET] Deploy %s (%s) concluído: status=%s exit=%d", name, pkg, status, exitCode)
	a.send(map[string]interface{}{
		"type": "deploy_result",
		"payload": map[string]interface{}{
			"job_id":    jobID,
			"status":    status,
			"exit_code": exitCode,
			"error_msg": errMsg,
		},
	})
	if status == "success" {
		go func() {
			time.Sleep(3 * time.Second)
			a.scanThirdPartyPatches()
		}()
	}
}

// parseWingetUpgradeOutput faz o parsing resiliente da tabela de `winget upgrade`
// (compatível com Windows em PT-BR e EN-US, ignorando spinners de progresso).
func parseWingetUpgradeOutput(raw string) []ThirdPartyApp {
	raw = strings.ReplaceAll(raw, "\r\n", "\n")
	lines := strings.Split(raw, "\n")

	headerIdx := -1
	sepIdx := -1
	for i, rawLine := range lines {
		// Quando há spinners usando \r, pegar apenas o trecho após o último \r
		line := rawLine
		if cr := strings.LastIndex(line, "\r"); cr >= 0 {
			line = line[cr+1:]
		}
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "-----") {
			sepIdx = i
			if i > 0 {
				headerIdx = i - 1
			}
			break
		}
	}
	if sepIdx < 0 || headerIdx < 0 {
		return []ThirdPartyApp{}
	}

	headerLine := lines[headerIdx]
	if cr := strings.LastIndex(headerLine, "\r"); cr >= 0 {
		headerLine = headerLine[cr+1:]
	}

	// Descobrir offsets em runas (caracteres visuais) a partir do cabeçalho (PT-BR ou EN-US)
	findCol := func(candidates ...string) int {
		for _, c := range candidates {
			if idx := strings.Index(headerLine, c); idx >= 0 {
				return utf8.RuneCountInString(headerLine[:idx])
			}
		}
		return -1
	}

	colId := findCol("Id", "ID")
	colVer := findCol("Version", "Versão", "Versao")
	colAvail := findCol("Available", "Disponível", "Disponivel")
	colSrc := findCol("Source", "Origem")

	var apps []ThirdPartyApp
	seen := make(map[string]bool)

	for i := sepIdx + 1; i < len(lines); i++ {
		line := lines[i]
		if cr := strings.LastIndex(line, "\r"); cr >= 0 {
			line = line[cr+1:]
		}
		trimmed := strings.TrimSpace(line)
		if trimmed == "" ||
			strings.Contains(trimmed, "upgrades available") ||
			strings.Contains(trimmed, "atualizações disponíveis") ||
			strings.Contains(trimmed, "atualizacao disponivel") ||
			strings.Contains(trimmed, "atualização disponível") ||
			strings.Contains(trimmed, "package(s) have version numbers") ||
			strings.Contains(trimmed, "pacote(s) têm números de versão") {
			continue
		}

		var name, id, installed, avail, source string

		// Parsing por colunas quando o cabeçalho foi detectado corretamente
		if colId > 0 && colVer > colId && colAvail > colVer {
			runes := []rune(line)
			sliceCol := func(start, end int) string {
				if start < 0 || start >= len(runes) {
					return ""
				}
				if end < 0 || end > len(runes) {
					end = len(runes)
				}
				if end <= start {
					return ""
				}
				return strings.TrimSpace(string(runes[start:end]))
			}
			name = sliceCol(0, colId)
			id = sliceCol(colId, colVer)
			installed = sliceCol(colVer, colAvail)
			if colSrc > colAvail {
				avail = sliceCol(colAvail, colSrc)
				source = sliceCol(colSrc, len(runes))
			} else {
				avail = sliceCol(colAvail, len(runes))
				source = "winget"
			}
		}

		// Fallback por tokens de direita para esquerda quando nomes com unicode deslocam colunas
		if !isValidWingetID(id) || avail == "" {
			fields := strings.Fields(trimmed)
			if len(fields) >= 4 {
				last := fields[len(fields)-1]
				if strings.EqualFold(last, "winget") || strings.EqualFold(last, "msstore") {
					source = last
					fields = fields[:len(fields)-1]
				} else {
					source = "winget"
				}
				if len(fields) >= 4 {
					avail = fields[len(fields)-1]
					installed = fields[len(fields)-2]
					id = fields[len(fields)-3]
					name = strings.Join(fields[:len(fields)-3], " ")
				}
			}
		}

		id = strings.TrimSpace(id)
		avail = strings.TrimSpace(avail)
		if !isValidWingetID(id) || avail == "" || strings.EqualFold(avail, "Unknown") || seen[id] {
			continue
		}
		// Evitar pacotes ARP genéricos que o winget não consegue atualizar
		if strings.HasPrefix(id, "ARP\\") {
			continue
		}
		seen[id] = true
		if source == "" {
			source = "winget"
		}
		if name == "" {
			name = id
		}
		apps = append(apps, ThirdPartyApp{
			PackageID:        id,
			Name:             name,
			InstalledVersion: strings.TrimSpace(installed),
			AvailableVersion: avail,
			Source:           source,
		})
	}
	return apps
}

// scanThirdPartyPatches varre softwares de terceiros desatualizados via Winget e reporta ao backend.
func (a *Agent) scanThirdPartyPatches() {
	wingetPath := resolveWingetPath()
	if wingetPath == "" {
		log.Printf("[WINGET] winget.exe não localizado — pulando varredura de apps 3rd-party")
		return
	}
	out, _ := runWingetCmd(2*time.Minute, wingetPath, "upgrade", "--accept-source-agreements", "--disable-interactivity")
	apps := parseWingetUpgradeOutput(out)
	log.Printf("[WINGET] Scan concluído: %d app(s) de terceiros com atualização disponível", len(apps))
	a.send(map[string]interface{}{
		"type":    "third_party_patch_inventory",
		"payload": map[string]interface{}{"apps": apps},
	})
}

// handleWingetUpgrade atualiza silenciosamente os pacotes solicitados (ou todos com "*").
func (a *Agent) handleWingetUpgrade(jobID string, packageIDs []string) {
	wingetPath := resolveWingetPath()
	if wingetPath == "" {
		for _, pkg := range packageIDs {
			a.send(map[string]interface{}{
				"type": "third_party_patch_result",
				"payload": map[string]interface{}{
					"job_id":     jobID,
					"package_id": pkg,
					"status":     "error",
					"exit_code":  1,
					"output":     "Winget (App Installer) não encontrado nesta máquina Windows",
				},
			})
		}
		return
	}

	for _, rawPkg := range packageIDs {
		pkg := strings.TrimSpace(rawPkg)
		var out string
		var exitCode int

		if pkg == "*" {
			log.Printf("[WINGET] Executando atualização geral (--all) job=%s", jobID)
			out, exitCode = runWingetCmd(
				25*time.Minute,
				wingetPath,
				"upgrade", "--all", "--silent",
				"--accept-package-agreements", "--accept-source-agreements",
				"--disable-interactivity",
			)
		} else {
			if !isValidWingetID(pkg) {
				a.send(map[string]interface{}{
					"type": "third_party_patch_result",
					"payload": map[string]interface{}{
						"job_id":     jobID,
						"package_id": pkg,
						"status":     "error",
						"exit_code":  1,
						"output":     "ID de pacote Winget inválido",
					},
				})
				continue
			}
			log.Printf("[WINGET] Atualizando pacote %s job=%s", pkg, jobID)
			out, exitCode = runWingetCmd(
				15*time.Minute,
				wingetPath,
				"upgrade", "--id", pkg, "--exact", "--silent",
				"--accept-package-agreements", "--accept-source-agreements",
				"--disable-interactivity",
			)
		}

		status := "success"
		if exitCode != 0 && exitCode != 3010 && !isWingetAlreadyUpToDate(exitCode, out) {
			status = "error"
		}
		a.send(map[string]interface{}{
			"type": "third_party_patch_result",
			"payload": map[string]interface{}{
				"job_id":     jobID,
				"package_id": pkg,
				"status":     status,
				"exit_code":  exitCode,
				"output":     truncateOutput(out, 4000),
			},
		})
	}

	time.Sleep(3 * time.Second)
	a.scanThirdPartyPatches()
}
