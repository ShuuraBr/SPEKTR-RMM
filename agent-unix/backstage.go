package main

import (
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"time"
)

const (
	maxUnixFileBytes = 10 * 1024 * 1024 // 10 MB
	maxUnixDirItems  = 500
)

var validUnixSvcName = regexp.MustCompile(`^[A-Za-z0-9_.@\-]{1,128}$`)

func validateUnixPath(raw string) (string, error) {
	p := strings.TrimSpace(raw)
	if p == "" {
		return "/", nil
	}
	if strings.ContainsRune(p, 0) {
		return "", fmt.Errorf("caractere nulo não permitido")
	}
	for _, seg := range strings.Split(p, "/") {
		if seg == ".." {
			return "", fmt.Errorf("path traversal ('..') não permitido")
		}
	}
	cleaned := filepath.Clean(p)
	if !strings.HasPrefix(cleaned, "/") {
		cleaned = "/" + cleaned
	}
	return cleaned, nil
}

func isProtectedUnixDeletePath(cleaned string) bool {
	p := strings.TrimRight(cleaned, "/")
	if p == "" {
		return true // "/"
	}
	protected := []string{
		"/bin", "/boot", "/dev", "/etc", "/home", "/lib", "/lib64",
		"/opt", "/proc", "/root", "/sbin", "/sys", "/usr", "/var",
		"/System", "/Library", "/Applications", "/Users", "/etc/spektr",
	}
	for _, pr := range protected {
		if p == pr {
			return true
		}
	}
	return false
}

func sanitizeUnixFilename(name string) string {
	n := strings.TrimSpace(name)
	if n == "" || strings.Contains(n, "/") || strings.Contains(n, `\`) || strings.Contains(n, "..") || strings.ContainsRune(n, 0) {
		return ""
	}
	return filepath.Base(n)
}

func unixFSList(rawPath string) map[string]interface{} {
	if strings.TrimSpace(rawPath) == "" {
		rawPath = "/"
	}
	cleaned, err := validateUnixPath(rawPath)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	entries, err := os.ReadDir(cleaned)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	type item struct {
		Name    string `json:"name"`
		Path    string `json:"path"`
		IsDir   bool   `json:"is_dir"`
		Size    int64  `json:"size"`
		ModTime string `json:"mod_time"`
	}
	items := make([]item, 0, len(entries))
	for _, de := range entries {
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
	if len(items) > maxUnixDirItems {
		items = items[:maxUnixDirItems]
	}
	parent := filepath.Dir(cleaned)
	if parent == cleaned {
		parent = ""
	}
	return map[string]interface{}{
		"ok":      true,
		"path":    cleaned,
		"parent":  parent,
		"entries": items,
	}
}

func unixFSDownload(rawPath string) map[string]interface{} {
	cleaned, err := validateUnixPath(rawPath)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	info, err := os.Stat(cleaned)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	if info.IsDir() {
		return map[string]interface{}{"ok": false, "error": "não é possível baixar um diretório"}
	}
	if info.Size() > maxUnixFileBytes {
		return map[string]interface{}{"ok": false, "error": "arquivo excede 10 MB"}
	}
	data, err := os.ReadFile(cleaned)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	return map[string]interface{}{
		"ok":             true,
		"filename":       filepath.Base(cleaned),
		"size":           len(data),
		"content_base64": base64.StdEncoding.EncodeToString(data),
	}
}

func unixFSUpload(rawDir, filename, b64 string) map[string]interface{} {
	dir, err := validateUnixPath(rawDir)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	safe := sanitizeUnixFilename(filename)
	if safe == "" {
		return map[string]interface{}{"ok": false, "error": "nome de arquivo inválido"}
	}
	raw, err := base64.StdEncoding.DecodeString(b64)
	if err != nil || len(raw) > maxUnixFileBytes {
		return map[string]interface{}{"ok": false, "error": "conteúdo inválido ou > 10 MB"}
	}
	dest := filepath.Join(dir, safe)
	if err := os.WriteFile(dest, raw, 0644); err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	return map[string]interface{}{"ok": true, "path": dest, "size": len(raw)}
}

func unixFSMkdir(rawPath string) map[string]interface{} {
	cleaned, err := validateUnixPath(rawPath)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	if err := os.MkdirAll(cleaned, 0755); err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	return map[string]interface{}{"ok": true, "path": cleaned}
}

func unixFSDelete(rawPath string) map[string]interface{} {
	cleaned, err := validateUnixPath(rawPath)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	if isProtectedUnixDeletePath(cleaned) {
		return map[string]interface{}{"ok": false, "error": "remoção bloqueada: diretório crítico do sistema"}
	}
	if err := os.Remove(cleaned); err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	return map[string]interface{}{"ok": true, "path": cleaned}
}

func unixServicesList() map[string]interface{} {
	type svcInfo struct {
		Name        string `json:"name"`
		DisplayName string `json:"display_name"`
		Status      string `json:"status"`
		StartType   string `json:"start_type"`
		BinaryPath  string `json:"binary_path"`
	}
	var out []svcInfo
	if runtime.GOOS == "linux" {
		raw, err := execBounded(8*time.Second, "systemctl", "list-units", "--type=service", "--all", "--no-pager", "--no-legend", "--plain")
		if err != nil {
			return map[string]interface{}{"ok": false, "error": err.Error()}
		}
		for _, line := range strings.Split(raw, "\n") {
			fields := strings.Fields(line)
			if len(fields) < 4 {
				continue
			}
			st := "stopped"
			if fields[3] == "running" {
				st = "running"
			}
			desc := strings.Join(fields[4:], " ")
			out = append(out, svcInfo{
				Name:        strings.TrimSuffix(fields[0], ".service"),
				DisplayName: desc,
				Status:      st,
				StartType:   fields[1],
			})
		}
	} else {
		raw, err := execBounded(8*time.Second, "launchctl", "list")
		if err != nil {
			return map[string]interface{}{"ok": false, "error": err.Error()}
		}
		lines := strings.Split(raw, "\n")
		for i, line := range lines {
			if i == 0 {
				continue
			}
			fields := strings.Fields(line)
			if len(fields) < 3 {
				continue
			}
			st := "stopped"
			if fields[0] != "-" {
				st = "running"
			}
			out = append(out, svcInfo{
				Name:        fields[2],
				DisplayName: fields[2],
				Status:      st,
				StartType:   "launchd",
			})
		}
	}
	return map[string]interface{}{"ok": true, "services": out}
}

func unixServiceControl(name, action string) map[string]interface{} {
	name = strings.TrimSpace(name)
	action = strings.ToLower(strings.TrimSpace(action))
	if !validUnixSvcName.MatchString(name) {
		return map[string]interface{}{"ok": false, "error": "nome de serviço inválido"}
	}
	if action == "stop" && strings.Contains(strings.ToLower(name), "spektr") {
		return map[string]interface{}{"ok": false, "error": "parar spektr-agent via Backstage é bloqueado (use Reiniciar)"}
	}
	if runtime.GOOS == "linux" {
		if action != "start" && action != "stop" && action != "restart" {
			return map[string]interface{}{"ok": false, "error": "ação inválida"}
		}
		if out, err := execBounded(15*time.Second, "systemctl", action, name); err != nil {
			return map[string]interface{}{"ok": false, "error": fmt.Sprintf("%v: %s", err, out)}
		}
		st, _ := execBounded(3*time.Second, "systemctl", "is-active", name)
		status := "stopped"
		if st == "active" {
			status = "running"
		}
		return map[string]interface{}{"ok": true, "name": name, "status": status}
	}
	return map[string]interface{}{"ok": false, "error": "controle launchd requer caminho plist (use Terminal remoto)"}
}
