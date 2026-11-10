// agent/smart.go
// Spektr RMM — Resilient NVMe/SSD Hardware & SMART Diagnostics
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os/exec"
	"strings"
	"syscall"
	"time"

	"github.com/yusufpapurcu/wmi"
)

// normalizeDiskIndex extrai o índice numérico (ex: "\\.\PHYSICALDRIVE0" -> "0")
func normalizeDiskIndex(deviceID string) string {
	upper := strings.ToUpper(strings.TrimSpace(deviceID))
	if idx := strings.Index(upper, "PHYSICALDRIVE"); idx != -1 {
		return strings.TrimPrefix(upper[idx:], "PHYSICALDRIVE")
	}
	return deviceID
}

// QueryDisksResilient executa a coleta de discos com proteção de timeout e suporte aprimorado a NVMe
func QueryDisksResilient() []DiskInfo {
	type result struct {
		disks []DiskInfo
	}
	ch := make(chan result, 1)

	go func() {
		defer func() {
			if r := recover(); r != nil {
				log.Printf("[SMART] Recuperado de pânico na leitura de discos: %v", r)
				ch <- result{disks: nil}
			}
		}()

		var drives []Win32_DiskDrive
		if err := wmi.Query("SELECT * FROM Win32_DiskDrive", &drives); err != nil {
			log.Printf("[SMART] Falha ao consultar Win32_DiskDrive: %v", err)
			ch <- result{disks: queryDisksPowerShellFallback()}
			return
		}

		var physDisks []MSFT_PhysicalDisk
		_ = wmi.QueryNamespace("SELECT * FROM MSFT_PhysicalDisk", &physDisks, "root/Microsoft/Windows/Storage")

		physMap := make(map[string]MSFT_PhysicalDisk)
		for _, pd := range physDisks {
			physMap[clean(pd.FriendlyName)] = pd
			physMap[clean(pd.Model)] = pd
			physMap[clean(pd.DeviceId)] = pd
		}

		var smart []MSFT_StorageReliabilityCounter
		_ = wmi.QueryNamespace("SELECT * FROM MSFT_StorageReliabilityCounter", &smart, "root/Microsoft/Windows/Storage")

		smartMap := make(map[string]MSFT_StorageReliabilityCounter)
		for _, s := range smart {
			cleanID := clean(s.DeviceId)
			smartMap[cleanID] = s
			smartMap[s.DeviceId] = s
		}

		busMap := map[uint16]string{3: "ATA", 7: "USB", 10: "SAS", 11: "SATA", 17: "NVMe"}
		healthMap := map[uint16]string{0: "Healthy", 1: "Warning", 2: "Unhealthy"}

		disks := make([]DiskInfo, 0, len(drives))
		for _, d := range drives {
			model := clean(d.Model)
			normIndex := normalizeDiskIndex(d.DeviceID)

			di := DiskInfo{
				DeviceID:     d.DeviceID,
				Model:        model,
				SerialNumber: clean(d.SerialNumber),
				SizeGB:       float64(d.Size) / 1_073_741_824,
				Firmware:     clean(d.FirmwareRevision),
				Partitions:   d.Partitions,
				HealthStatus: "Healthy",
				MediaType:    "Unknown",
				BusType:      clean(d.InterfaceType),
			}

			// Tenta casar por Model, FriendlyName ou índice numérico do Storage
			var pdMatch *MSFT_PhysicalDisk
			if pd, ok := physMap[model]; ok {
				pdMatch = &pd
			} else if pd, ok := physMap[normIndex]; ok {
				pdMatch = &pd
			}

			if pdMatch != nil {
				di.Manufacturer = clean(pdMatch.Manufacturer)
				di.SpindleRPM = pdMatch.SpindleSpeed
				switch pdMatch.MediaType {
				case 3:
					di.MediaType = "HDD"
				case 4:
					if pdMatch.BusType == 17 {
						di.MediaType = "NVMe SSD"
					} else {
						di.MediaType = "SSD"
					}
				}
				if bt, ok := busMap[pdMatch.BusType]; ok {
					di.BusType = bt
				}
				if h, ok := healthMap[pdMatch.HealthStatus]; ok {
					di.HealthStatus = h
				}
			}

			// Tenta casar contadores SMART por DeviceID ("\\.\PHYSICALDRIVE0") ou pelo índice ("0")
			var sMatch *MSFT_StorageReliabilityCounter
			if s, ok := smartMap[d.DeviceID]; ok {
				sMatch = &s
			} else if s, ok := smartMap[normIndex]; ok {
				sMatch = &s
			}

			if sMatch != nil {
				di.TemperatureC = sMatch.Temperature
				di.PowerOnHours = sMatch.PowerOnHours
				di.WearPct = sMatch.Wear
				di.ReadErrors = sMatch.ReadErrorsTotal
				di.WriteErrors = sMatch.WriteErrorsTotal

				if sMatch.ReadErrorsTotal > 0 || sMatch.Wear > 90 {
					di.HealthStatus = "Warning"
				}
				if sMatch.Wear > 95 {
					di.HealthStatus = "Unhealthy"
				}
			}

			disks = append(disks, di)
		}

		ch <- result{disks: disks}
	}()

	select {
	case res := <-ch:
		if len(res.disks) > 0 {
			return res.disks
		}
		return queryDisksPowerShellFallback()
	case <-time.After(6 * time.Second):
		log.Printf("[SMART] Timeout na leitura WMI de discos (6s) — acionando fallback PowerShell")
		return queryDisksPowerShellFallback()
	}
}

// queryDisksPowerShellFallback recupera dados básicos de disco via PowerShell em caso de falha WMI
func queryDisksPowerShellFallback() []DiskInfo {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "powershell", "-NoProfile", "-NonInteractive", "-Command", `
		Get-PhysicalDisk | Select-Object DeviceId, FriendlyName, Model, SerialNumber, Size, MediaType, BusType, HealthStatus | ConvertTo-Json -Compress
	`)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	out, err := cmd.Output()
	if err != nil || len(out) == 0 {
		return nil
	}

	type PSDisk struct {
		DeviceId     interface{} `json:"DeviceId"`
		FriendlyName string      `json:"FriendlyName"`
		Model        string      `json:"Model"`
		SerialNumber string      `json:"SerialNumber"`
		Size         int64       `json:"Size"`
		MediaType    string      `json:"MediaType"`
		BusType      string      `json:"BusType"`
		HealthStatus string      `json:"HealthStatus"`
	}

	var list []PSDisk
	if out[0] == '[' {
		_ = json.Unmarshal(out, &list)
	} else if out[0] == '{' {
		var single PSDisk
		if err := json.Unmarshal(out, &single); err == nil {
			list = append(list, single)
		}
	}

	var result []DiskInfo
	for _, pd := range list {
		devID := fmt.Sprintf("\\\\.\\PHYSICALDRIVE%v", pd.DeviceId)
		m := pd.Model
		if m == "" {
			m = pd.FriendlyName
		}
		result = append(result, DiskInfo{
			DeviceID:     devID,
			Model:        m,
			SerialNumber: pd.SerialNumber,
			SizeGB:       float64(pd.Size) / 1_073_741_824,
			MediaType:    pd.MediaType,
			BusType:      pd.BusType,
			HealthStatus: pd.HealthStatus,
		})
	}
	return result
}
