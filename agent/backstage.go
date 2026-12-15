package main

import (
	"encoding/base64"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"golang.org/x/sys/windows/registry"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
)

const (
	maxBackstageFileBytes = 10 * 1024 * 1024 // 10 MB
	maxBackstageDirItems  = 500
)

var (
	validServiceNameRegex = regexp.MustCompile(`^[A-Za-z0-9_.\- ]{1,128}$`)
)

// validateBackstagePath valida caminhos Windows bloqueando path traversal, NUL e NTFS ADS.
func validateBackstagePath(raw string) (string, error) {
	p := strings.TrimSpace(raw)
	if p == "" {
		return "", fmt.Errorf("caminho vazio")
	}
	if strings.ContainsRune(p, 0) {
		return "", fmt.Errorf("caractere nulo não permitido")
	}
	// Bloqueia NTFS Alternate Data Streams (dois-pontos fora da letra do drive C:)
	if len(p) >= 2 && p[1] == ':' {
		if strings.Contains(p[2:], ":") {
			return "", fmt.Errorf("NTFS Alternate Data Stream não permitido")
		}
	} else if strings.Contains(p, ":") {
		return "", fmt.Errorf("caminho inválido")
	}
	// Bloqueia traversal explícito
	norm := strings.ReplaceAll(p, "/", "\\")
	for _, seg := range strings.Split(norm, "\\") {
		if seg == ".." {
			return "", fmt.Errorf("path traversal ('..') não permitido")
		}
	}
	cleaned := filepath.Clean(norm)
	if len(cleaned) == 2 && cleaned[1] == ':' {
		cleaned += `\`
	}
	return cleaned, nil
}

// isProtectedDeletePath impede remoção acidental de pastas críticas do sistema operacional ou do próprio agente.
func isProtectedDeletePath(cleaned string) bool {
	lower := strings.ToLower(strings.TrimRight(cleaned, `\`))
	if len(lower) <= 2 && strings.HasSuffix(lower, ":") {
		return true // Raiz de drive (C:\, D:\)
	}
	protected := []string{
		`c:\windows`,
		`c:\windows\system32`,
		`c:\windows\syswow64`,
		`c:\program files`,
		`c:\program files (x86)`,
		`c:\programdata`,
		`c:\users`,
		`c:\program files\spektr`,
	}
	for _, p := range protected {
		if lower == p {
			return true
		}
	}
	return false
}

func listLogicalDrives() []map[string]interface{} {
	var drives []map[string]interface{}
	mask, _, _ := procGetLogicalDrives.Call()
	for i := 0; i < 26; i++ {
		if mask&(1<<uint(i)) != 0 {
			letter := string(rune('A' + i))
			root := letter + `:\`
			drives = append(drives, map[string]interface{}{
				"name":     letter + ":",
				"path":     root,
				"is_dir":   true,
				"is_drive": true,
				"size":     int64(0),
				"mod_time": "",
			})
		}
	}
	return drives
}

func backstageFSList(rawPath string) map[string]interface{} {
	trimmed := strings.TrimSpace(rawPath)
	if trimmed == "" {
		return map[string]interface{}{
			"ok":      true,
			"path":    "",
			"parent":  "",
			"entries": listLogicalDrives(),
		}
	}
	cleaned, err := validateBackstagePath(trimmed)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	dirEntries, err := os.ReadDir(cleaned)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": fmt.Sprintf("erro ao listar pasta: %v", err)}
	}
	type item struct {
		Name    string `json:"name"`
		Path    string `json:"path"`
		IsDir   bool   `json:"is_dir"`
		Size    int64  `json:"size"`
		ModTime string `json:"mod_time"`
	}
	items := make([]item, 0, len(dirEntries))
	truncated := false
	for _, de := range dirEntries {
		info, ierr := de.Info()
		var sz int64
		var mt string
		if ierr == nil && info != nil {
			sz = info.Size()
			mt = info.ModTime().Format(time.RFC3339)
		}
		items = append(items, item{
			Name:    de.Name(),
			Path:    filepath.Join(cleaned, de.Name()),
			IsDir:   de.IsDir(),
			Size:    sz,
			ModTime: mt,
		})
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].IsDir != items[j].IsDir {
			return items[i].IsDir
		}
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})
	if len(items) > maxBackstageDirItems {
		items = items[:maxBackstageDirItems]
		truncated = true
	}

	parent := filepath.Dir(strings.TrimRight(cleaned, `\`))
	if parent == cleaned || parent == "." || len(strings.TrimRight(cleaned, `\`)) <= 2 {
		parent = ""
	}
	return map[string]interface{}{
		"ok":        true,
		"path":      cleaned,
		"parent":    parent,
		"truncated": truncated,
		"entries":   items,
	}
}

func backstageFSDownload(rawPath string) map[string]interface{} {
	cleaned, err := validateBackstagePath(rawPath)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	info, err := os.Stat(cleaned)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": fmt.Sprintf("arquivo não encontrado: %v", err)}
	}
	if info.IsDir() {
		return map[string]interface{}{"ok": false, "error": "não é possível baixar um diretório diretamente"}
	}
	if info.Size() > maxBackstageFileBytes {
		return map[string]interface{}{"ok": false, "error": "arquivo excede o limite de 10 MB"}
	}
	data, err := os.ReadFile(cleaned)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": fmt.Sprintf("erro ao ler arquivo: %v", err)}
	}
	return map[string]interface{}{
		"ok":             true,
		"filename":       filepath.Base(cleaned),
		"size":           len(data),
		"content_base64": base64.StdEncoding.EncodeToString(data),
	}
}

func backstageFSUpload(rawDir, filename, contentB64 string) map[string]interface{} {
	dir, err := validateBackstagePath(rawDir)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	safeName := sanitizeRDPFilename(filename)
	if safeName == "" {
		return map[string]interface{}{"ok": false, "error": "nome de arquivo inválido"}
	}
	raw, err := base64.StdEncoding.DecodeString(contentB64)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": "base64 inválido"}
	}
	if len(raw) > maxBackstageFileBytes {
		return map[string]interface{}{"ok": false, "error": "arquivo excede 10 MB"}
	}
	dest := filepath.Join(dir, safeName)
	if err := os.WriteFile(dest, raw, 0644); err != nil {
		return map[string]interface{}{"ok": false, "error": fmt.Sprintf("falha ao gravar: %v", err)}
	}
	return map[string]interface{}{"ok": true, "path": dest, "size": len(raw)}
}

func backstageFSMkdir(rawPath string) map[string]interface{} {
	cleaned, err := validateBackstagePath(rawPath)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	if err := os.MkdirAll(cleaned, 0755); err != nil {
		return map[string]interface{}{"ok": false, "error": fmt.Sprintf("falha ao criar pasta: %v", err)}
	}
	return map[string]interface{}{"ok": true, "path": cleaned}
}

func backstageFSDelete(rawPath string) map[string]interface{} {
	cleaned, err := validateBackstagePath(rawPath)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	if isProtectedDeletePath(cleaned) {
		return map[string]interface{}{"ok": false, "error": "remoção bloqueada: pasta crítica do sistema"}
	}
	if err := os.Remove(cleaned); err != nil {
		return map[string]interface{}{"ok": false, "error": fmt.Sprintf("falha ao remover (pastas devem estar vazias): %v", err)}
	}
	return map[string]interface{}{"ok": true, "path": cleaned}
}

// ── Windows Services (Nativo via SCM API — zero PowerShell/sc.exe) ──────────

func svcStateLabel(st svc.State) string {
	switch st {
	case svc.Running:
		return "running"
	case svc.Stopped:
		return "stopped"
	case svc.Paused:
		return "paused"
	case svc.StartPending:
		return "start_pending"
	case svc.StopPending:
		return "stop_pending"
	default:
		return "unknown"
	}
}

func svcStartTypeLabel(st uint32) string {
	switch st {
	case mgr.StartAutomatic:
		return "auto"
	case mgr.StartManual:
		return "manual"
	case mgr.StartDisabled:
		return "disabled"
	default:
		return "other"
	}
}

func backstageServicesList() map[string]interface{} {
	m, err := mgr.Connect()
	if err != nil {
		return map[string]interface{}{"ok": false, "error": fmt.Sprintf("SCM Connect falhou: %v", err)}
	}
	defer m.Disconnect()

	names, err := m.ListServices()
	if err != nil {
		return map[string]interface{}{"ok": false, "error": fmt.Sprintf("ListServices falhou: %v", err)}
	}
	sort.Strings(names)

	type svcInfo struct {
		Name        string `json:"name"`
		DisplayName string `json:"display_name"`
		Status      string `json:"status"`
		StartType   string `json:"start_type"`
		BinaryPath  string `json:"binary_path"`
	}
	out := make([]svcInfo, 0, len(names))
	for _, name := range names {
		s, oerr := m.OpenService(name)
		if oerr != nil {
			continue
		}
		item := svcInfo{Name: name, DisplayName: name, Status: "unknown", StartType: "other"}
		if st, serr := s.Query(); serr == nil {
			item.Status = svcStateLabel(st.State)
		}
		if cfg, cerr := s.Config(); cerr == nil {
			if cfg.DisplayName != "" {
				item.DisplayName = cfg.DisplayName
			}
			item.StartType = svcStartTypeLabel(cfg.StartType)
			item.BinaryPath = cfg.BinaryPathName
		}
		s.Close()
		out = append(out, item)
	}
	return map[string]interface{}{"ok": true, "services": out}
}

func isValidServiceName(name string) bool {
	return validServiceNameRegex.MatchString(name)
}

func backstageServiceControl(name, action string) map[string]interface{} {
	name = strings.TrimSpace(name)
	action = strings.ToLower(strings.TrimSpace(action))
	if !isValidServiceName(name) {
		return map[string]interface{}{"ok": false, "error": "nome de serviço inválido"}
	}
	lowerName := strings.ToLower(name)
	if action == "stop" && (lowerName == "spektragent" || lowerName == "spektrwatchdog") {
		return map[string]interface{}{"ok": false, "error": "parar o próprio agente remoto via Backstage é bloqueado (use Reiniciar)"}
	}

	m, err := mgr.Connect()
	if err != nil {
		return map[string]interface{}{"ok": false, "error": fmt.Sprintf("SCM Connect falhou: %v", err)}
	}
	defer m.Disconnect()

	s, err := m.OpenService(name)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": fmt.Sprintf("serviço '%s' não encontrado: %v", name, err)}
	}
	defer s.Close()

	waitState := func(target svc.State, timeout time.Duration) string {
		deadline := time.Now().Add(timeout)
		for time.Now().Before(deadline) {
			if st, qerr := s.Query(); qerr == nil {
				if st.State == target {
					return svcStateLabel(st.State)
				}
			}
			time.Sleep(250 * time.Millisecond)
		}
		if st, qerr := s.Query(); qerr == nil {
			return svcStateLabel(st.State)
		}
		return "unknown"
	}

	switch action {
	case "start":
		if err := s.Start(); err != nil && !strings.Contains(strings.ToLower(err.Error()), "already running") {
			return map[string]interface{}{"ok": false, "error": fmt.Sprintf("falha ao iniciar: %v", err)}
		}
		return map[string]interface{}{"ok": true, "name": name, "status": waitState(svc.Running, 8*time.Second)}
	case "stop":
		if _, err := s.Control(svc.Stop); err != nil {
			return map[string]interface{}{"ok": false, "error": fmt.Sprintf("falha ao parar: %v", err)}
		}
		return map[string]interface{}{"ok": true, "name": name, "status": waitState(svc.Stopped, 8*time.Second)}
	case "restart":
		_, _ = s.Control(svc.Stop)
		_ = waitState(svc.Stopped, 8*time.Second)
		if err := s.Start(); err != nil {
			return map[string]interface{}{"ok": false, "error": fmt.Sprintf("falha ao reiniciar: %v", err)}
		}
		return map[string]interface{}{"ok": true, "name": name, "status": waitState(svc.Running, 8*time.Second)}
	default:
		return map[string]interface{}{"ok": false, "error": "ação inválida (use start, stop ou restart)"}
	}
}

// ── Windows Registry (Nativo via golang.org/x/sys/windows/registry) ─────────

func parseRegistryKey(fullKey string) (registry.Key, string, string, error) {
	k := strings.TrimSpace(strings.ReplaceAll(fullKey, "/", `\`))
	if k == "" {
		return 0, "", "", fmt.Errorf("caminho de registro vazio")
	}
	parts := strings.SplitN(k, `\`, 2)
	hiveStr := strings.ToUpper(parts[0])
	subPath := ""
	if len(parts) == 2 {
		subPath = strings.Trim(parts[1], `\`)
	}
	switch hiveStr {
	case "HKLM", "HKEY_LOCAL_MACHINE":
		return registry.LOCAL_MACHINE, "HKLM", subPath, nil
	case "HKCU", "HKEY_CURRENT_USER":
		return registry.CURRENT_USER, "HKCU", subPath, nil
	case "HKCR", "HKEY_CLASSES_ROOT":
		return registry.CLASSES_ROOT, "HKCR", subPath, nil
	case "HKU", "HKEY_USERS":
		return registry.USERS, "HKU", subPath, nil
	case "HKCC", "HKEY_CURRENT_CONFIG":
		return registry.CURRENT_CONFIG, "HKCC", subPath, nil
	default:
		return 0, "", "", fmt.Errorf("hive inválido '%s' (permitidos: HKLM, HKCU, HKCR, HKU, HKCC)", hiveStr)
	}
}

func backstageRegistryList(fullKey string) map[string]interface{} {
	hive, hiveName, subPath, err := parseRegistryKey(fullKey)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	var k registry.Key
	if subPath == "" {
		k = hive
	} else {
		k, err = registry.OpenKey(hive, subPath, registry.QUERY_VALUE|registry.ENUMERATE_SUB_KEYS)
		if err != nil {
			return map[string]interface{}{"ok": false, "error": fmt.Sprintf("erro ao abrir chave: %v", err)}
		}
		defer k.Close()
	}

	subkeys, _ := k.ReadSubKeyNames(maxBackstageDirItems)
	sort.Strings(subkeys)

	valNames, _ := k.ReadValueNames(maxBackstageDirItems)
	sort.Strings(valNames)

	type regVal struct {
		Name  string `json:"name"`
		Type  string `json:"type"`
		Value string `json:"value"`
	}
	values := make([]regVal, 0, len(valNames))
	for _, vn := range valNames {
		if sv, vt, verr := k.GetStringValue(vn); verr == nil {
			tName := "REG_SZ"
			if vt == registry.EXPAND_SZ {
				tName = "REG_EXPAND_SZ"
			}
			values = append(values, regVal{Name: vn, Type: tName, Value: sv})
			continue
		}
		if iv, vt, verr := k.GetIntegerValue(vn); verr == nil {
			tName := "REG_DWORD"
			if vt == registry.QWORD {
				tName = "REG_QWORD"
			}
			values = append(values, regVal{Name: vn, Type: tName, Value: strconv.FormatUint(iv, 10)})
			continue
		}
		if ms, _, verr := k.GetStringsValue(vn); verr == nil {
			values = append(values, regVal{Name: vn, Type: "REG_MULTI_SZ", Value: strings.Join(ms, " | ")})
			continue
		}
		if bv, _, verr := k.GetBinaryValue(vn); verr == nil {
			preview := bv
			if len(preview) > 32 {
				preview = preview[:32]
			}
			values = append(values, regVal{Name: vn, Type: "REG_BINARY", Value: fmt.Sprintf("%X (%d bytes)", preview, len(bv))})
		}
	}

	normalizedKey := hiveName
	if subPath != "" {
		normalizedKey += `\` + subPath
	}
	return map[string]interface{}{
		"ok":      true,
		"key":     normalizedKey,
		"subkeys": subkeys,
		"values":  values,
	}
}

func backstageRegistrySet(fullKey, valueName, valueType, valueData string) map[string]interface{} {
	hive, _, subPath, err := parseRegistryKey(fullKey)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	if subPath == "" {
		return map[string]interface{}{"ok": false, "error": "edição direta na raiz do hive não permitida"}
	}
	k, _, err := registry.CreateKey(hive, subPath, registry.SET_VALUE)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": fmt.Sprintf("erro ao abrir/criar chave para escrita: %v", err)}
	}
	defer k.Close()

	switch strings.ToUpper(strings.TrimSpace(valueType)) {
	case "REG_SZ", "STRING":
		err = k.SetStringValue(valueName, valueData)
	case "REG_EXPAND_SZ":
		err = k.SetExpandStringValue(valueName, valueData)
	case "REG_DWORD", "DWORD":
		n, perr := strconv.ParseUint(strings.TrimSpace(valueData), 0, 32)
		if perr != nil {
			return map[string]interface{}{"ok": false, "error": "valor REG_DWORD inválido"}
		}
		err = k.SetDWordValue(valueName, uint32(n))
	case "REG_QWORD", "QWORD":
		n, perr := strconv.ParseUint(strings.TrimSpace(valueData), 0, 64)
		if perr != nil {
			return map[string]interface{}{"ok": false, "error": "valor REG_QWORD inválido"}
		}
		err = k.SetQWordValue(valueName, n)
	default:
		return map[string]interface{}{"ok": false, "error": "tipo não suportado (use REG_SZ, REG_EXPAND_SZ, REG_DWORD ou REG_QWORD)"}
	}
	if err != nil {
		return map[string]interface{}{"ok": false, "error": fmt.Sprintf("falha ao gravar valor: %v", err)}
	}
	log.Printf("[BACKSTAGE] Registry atualizado: %s -> %s (%s)", fullKey, valueName, valueType)
	return map[string]interface{}{"ok": true, "key": fullKey, "name": valueName}
}

// handleBackstageRequest despacha requisições Backstage (FS, Services, Registry) e responde via request_id.
func (a *Agent) handleBackstageRequest(reqID, op string, payload map[string]interface{}) {
	str := func(k string) string {
		if v, ok := payload[k]; ok && v != nil {
			if s, ok2 := v.(string); ok2 {
				return s
			}
		}
		return ""
	}
	var res map[string]interface{}
	switch op {
	case "fs_list":
		res = backstageFSList(str("path"))
	case "fs_download":
		res = backstageFSDownload(str("path"))
	case "fs_upload":
		res = backstageFSUpload(str("dir"), str("filename"), str("content_base64"))
	case "fs_mkdir":
		res = backstageFSMkdir(str("path"))
	case "fs_delete":
		res = backstageFSDelete(str("path"))
	case "svc_list":
		res = backstageServicesList()
	case "svc_control":
		res = backstageServiceControl(str("name"), str("action"))
	case "reg_list":
		res = backstageRegistryList(str("key"))
	case "reg_set":
		res = backstageRegistrySet(str("key"), str("name"), str("type"), str("value"))
	default:
		res = map[string]interface{}{"ok": false, "error": "operação backstage desconhecida"}
	}
	res["request_id"] = reqID
	a.send(map[string]interface{}{
		"type":    "backstage_result",
		"payload": res,
	})
}
