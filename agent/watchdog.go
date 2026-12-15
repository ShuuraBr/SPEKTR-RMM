// agent/watchdog.go
// Spektr RMM — Autonomous Watchdog Supervisor Service (High Availability)
package main

import (
	"context"
	"log"
	"os/exec"
	"strings"
	"time"

	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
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

// installWatchdogService registra o serviço SpektrWatchdog via API nativa do SCM (zero sc.exe)
func installWatchdogService(destPath string) {
	m, err := mgr.Connect()
	if err != nil {
		log.Printf("[INSTALL] Watchdog SCM connect falhou: %v", err)
		return
	}
	defer m.Disconnect()

	if existing, errOpen := m.OpenService(watchdogServiceName); errOpen == nil {
		_, _ = existing.Control(svc.Stop)
		time.Sleep(500 * time.Millisecond)
		_ = existing.Delete()
		existing.Close()
		time.Sleep(800 * time.Millisecond)
	}

	s, err := m.CreateService(watchdogServiceName, destPath, mgr.Config{
		DisplayName: watchdogDisplayName,
		Description: "Spektr RMM Supervisor - Garante alta disponibilidade e recuperação autônoma do agente",
		StartType:   mgr.StartAutomatic,
	}, "--watchdog")
	if err != nil {
		log.Printf("[INSTALL] Falha ao registrar Watchdog no SCM: %v", err)
		return
	}
	defer s.Close()

	_ = s.SetRecoveryActions([]mgr.RecoveryAction{
		{Type: mgr.ServiceRestart, Delay: 5 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 10 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 30 * time.Second},
	}, 86400)

	if errStart := s.Start(); errStart != nil {
		log.Printf("[INSTALL] Watchdog start: %v", errStart)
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
