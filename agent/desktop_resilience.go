package main

import (
	"context"
	"log"
	"os/exec"
	"strings"
	"sync"
	"time"
)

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

