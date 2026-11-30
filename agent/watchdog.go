// agent/watchdog.go
// Spektr RMM — Autonomous Watchdog Supervisor Service (High Availability)
package main

import (
	"context"
	"fmt"
	"log"
	"os/exec"
	"strings"
	"time"

	"golang.org/x/sys/windows/svc"
)

const (
	watchdogServiceName = "SpektrWatchdog"
	watchdogDisplayName = "Spektr RMM Watchdog Service"
)

type watchdogService struct{}

func (ws *watchdogService) Execute(args []string, r <-chan svc.ChangeRequest, s chan<- svc.Status) (bool, uint32) {
	s <- svc.Status{State: svc.StartPending}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	go runWatchdogLoop(ctx)

	s <- svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	for c := range r {
		switch c.Cmd {
		case svc.Stop, svc.Shutdown:
			s <- svc.Status{State: svc.StopPending}
			cancel()
			return false, 0
		}
	}
	return false, 0
}

func runWatchdogLoop(ctx context.Context) {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	log.Printf("[WATCHDOG] Cão-de-guarda iniciado. Supervisionando serviço %s a cada 30s.", serviceName)

	for {
		select {
		case <-ctx.Done():
			log.Printf("[WATCHDOG] Finalizando loop de supervisão.")
			return
		case <-ticker.C:
			checkAndRecoverAgent()
		}
	}
}

// checkAndRecoverAgent verifica o estado do serviço SpektrAgent e o ressuscita se necessário
func checkAndRecoverAgent() {
	out, err := exec.Command("sc", "query", serviceName).CombinedOutput()
	outStr := string(out)

	if err != nil || (!strings.Contains(outStr, "RUNNING") && !strings.Contains(outStr, "START_PENDING")) {
		log.Printf("[WATCHDOG] ALERTA CRÍTICO: Serviço %s inativo ou travado! Disparando recuperação...", serviceName)
		startOut, startErr := exec.Command("sc", "start", serviceName).CombinedOutput()
		if startErr != nil {
			log.Printf("[WATCHDOG] Falha na recuperação de %s: %v | %s", serviceName, startErr, strings.TrimSpace(string(startOut)))
		} else {
			log.Printf("[WATCHDOG] Sucesso: %s reiniciado e normalizado com êxito.", serviceName)
		}
	}
}

// installWatchdogService registra o serviço SpektrWatchdog no SCM do Windows
func installWatchdogService(destPath string) {
	binPath := fmt.Sprintf(`"%s" --watchdog`, destPath)
	_ = exec.Command("sc", "stop", watchdogServiceName).Run()
	_ = exec.Command("sc", "delete", watchdogServiceName).Run()
	time.Sleep(500 * time.Millisecond)

	out, err := execTimeoutCombined(15*time.Second, "sc", "create", watchdogServiceName,
		fmt.Sprintf("binPath= %s", binPath),
		fmt.Sprintf("DisplayName= %s", watchdogDisplayName),
		"start= auto",
	)
	if err != nil {
		log.Printf("[INSTALL] Falha ao registrar Watchdog: %v | %s", err, string(out))
		return
	}

	execTimeoutCombined(10*time.Second, "sc", "description", watchdogServiceName, "Spektr RMM Supervisor - Garante alta disponibilidade e recuperação autônoma do agente")
	execTimeoutCombined(10*time.Second, "sc", "failure", watchdogServiceName, "reset=", "86400", "actions=", "restart/5000/restart/10000/restart/30000")
	if out, err = execTimeoutCombined(30*time.Second, "sc", "start", watchdogServiceName); err != nil {
		log.Printf("[INSTALL] Watchdog start: %v | %s", err, string(out))
	} else {
		log.Printf("[INSTALL] SpektrWatchdog instalado e ativo com sucesso.")
	}
}

// uninstallWatchdogService remove o serviço do SCM
func uninstallWatchdogService() {
	_ = exec.Command("sc", "stop", watchdogServiceName).Run()
	_ = exec.Command("sc", "delete", watchdogServiceName).Run()
	log.Printf("[UNINSTALL] SpektrWatchdog removido.")
}
