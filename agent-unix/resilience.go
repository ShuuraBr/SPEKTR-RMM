package main

import (
	"context"
	"log"
	"runtime"
	"strings"
	"time"
)

type UnixResilienceRule struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	ServiceName string `json:"service_name"`
	AutoRestart any    `json:"auto_restart"`
}

func isAutoRestartEnabled(v any) bool {
	switch x := v.(type) {
	case bool:
		return x
	case float64:
		return x != 0
	case int:
		return x != 0
	case string:
		s := strings.ToLower(strings.TrimSpace(x))
		return s == "1" || s == "true"
	default:
		return false
	}
}

func isSafeKillPID(pid int) bool {
	return pid > 1
}

func isUnixServiceActive(name string) bool {
	name = strings.TrimSpace(name)
	if !validUnixSvcName.MatchString(name) {
		return true
	}
	if runtime.GOOS == "linux" {
		out, err := execBounded(5*time.Second, "systemctl", "is-active", name)
		return err == nil && strings.TrimSpace(out) == "active"
	}
	out, err := execBounded(5*time.Second, "launchctl", "list", name)
	return err == nil && strings.Contains(out, `"PID"`)
}

func (a *UnixAgent) setResilienceRules(rules []UnixResilienceRule) {
	a.resMu.Lock()
	a.resilienceRules = rules
	a.resMu.Unlock()
	log.Printf("[RESILIENCE] Atualizadas %d regra(s) de monitoramento de serviço", len(rules))
}

func (a *UnixAgent) resilienceLoop(ctx context.Context) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			a.resMu.RLock()
			rules := append([]UnixResilienceRule(nil), a.resilienceRules...)
			a.resMu.RUnlock()

			for _, r := range rules {
				if !validUnixSvcName.MatchString(strings.TrimSpace(r.ServiceName)) {
					continue
				}
				if isUnixServiceActive(r.ServiceName) {
					continue
				}
				if isAutoRestartEnabled(r.AutoRestart) {
					res := unixServiceControl(r.ServiceName, "restart")
					ev := "restart_failed"
					if ok, _ := res["ok"].(bool); ok {
						ev = "restarted"
					}
					a.send(map[string]interface{}{
						"type": "resilience_event",
						"payload": map[string]interface{}{
							"service": r.ServiceName,
							"name":    r.Name,
							"event":   ev,
						},
					})
				} else {
					a.send(map[string]interface{}{
						"type": "resilience_event",
						"payload": map[string]interface{}{
							"service": r.ServiceName,
							"name":    r.Name,
							"event":   "stopped",
						},
					})
				}
			}
		}
	}
}
