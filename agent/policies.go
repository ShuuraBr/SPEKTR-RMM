package main

import (
	"fmt"
	"log"
	"math"
	"os/exec"
	"strconv"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

// ── Resiliência de serviços ────────────────────────────────────────────────
type ResilienceRule struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	ServiceName string `json:"service_name"`
	AutoRestart bool   `json:"auto_restart"`
}

var (
	resilienceRules []ResilienceRule
	resilienceMu    sync.Mutex
)

// ── PROCESSENTRY32W — CreateToolhelp32Snapshot ────────────────────────────
type processEntry32W struct {
	dwSize              uint32
	cntUsage            uint32
	th32ProcessID       uint32
	th32DefaultHeapID   uintptr
	th32ModuleID        uint32
	cntThreads          uint32
	th32ParentProcessID uint32
	pcPriClassBase      int32
	dwFlags             uint32
	szExeFile           [260]uint16
}

type PROCESS_MEMORY_COUNTERS struct {
	Cb                         uint32
	PageFaultCount             uint32
	PeakWorkingSetSize         uintptr
	WorkingSetSize             uintptr
	QuotaPeakPagedPoolUsage    uintptr
	QuotaPagedPoolUsage        uintptr
	QuotaPeakNonPagedPoolUsage uintptr
	QuotaNonPagedPoolUsage     uintptr
	PagefileUsage              uintptr
	PeakPagefileUsage          uintptr
}

type ProcEntry struct {
	PID      uint32  `json:"pid"`
	Name     string  `json:"name"`
	Path     string  `json:"path"`
	MemMB    float64 `json:"mem_mb"`
	Threads  uint32  `json:"threads"`
	Handles  uint32  `json:"handles"`
	Priority uint32  `json:"priority"`
}

func querySystemProcessesFast() []ProcEntry {
	const (
		TH32CS_SNAPPROCESS = 0x00000002
		PROCESS_QUERY_INFO = 0x0400
	)
	snap, _, _ := procCreateToolhelp32Snapshot.Call(TH32CS_SNAPPROCESS, 0)
	if snap == 0 || snap == uintptr(syscall.InvalidHandle) {
		return nil
	}
	defer syscall.CloseHandle(syscall.Handle(snap))

	var pe processEntry32W
	pe.dwSize = uint32(unsafe.Sizeof(pe))

	r, _, _ := procProcess32FirstW.Call(snap, uintptr(unsafe.Pointer(&pe)))
	if r == 0 {
		return nil
	}

	var results []ProcEntry
	for {
		name := syscall.UTF16ToString(pe.szExeFile[:])
		pid := pe.th32ProcessID
		threads := pe.cntThreads
		priority := uint32(pe.pcPriClassBase)

		var memMB float64
		const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
		const PROCESS_VM_READ = 0x0010
		hProc, _, _ := procOpenProcess.Call(PROCESS_QUERY_LIMITED_INFORMATION|PROCESS_VM_READ, 0, uintptr(pid))
		if hProc == 0 {
			hProc, _, _ = procOpenProcess.Call(PROCESS_QUERY_INFO, 0, uintptr(pid))
		}
		if hProc != 0 {
			var pmc PROCESS_MEMORY_COUNTERS
			pmc.Cb = uint32(unsafe.Sizeof(pmc))
			rMem, _, _ := procGetProcessMemoryInfo.Call(hProc, uintptr(unsafe.Pointer(&pmc)), uintptr(pmc.Cb))
			if rMem != 0 {
				memMB = math.Round(float64(pmc.WorkingSetSize)/1024/1024*10) / 10
			}
			syscall.CloseHandle(syscall.Handle(hProc))
		}

		results = append(results, ProcEntry{
			PID:      pid,
			Name:     name,
			Path:     name,
			MemMB:    memMB,
			Threads:  threads,
			Handles:  0,
			Priority: priority,
		})

		r, _, _ = procProcess32NextW.Call(snap, uintptr(unsafe.Pointer(&pe)))
		if r == 0 {
			break
		}
	}
	return results
}


func (a *Agent) applyGeneralPolicy(policyType, action string) {
	var script string
	switch policyType {
	case "firewall":
		if action == "enable" {
			script = "Set-NetFirewallProfile -All -Enabled True"
		} else {
			script = "Set-NetFirewallProfile -All -Enabled False"
		}
	case "screen_lock":
		// action is timeout in seconds, e.g. "300" (5 min) — sent as-is by
		// the frontend's policy options.
		//
		// This is a FORCED periodic lock ("bloqueio automático a cada N
		// min", confirmed explicitly by the user), not an idle timeout —
		// two genuinely different Windows behaviors. An earlier version
		// of this fix used InactivityTimeoutSecs (HKLM), which is real
		// and correctly implemented, but only locks after N seconds of
		// no keyboard/mouse input — it would never fire on a machine
		// under active, continuous use, which is exactly the case this
		// policy needs to cover.
		//
		// A Scheduled Task running "rundll32 user32.dll,LockWorkStation"
		// on a recurring timer is the standard way to force this: /ru
		// INTERACTIVE is a special pseudo-account Task Scheduler
		// recognizes as "whichever user is currently logged on
		// interactively" — it runs the task in that user's session
		// without needing to store credentials, which matters because
		// the agent itself runs as SYSTEM/Session 0 and LockWorkStation
		// run directly from there wouldn't touch the actual user's
		// desktop at all (same class of problem as the current_user
		// detection needing WTS instead of a SYSTEM-context API earlier
		// this session).
		// Clears InactivityTimeoutSecs from the earlier idle-based
		// implementation regardless of enable/disable — a machine tested
		// against that version would otherwise keep an idle-lock active
		// alongside the new forced-periodic one.
		clearOldMechanism := `reg delete "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System" /v InactivityTimeoutSecs /f 2>$null`
		secs, _ := strconv.Atoi(action)
		if secs <= 0 {
			// "0" is the frontend's "Desativar bloqueio" option.
			script = clearOldMechanism + `
Unregister-ScheduledTask -TaskName "SpektrScreenLock" -Confirm:$false -ErrorAction SilentlyContinue`
		} else {
			mins := secs / 60
			if mins < 1 {
				mins = 1
			}
			// schtasks.exe's /ru INTERACTIVE is not real syntax — it tries
			// to resolve "INTERACTIVE" as a literal account name via
			// LookupAccountName and fails ("Não foi feito mapeamento
			// entre os nomes de conta e as identificações de segurança"),
			// confirmed live. The actual documented way to run a task in
			// whichever user's session is currently interactive, with no
			// stored password, is a GROUP principal via the ScheduledTask
			// PowerShell cmdlets — "BUILTIN\Users" here, not a raw
			// schtasks.exe command line.
			script = clearOldMechanism + fmt.Sprintf(`
Unregister-ScheduledTask -TaskName "SpektrScreenLock" -Confirm:$false -ErrorAction SilentlyContinue
$stAction = New-ScheduledTaskAction -Execute 'rundll32.exe' -Argument 'user32.dll,LockWorkStation'
$stTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes %d) -RepetitionDuration (New-TimeSpan -Days 3650)
$stPrincipal = New-ScheduledTaskPrincipal -GroupId "BUILTIN\Users"
Register-ScheduledTask -TaskName "SpektrScreenLock" -Action $stAction -Trigger $stTrigger -Principal $stPrincipal -Force | Out-Null`, mins)
		}
	case "windows_update":
		switch action {
		case "enable_auto":
			script = `Set-ItemProperty -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Name 'NoAutoUpdate' -Value 0 -ErrorAction SilentlyContinue`
		case "disable_auto":
			script = `Set-ItemProperty -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Name 'NoAutoUpdate' -Value 1 -ErrorAction SilentlyContinue`
		}
	case "rdp":
		if action == "enable" {
			script = `Set-ItemProperty -Path 'HKLM:\System\CurrentControlSet\Control\Terminal Server' -Name 'fDenyTSConnections' -Value 0`
		} else {
			script = `Set-ItemProperty -Path 'HKLM:\System\CurrentControlSet\Control\Terminal Server' -Name 'fDenyTSConnections' -Value 1`
		}
	case "defender":
		if action == "enable" {
			script = `Set-MpPreference -DisableRealtimeMonitoring $false`
		} else {
			script = `Set-MpPreference -DisableRealtimeMonitoring $true`
		}
	default:
		log.Printf("[POLICY] Unknown policy type: %s", policyType)
		return
	}
	if script != "" {
		// Unbounded exec.Command here was the exact shape of every other
		// hang found this session — a stuck external command silently
		// blocking the goroutine forever before it ever reaches the log
		// line, indistinguishable from success because nothing happens
		// either way. Bounding it means a genuinely stuck policy command
		// fails loudly instead of vanishing.
		out, err := execTimeoutCombined(30*time.Second, "powershell", "-NoProfile", "-NonInteractive", "-Command", script)
		log.Printf("[POLICY] %s/%s: %v %s", policyType, action, err, string(out))
	}
}

func (a *Agent) restartServiceDetached() {
	// Cria um script PowerShell que:
	// 1. Aguarda 3 segundos (tempo para o agente fechar conexão limpa)
	// 2. Para o serviço
	// 3. Aguarda 2 segundos
	// 4. Inicia o serviço novamente
	script := `Start-Sleep -Seconds 3; sc.exe stop SpektrAgent; Start-Sleep -Seconds 2; sc.exe start SpektrAgent`
	cmd := exec.Command("powershell.exe",
		"-NonInteractive",
		"-WindowStyle", "Hidden",
		"-Command", script,
	)
	// CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW — processo filho independente do pai
	cmd.SysProcAttr = &syscall.SysProcAttr{
		CreationFlags: 0x00000200 | 0x08000000,
	}
	if err := cmd.Start(); err != nil {
		log.Printf("[RESTART] falha ao spawnar processo de reinício: %v", err)
		return
	}
	log.Printf("[RESTART] processo de reinício spawned PID %d", cmd.Process.Pid)
	// Libera o processo filho para rodar independentemente
	cmd.Process.Release()
}


func setUSBStorage(block bool) {
	val, action := "3", "desbloqueado"
	if block {
		val, action = "4", "bloqueado"
	}
	taskName := "SpektrUSBControl"
	regCmd := fmt.Sprintf(`reg add "HKLM\SYSTEM\CurrentControlSet\Services\USBSTOR" /v Start /t REG_DWORD /d %s /f`, val)
	c := exec.Command("schtasks", "/create", "/tn", taskName, "/tr", regCmd, "/sc", "once", "/st", "00:00", "/ru", "SYSTEM", "/f")
	if out, err := c.CombinedOutput(); err != nil {
		log.Printf("[USB] create: %v | %s", err, out)
		return
	}
	if out, err := exec.Command("schtasks", "/run", "/tn", taskName).CombinedOutput(); err != nil {
		log.Printf("[USB] run: %v | %s", err, out)
		return
	}
	time.Sleep(2 * time.Second)
	exec.Command("schtasks", "/delete", "/tn", taskName, "/f").Run()
	log.Printf("[USB] %s", action)
}
