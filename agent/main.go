// Spektr RMM Agent v2.4.0 — Inventário Completo de Hardware
// Build: go build -ldflags="-s -w -H=windowsgui" -o spektr-agent.exe .
package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"github.com/gorilla/websocket"
	"github.com/yusufpapurcu/wmi"
	"golang.org/x/sys/windows/registry"
)

const (
	AgentVersion   = "2.4.0"
	TelemetryEvery = 60 * time.Second
	InventoryEvery = 6 * time.Hour
	ReconnectWait  = 15 * time.Second
)

// ── GlobalMemoryStatusEx (bypassa WMI — mais confiável) ────────
var (
	modKernel32           = syscall.NewLazyDLL("kernel32.dll")
	procGlobalMemStatusEx = modKernel32.NewProc("GlobalMemoryStatusEx")
)

type memoryStatusEx struct {
	dwLength                uint32
	dwMemoryLoad            uint32
	ullTotalPhys            uint64
	ullAvailPhys            uint64
	ullTotalPageFile        uint64
	ullAvailPageFile        uint64
	ullTotalVirtual         uint64
	ullAvailVirtual         uint64
	ullAvailExtendedVirtual uint64
}

func getMemoryStatus() (totalMB, usedMB uint64, pct float64) {
	var ms memoryStatusEx
	ms.dwLength = uint32(unsafe.Sizeof(ms))
	procGlobalMemStatusEx.Call(uintptr(unsafe.Pointer(&ms)))
	totalMB = ms.ullTotalPhys / (1024 * 1024)
	availMB := ms.ullAvailPhys / (1024 * 1024)
	if totalMB > 0 {
		usedMB = totalMB - availMB
		pct = float64(usedMB) / float64(totalMB) * 100
	}
	return
}

// ══════════════════════════════════════════════════════════════
// WMI STRUCTS
// ══════════════════════════════════════════════════════════════

type Win32_BIOS struct {
	Manufacturer       string
	SMBIOSBIOSVersion  string
	SerialNumber       string
	ReleaseDate        string
	SMBIOSMajorVersion uint16
	SMBIOSMinorVersion uint16
}

type Win32_BaseBoard struct {
	Manufacturer string
	Product      string
	SerialNumber string
	Version      string
}

type Win32_ComputerSystem struct {
	Manufacturer string
	Model        string
	SystemType   string
	PCSystemType uint16
}

type Win32_Processor struct {
	Name                          string
	Manufacturer                  string
	ProcessorId                   string
	NumberOfCores                 uint32
	NumberOfLogicalProcessors     uint32
	MaxClockSpeed                 uint32
	CurrentClockSpeed             uint32
	Architecture                  uint16
	SocketDesignation             string
	L2CacheSize                   uint32
	L3CacheSize                   uint32
	AddressWidth                  uint16
	VirtualizationFirmwareEnabled bool
}

type Win32_PhysicalMemory struct {
	BankLabel            string
	DeviceLocator        string
	Capacity             uint64
	Speed                uint32
	ConfiguredClockSpeed uint32
	Manufacturer         string
	SerialNumber         string
	PartNumber           string
	SMBIOSMemoryType     uint32
	ConfiguredVoltage    uint32
	FormFactor           uint16
	DataWidth            uint16
	TotalWidth           uint16
}

type Win32_DiskDrive struct {
	DeviceID         string
	Model            string
	SerialNumber     string
	Size             uint64
	InterfaceType    string
	FirmwareRevision string
	Partitions       uint32
}

type MSFT_PhysicalDisk struct {
	DeviceId     string
	FriendlyName string
	Manufacturer string
	Model        string
	Size         uint64
	MediaType    uint16
	BusType      uint16
	SpindleSpeed uint32
	HealthStatus uint16
}

type MSFT_StorageReliabilityCounter struct {
	DeviceId         string
	Temperature      uint8
	PowerOnHours     uint32
	Wear             uint8
	ReadErrorsTotal  uint64
	WriteErrorsTotal uint64
}

type Win32_VideoController struct {
	Name                        string
	Caption                     string
	AdapterRAM                  uint32
	DriverVersion               string
	VideoProcessor              string
	PNPDeviceID                 string
	CurrentHorizontalResolution uint32
	CurrentVerticalResolution   uint32
	CurrentRefreshRate          uint32
	CurrentBitsPerPixel         uint32
	AdapterDACType              string
	Status                      string
}

type Win32_NetworkAdapter struct {
	Name            string
	MACAddress      string
	Manufacturer    string
	Speed           uint64
	AdapterType     string
	NetConnectionID string
	NetEnabled      bool
	PhysicalAdapter bool
	Description     string
	AdapterTypeID   uint16
}

type Win32_NetworkAdapterConfiguration struct {
	MACAddress           string
	Description          string
	IPAddress            []string
	IPSubnet             []string
	DefaultIPGateway     []string
	DNSServerSearchOrder []string
	DHCPEnabled          bool
	DHCPServer           string
	IPEnabled            bool
}

type Win32_SoundDevice struct {
	Caption      string
	Description  string
	Manufacturer string
	Name         string
	Status       string
	DeviceID     string
}

type Win32_DesktopMonitor struct {
	Caption               string
	Description           string
	Name                  string
	MonitorType           string
	ScreenWidth           uint32
	ScreenHeight          uint32
	PixelsPerXLogicalInch uint32
	PixelsPerYLogicalInch uint32
	DeviceID              string
}

type Win32_Battery struct {
	Description              string
	EstimatedChargeRemaining uint16
	EstimatedRunTime         uint32
	BatteryStatus            uint16
	DesignCapacity           uint32
	FullChargeCapacity       uint32
	Chemistry                uint16
}

type Win32_CDROMDrive struct {
	Drive        string
	Manufacturer string
	Name         string
	MediaType    string
}

type Win32_Printer struct {
	Name       string
	PortName   string
	Default    bool
	Network    bool
	Shared     bool
	ShareName  string
	DriverName string
}

type Win32_OperatingSystem struct {
	Caption        string
	Version        string
	OSArchitecture string
	BuildNumber    string
	RegisteredUser string
}

type Win32_PerfFormattedData_Tcpip_NetworkInterface struct {
	Name                string
	BytesSentPerSec     uint64
	BytesReceivedPerSec uint64
}

type Win32_PerfFormattedData_PerfDisk_PhysicalDisk struct {
	Name                 string
	DiskReadBytesPersec  uint64
	DiskWriteBytesPersec uint64
}

type Win32_PerfFormattedData_PerfOS_Processor struct {
	Name                 string
	PercentProcessorTime uint64
}

type Win32_LogicalDisk struct {
	DeviceID   string
	Size       uint64
	FreeSpace  uint64
	FileSystem string
	VolumeName string
}

// ══════════════════════════════════════════════════════════════
// DATA MODELS
// ══════════════════════════════════════════════════════════════

type SystemInfo struct {
	Manufacturer string `json:"manufacturer"`
	Model        string `json:"model"`
	Type         string `json:"type"`
}
type BIOSInfo struct {
	Manufacturer string `json:"manufacturer"`
	Version      string `json:"version"`
	SerialNumber string `json:"serial_number"`
	ReleaseDate  string `json:"release_date"`
}
type BaseBoardInfo struct {
	Manufacturer string `json:"manufacturer"`
	Product      string `json:"product"`
	SerialNumber string `json:"serial_number"`
	Version      string `json:"version"`
}
type ChassisInfo struct {
	Manufacturer string `json:"manufacturer"`
	Type         string `json:"type"`
	SerialNumber string `json:"serial_number"`
	AssetTag     string `json:"asset_tag"`
}

type CPUInfo struct {
	Name            string  `json:"name"`
	Manufacturer    string  `json:"manufacturer"`
	ProcessorId     string  `json:"processor_id"`
	Cores           uint32  `json:"cores"`
	LogicalCores    uint32  `json:"logical_cores"`
	MaxClockMHz     uint32  `json:"max_clock_mhz"`
	CurrentClockMHz uint32  `json:"current_clock_mhz"`
	Architecture    string  `json:"architecture"`
	AddressWidth    uint16  `json:"address_width"`
	Socket          string  `json:"socket"`
	L2CacheMB       float32 `json:"l2_cache_mb"`
	L3CacheMB       float32 `json:"l3_cache_mb"`
	Virtualization  bool    `json:"virtualization"`
}

type RAMSlot struct {
	Slot          string  `json:"slot"`
	Bank          string  `json:"bank"`
	CapacityMB    uint64  `json:"capacity_mb"`
	CapacityGB    float64 `json:"capacity_gb"`
	SpeedMHz      uint32  `json:"speed_mhz"`
	ConfiguredMHz uint32  `json:"configured_mhz"`
	Manufacturer  string  `json:"manufacturer"`
	SerialNumber  string  `json:"serial_number"`
	PartNumber    string  `json:"part_number"`
	Type          string  `json:"type"`
	FormFactor    string  `json:"form_factor"`
	VoltageV      float64 `json:"voltage_v"`
	ECC           bool    `json:"ecc"`
}

type DiskPartition struct {
	Letter     string  `json:"letter"`
	SizeGB     float64 `json:"size_gb"`
	FreeGB     float64 `json:"free_gb"`
	UsedPct    float64 `json:"used_pct"`
	FileSystem string  `json:"file_system"`
	Label      string  `json:"label"`
}

type DiskInfo struct {
	DeviceID     string          `json:"device_id"`
	Model        string          `json:"model"`
	Manufacturer string          `json:"manufacturer"`
	SerialNumber string          `json:"serial_number"`
	SizeGB       float64         `json:"size_gb"`
	MediaType    string          `json:"media_type"`
	BusType      string          `json:"bus_type"`
	SpindleRPM   uint32          `json:"spindle_rpm"`
	Partitions   uint32          `json:"partitions"`
	Firmware     string          `json:"firmware"`
	HealthStatus string          `json:"health_status"`
	TemperatureC uint8           `json:"temperature_c"`
	PowerOnHours uint32          `json:"power_on_hours"`
	WearPct      uint8           `json:"wear_pct"`
	ReadErrors   uint64          `json:"read_errors"`
	WriteErrors  uint64          `json:"write_errors"`
	Volumes      []DiskPartition `json:"volumes"`
}

type GPUInfo struct {
	Name              string  `json:"name"`
	VRAM_MB           uint32  `json:"vram_mb"`
	VRAM_GB           float64 `json:"vram_gb"`
	DriverVersion     string  `json:"driver_version"`
	VideoProcessor    string  `json:"video_processor"`
	PNPDeviceID       string  `json:"pnp_device_id"`
	CurrentResolution string  `json:"current_resolution"`
	AdapterDACType    string  `json:"adapter_dac_type"`
	Status            string  `json:"status"`
}

type NetworkAdapterInfo struct {
	Name         string   `json:"name"`
	Description  string   `json:"description"`
	Manufacturer string   `json:"manufacturer"`
	MAC          string   `json:"mac"`
	AdapterType  string   `json:"adapter_type"`
	SpeedMbps    float64  `json:"speed_mbps"`
	IPs          []string `json:"ips"`
	Subnets      []string `json:"subnets"`
	Gateway      string   `json:"gateway"`
	DNSServers   []string `json:"dns_servers"`
	DHCPEnabled  bool     `json:"dhcp_enabled"`
	Enabled      bool     `json:"enabled"`
}

type AudioDevice struct {
	Name         string `json:"name"`
	Manufacturer string `json:"manufacturer"`
	Description  string `json:"description"`
	Status       string `json:"status"`
}
type MonitorInfo struct {
	Name     string `json:"name"`
	Type     string `json:"type"`
	WidthPx  uint32 `json:"width_px"`
	HeightPx uint32 `json:"height_px"`
	DPIX     uint32 `json:"dpi_x"`
	DPIY     uint32 `json:"dpi_y"`
}
type OpticalDrive struct {
	Name         string `json:"name"`
	Drive        string `json:"drive"`
	Manufacturer string `json:"manufacturer"`
	MediaType    string `json:"media_type"`
}
type PrinterInfo struct {
	Name    string `json:"name"`
	Driver  string `json:"driver"`
	Port    string `json:"port"`
	Default bool   `json:"default"`
	Network bool   `json:"network"`
	Shared  bool   `json:"shared"`
}
type SoftwareEntry struct {
	Name        string `json:"name"`
	Version     string `json:"version"`
	Publisher   string `json:"publisher"`
	InstallDate string `json:"install_date"`
}

type BatteryInfo struct {
	Description string  `json:"description"`
	ChargePct   uint16  `json:"charge_pct"`
	StatusText  string  `json:"status"`
	RuntimeMin  uint32  `json:"runtime_minutes"`
	DesignMWh   uint32  `json:"design_capacity_mwh"`
	FullMWh     uint32  `json:"full_capacity_mwh"`
	HealthPct   float64 `json:"health_pct"`
	Chemistry   string  `json:"chemistry"`
}

type HardwareInventory struct {
	AgentVersion   string               `json:"agent_version"`
	CollectedAt    time.Time            `json:"collected_at"`
	Hostname       string               `json:"hostname"`
	OS             string               `json:"os"`
	OSVersion      string               `json:"os_version"`
	OSArch         string               `json:"os_arch"`
	OSBuild        string               `json:"os_build"`
	RegisteredUser string               `json:"registered_user"`
	System         SystemInfo           `json:"system"`
	BIOS           BIOSInfo             `json:"bios"`
	BaseBoard      BaseBoardInfo        `json:"baseboard"`
	Chassis        ChassisInfo          `json:"chassis"`
	CPU            CPUInfo              `json:"cpu"`
	RAM            []RAMSlot            `json:"ram"`
	TotalRAM_MB    uint64               `json:"total_ram_mb"`
	TotalRAM_GB    float64              `json:"total_ram_gb"`
	Disks          []DiskInfo           `json:"disks"`
	GPUs           []GPUInfo            `json:"gpus"`
	Network        []NetworkAdapterInfo `json:"network"`
	Audio          []AudioDevice        `json:"audio"`
	Monitors       []MonitorInfo        `json:"monitors"`
	Battery        *BatteryInfo         `json:"battery,omitempty"`
	OpticalDrives  []OpticalDrive       `json:"optical_drives"`
	Printers       []PrinterInfo        `json:"printers"`
	Software       []SoftwareEntry      `json:"software"`
	HardwareHash   string               `json:"hardware_hash"`
	PrevHash       string               `json:"prev_hash,omitempty"`
	HashChanged    bool                 `json:"hash_changed"`
}

type Telemetry struct {
	MachineID       string             `json:"machine_id"`
	Timestamp       time.Time          `json:"timestamp"`
	CPUUsagePct     float64            `json:"cpu_usage_pct"`
	RAMUsedMB       uint64             `json:"ram_used_mb"`
	RAMTotalMB      uint64             `json:"ram_total_mb"`
	RAMUsagePct     float64            `json:"ram_usage_pct"`
	DiskVolumes     map[string]float64 `json:"disk_usage_pct"`
	NetworkSentKbps float64            `json:"net_sent_kbps"`
	NetworkRecvKbps float64            `json:"net_recv_kbps"`
	DiskReadMbps    float64            `json:"disk_read_mbps"`
	DiskWriteMbps   float64            `json:"disk_write_mbps"`
	UptimeHours     float64            `json:"uptime_hours"`
	BatteryPct      *uint16            `json:"battery_pct,omitempty"`
}

// ══════════════════════════════════════════════════════════════
// HELPERS
// ══════════════════════════════════════════════════════════════

func clean(s string) string { return strings.TrimSpace(strings.ReplaceAll(s, "\x00", "")) }

// ══════════════════════════════════════════════════════════════
// WMI QUERIES
// ══════════════════════════════════════════════════════════════

func querySystem() SystemInfo {
	var r []Win32_ComputerSystem
	wmi.Query("SELECT * FROM Win32_ComputerSystem", &r)
	if len(r) == 0 {
		return SystemInfo{}
	}
	typeMap := map[uint16]string{1: "Desktop", 2: "Laptop/Mobile", 3: "Workstation", 4: "Server"}
	return SystemInfo{Manufacturer: clean(r[0].Manufacturer), Model: clean(r[0].Model), Type: typeMap[r[0].PCSystemType]}
}

func queryBIOS() BIOSInfo {
	var r []Win32_BIOS
	wmi.Query("SELECT * FROM Win32_BIOS", &r)
	if len(r) == 0 {
		return BIOSInfo{}
	}
	return BIOSInfo{Manufacturer: clean(r[0].Manufacturer), Version: clean(r[0].SMBIOSBIOSVersion), SerialNumber: clean(r[0].SerialNumber), ReleaseDate: r[0].ReleaseDate}
}

func queryBaseBoard() BaseBoardInfo {
	var r []Win32_BaseBoard
	wmi.Query("SELECT * FROM Win32_BaseBoard", &r)
	if len(r) == 0 {
		return BaseBoardInfo{}
	}
	return BaseBoardInfo{Manufacturer: clean(r[0].Manufacturer), Product: clean(r[0].Product), SerialNumber: clean(r[0].SerialNumber), Version: clean(r[0].Version)}
}

func queryChassis() ChassisInfo {
	// Struct local sem ChassisTypes para evitar panic de tipo
	type Enc struct {
		Manufacturer   string
		SerialNumber   string
		SMBIOSAssetTag string
	}
	var r []Enc
	wmi.Query("SELECT Manufacturer, SerialNumber, SMBIOSAssetTag FROM Win32_SystemEnclosure", &r)
	if len(r) == 0 {
		return ChassisInfo{}
	}
	return ChassisInfo{Manufacturer: clean(r[0].Manufacturer), Type: "Desktop", SerialNumber: clean(r[0].SerialNumber), AssetTag: clean(r[0].SMBIOSAssetTag)}
}

func queryCPU() CPUInfo {
	var r []Win32_Processor
	wmi.Query("SELECT * FROM Win32_Processor", &r)
	if len(r) == 0 {
		return CPUInfo{}
	}
	p := r[0]
	archMap := map[uint16]string{0: "x86", 5: "ARM", 9: "x64", 12: "ARM64"}
	arch := archMap[p.Architecture]
	if arch == "" {
		arch = "Unknown"
	}
	return CPUInfo{
		Name: clean(p.Name), Manufacturer: clean(p.Manufacturer), ProcessorId: clean(p.ProcessorId),
		Cores: p.NumberOfCores, LogicalCores: p.NumberOfLogicalProcessors,
		MaxClockMHz: p.MaxClockSpeed, CurrentClockMHz: p.CurrentClockSpeed,
		Architecture: arch, AddressWidth: p.AddressWidth, Socket: clean(p.SocketDesignation),
		L2CacheMB: float32(p.L2CacheSize) / 1024, L3CacheMB: float32(p.L3CacheSize) / 1024,
		Virtualization: p.VirtualizationFirmwareEnabled,
	}
}

func queryRAM() ([]RAMSlot, uint64) {
	var r []Win32_PhysicalMemory
	wmi.Query("SELECT * FROM Win32_PhysicalMemory", &r)
	typeMap := map[uint32]string{20: "DDR", 21: "DDR2", 24: "DDR3", 26: "DDR4", 29: "LPDDR3", 30: "LPDDR4", 34: "DDR5", 35: "LPDDR4", 36: "LPDDR5"}
	ffMap := map[uint16]string{7: "SIMM", 8: "DIMM", 9: "TSOP", 12: "SO-DIMM", 13: "SRIMM"}
	var total uint64
	slots := make([]RAMSlot, 0, len(r))
	for _, m := range r {
		capMB := m.Capacity / (1024 * 1024)
		total += capMB
		mt := typeMap[m.SMBIOSMemoryType]
		if mt == "" {
			mt = fmt.Sprintf("Type-%d", m.SMBIOSMemoryType)
		}
		ff := ffMap[m.FormFactor]
		if ff == "" {
			ff = "DIMM"
		}
		cfg := m.ConfiguredClockSpeed
		if cfg == 0 {
			cfg = m.Speed
		}
		slots = append(slots, RAMSlot{
			Slot: clean(m.DeviceLocator), Bank: clean(m.BankLabel),
			CapacityMB: capMB, CapacityGB: float64(capMB) / 1024,
			SpeedMHz: m.Speed, ConfiguredMHz: cfg,
			Manufacturer: clean(m.Manufacturer), SerialNumber: clean(m.SerialNumber), PartNumber: clean(m.PartNumber),
			Type: mt, FormFactor: ff, VoltageV: float64(m.ConfiguredVoltage) / 1000.0,
			ECC: m.DataWidth == 72 || m.TotalWidth == 72,
		})
	}
	return slots, total
}

func queryDisks() []DiskInfo {
	var drives []Win32_DiskDrive
	if err := wmi.Query("SELECT * FROM Win32_DiskDrive", &drives); err != nil {
		return nil
	}

	var physDisks []MSFT_PhysicalDisk
	wmi.QueryNamespace("SELECT * FROM MSFT_PhysicalDisk", &physDisks, "root/Microsoft/Windows/Storage")
	physMap := make(map[string]MSFT_PhysicalDisk)
	for _, pd := range physDisks {
		physMap[clean(pd.FriendlyName)] = pd
		physMap[clean(pd.Model)] = pd
	}

	var smart []MSFT_StorageReliabilityCounter
	wmi.QueryNamespace("SELECT * FROM MSFT_StorageReliabilityCounter", &smart, "root/Microsoft/Windows/Storage")
	smartMap := make(map[string]MSFT_StorageReliabilityCounter)
	for _, s := range smart {
		smartMap[s.DeviceId] = s
	}

	busMap := map[uint16]string{3: "ATA", 7: "USB", 10: "SAS", 11: "SATA", 17: "NVMe"}
	healthMap := map[uint16]string{0: "Healthy", 1: "Warning", 2: "Unhealthy"}

	disks := make([]DiskInfo, 0, len(drives))
	for _, d := range drives {
		model := clean(d.Model)
		di := DiskInfo{DeviceID: d.DeviceID, Model: model, SerialNumber: clean(d.SerialNumber),
			SizeGB: float64(d.Size) / 1_073_741_824, Firmware: clean(d.FirmwareRevision),
			Partitions: d.Partitions, HealthStatus: "Healthy", MediaType: "Unknown", BusType: clean(d.InterfaceType)}
		if pd, ok := physMap[model]; ok {
			di.Manufacturer = clean(pd.Manufacturer)
			di.SpindleRPM = pd.SpindleSpeed
			switch pd.MediaType {
			case 3:
				di.MediaType = "HDD"
			case 4:
				if pd.BusType == 17 {
					di.MediaType = "NVMe SSD"
				} else {
					di.MediaType = "SSD"
				}
			}
			if bt, ok := busMap[pd.BusType]; ok {
				di.BusType = bt
			}
			if h, ok := healthMap[pd.HealthStatus]; ok {
				di.HealthStatus = h
			}
		}
		if s, ok := smartMap[d.DeviceID]; ok {
			di.TemperatureC = s.Temperature
			di.PowerOnHours = s.PowerOnHours
			di.WearPct = s.Wear
			di.ReadErrors = s.ReadErrorsTotal
			di.WriteErrors = s.WriteErrorsTotal
			if s.ReadErrorsTotal > 0 || s.Wear > 90 {
				di.HealthStatus = "Warning"
			}
			if s.Wear > 95 {
				di.HealthStatus = "Unhealthy"
			}
		}
		disks = append(disks, di)
	}
	return disks
}

func queryGPUs() []GPUInfo {
	var r []Win32_VideoController
	wmi.Query("SELECT * FROM Win32_VideoController", &r)
	gpus := make([]GPUInfo, 0, len(r))
	for _, g := range r {
		vramMB := g.AdapterRAM / (1024 * 1024)
		gpus = append(gpus, GPUInfo{
			Name: clean(g.Name), VRAM_MB: vramMB, VRAM_GB: float64(vramMB) / 1024,
			DriverVersion: clean(g.DriverVersion), VideoProcessor: clean(g.VideoProcessor),
			PNPDeviceID: clean(g.PNPDeviceID), AdapterDACType: clean(g.AdapterDACType), Status: clean(g.Status),
			CurrentResolution: fmt.Sprintf("%dx%d@%dHz %dbit", g.CurrentHorizontalResolution, g.CurrentVerticalResolution, g.CurrentRefreshRate, g.CurrentBitsPerPixel),
		})
	}
	return gpus
}

func queryNetwork() []NetworkAdapterInfo {
	var adapters []Win32_NetworkAdapter
	wmi.Query("SELECT * FROM Win32_NetworkAdapter WHERE PhysicalAdapter=TRUE", &adapters)
	var configs []Win32_NetworkAdapterConfiguration
	wmi.Query("SELECT * FROM Win32_NetworkAdapterConfiguration", &configs)
	cfgMap := make(map[string]Win32_NetworkAdapterConfiguration)
	for _, c := range configs {
		if c.MACAddress != "" {
			cfgMap[c.MACAddress] = c
		}
	}
	adapterTypeMap := map[uint16]string{0: "Ethernet", 71: "Wi-Fi"}
	result := make([]NetworkAdapterInfo, 0)
	for _, a := range adapters {
		if clean(a.MACAddress) == "" {
			continue
		}
		at := adapterTypeMap[a.AdapterTypeID]
		if at == "" {
			if strings.Contains(strings.ToLower(a.Description), "wireless") || strings.Contains(strings.ToLower(a.Name), "wi-fi") {
				at = "Wi-Fi"
			} else if strings.Contains(strings.ToLower(a.Description), "bluetooth") {
				at = "Bluetooth"
			} else {
				at = clean(a.AdapterType)
			}
		}
		ni := NetworkAdapterInfo{Name: clean(a.Name), Description: clean(a.Description), Manufacturer: clean(a.Manufacturer), MAC: a.MACAddress, AdapterType: at, SpeedMbps: float64(a.Speed) / 1_000_000, Enabled: a.NetEnabled}
		if cfg, ok := cfgMap[a.MACAddress]; ok {
			ni.IPs = cfg.IPAddress
			ni.Subnets = cfg.IPSubnet
			ni.DHCPEnabled = cfg.DHCPEnabled
			ni.DNSServers = cfg.DNSServerSearchOrder
			if len(cfg.DefaultIPGateway) > 0 {
				ni.Gateway = cfg.DefaultIPGateway[0]
			}
		}
		result = append(result, ni)
	}
	return result
}

func queryAudio() []AudioDevice {
	var r []Win32_SoundDevice
	wmi.Query("SELECT * FROM Win32_SoundDevice", &r)
	devices := make([]AudioDevice, 0, len(r))
	for _, d := range r {
		devices = append(devices, AudioDevice{Name: clean(d.Name), Manufacturer: clean(d.Manufacturer), Description: clean(d.Description), Status: clean(d.Status)})
	}
	return devices
}

func queryMonitors() []MonitorInfo {
	var r []Win32_DesktopMonitor
	wmi.Query("SELECT * FROM Win32_DesktopMonitor", &r)
	monitors := make([]MonitorInfo, 0)
	for _, m := range r {
		if m.ScreenWidth == 0 {
			continue
		}
		monitors = append(monitors, MonitorInfo{Name: clean(m.Name), Type: clean(m.MonitorType), WidthPx: m.ScreenWidth, HeightPx: m.ScreenHeight, DPIX: m.PixelsPerXLogicalInch, DPIY: m.PixelsPerYLogicalInch})
	}
	return monitors
}

func queryBattery() *BatteryInfo {
	var r []Win32_Battery
	wmi.Query("SELECT * FROM Win32_Battery", &r)
	if len(r) == 0 {
		return nil
	}
	b := r[0]
	statusMap := map[uint16]string{1: "Discharging", 2: "Charging (AC)", 3: "Fully Charged", 4: "Low", 5: "Critical"}
	chemMap := map[uint16]string{3: "Lead Acid", 6: "NiMH", 7: "Li-Ion", 9: "Lithium Polymer"}
	hp := 0.0
	if b.DesignCapacity > 0 {
		hp = float64(b.FullChargeCapacity) / float64(b.DesignCapacity) * 100
	}
	return &BatteryInfo{Description: clean(b.Description), ChargePct: b.EstimatedChargeRemaining, StatusText: statusMap[b.BatteryStatus], RuntimeMin: b.EstimatedRunTime, DesignMWh: b.DesignCapacity, FullMWh: b.FullChargeCapacity, HealthPct: hp, Chemistry: chemMap[b.Chemistry]}
}

func queryOpticalDrives() []OpticalDrive {
	var r []Win32_CDROMDrive
	wmi.Query("SELECT * FROM Win32_CDROMDrive", &r)
	drives := make([]OpticalDrive, 0, len(r))
	for _, d := range r {
		drives = append(drives, OpticalDrive{Name: clean(d.Name), Drive: clean(d.Drive), Manufacturer: clean(d.Manufacturer), MediaType: clean(d.MediaType)})
	}
	return drives
}

func queryPrinters() []PrinterInfo {
	var r []Win32_Printer
	wmi.Query("SELECT * FROM Win32_Printer", &r)
	printers := make([]PrinterInfo, 0, len(r))
	for _, p := range r {
		printers = append(printers, PrinterInfo{Name: clean(p.Name), Driver: clean(p.DriverName), Port: clean(p.PortName), Default: p.Default, Network: p.Network, Shared: p.Shared})
	}
	return printers
}

func querySoftware() []SoftwareEntry {
	// HKLM + HKCU para capturar todos os softwares instalados
	type regQuery struct {
		hive registry.Key
		path string
	}
	paths := []regQuery{
		{registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall`},
		{registry.LOCAL_MACHINE, `SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall`},
		{registry.CURRENT_USER, `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall`},
		{registry.CURRENT_USER, `SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall`},
	}
	var entries []SoftwareEntry
	seen := make(map[string]bool)
	for _, p := range paths {
		k, err := registry.OpenKey(p.hive, p.path, registry.READ)
		if err != nil {
			continue
		}
		subkeys, _ := k.ReadSubKeyNames(-1)
		for _, sub := range subkeys {
			sk, err := registry.OpenKey(k, sub, registry.READ)
			if err != nil {
				continue
			}
			name, _, _ := sk.GetStringValue("DisplayName")
			version, _, _ := sk.GetStringValue("DisplayVersion")
			publisher, _, _ := sk.GetStringValue("Publisher")
			date, _, _ := sk.GetStringValue("InstallDate")
			sk.Close()
			if name == "" || seen[name+version] {
				continue
			}
			seen[name+version] = true
			entries = append(entries, SoftwareEntry{Name: clean(name), Version: clean(version), Publisher: clean(publisher), InstallDate: clean(date)})
		}
		k.Close()
	}
	return entries
}

// ══════════════════════════════════════════════════════════════
// HARDWARE HASH
// ══════════════════════════════════════════════════════════════

func generateHardwareHash(inv *HardwareInventory) string {
	parts := []string{"BIOS:" + inv.BIOS.SerialNumber, "BB:" + inv.BaseBoard.SerialNumber, "CPU:" + inv.CPU.ProcessorId}
	ramParts := []string{}
	for _, r := range inv.RAM {
		sn := clean(r.SerialNumber)
		if sn != "" && sn != "00000000" {
			ramParts = append(ramParts, fmt.Sprintf("RAM:%s|%s", r.Slot, sn))
		}
	}
	sort.Strings(ramParts)
	diskParts := []string{}
	for _, d := range inv.Disks {
		if d.SerialNumber != "" {
			diskParts = append(diskParts, "DISK:"+d.SerialNumber)
		}
	}
	sort.Strings(diskParts)
	parts = append(parts, ramParts...)
	parts = append(parts, diskParts...)
	h := sha256.Sum256([]byte(strings.Join(parts, "|")))
	return hex.EncodeToString(h[:])
}

// ══════════════════════════════════════════════════════════════
// COLLECT INVENTORY
// ══════════════════════════════════════════════════════════════

func collectInventory(prevHash string) *HardwareInventory {
	hostname, _ := os.Hostname()
	inv := &HardwareInventory{AgentVersion: AgentVersion, CollectedAt: time.Now().UTC(), Hostname: hostname, PrevHash: prevHash}
	inv.System = querySystem()
	inv.BIOS = queryBIOS()
	inv.BaseBoard = queryBaseBoard()
	inv.Chassis = queryChassis()
	inv.CPU = queryCPU()
	inv.RAM, inv.TotalRAM_MB = queryRAM()
	inv.TotalRAM_GB = float64(inv.TotalRAM_MB) / 1024
	inv.Disks = queryDisks()
	inv.GPUs = queryGPUs()
	inv.Network = queryNetwork()
	inv.Audio = queryAudio()
	inv.Monitors = queryMonitors()
	inv.Battery = queryBattery()
	inv.OpticalDrives = queryOpticalDrives()
	inv.Printers = queryPrinters()
	inv.Software = querySoftware()
	var osInfo []Win32_OperatingSystem
	if wmi.Query("SELECT * FROM Win32_OperatingSystem", &osInfo) == nil && len(osInfo) > 0 {
		inv.OS = clean(osInfo[0].Caption)
		inv.OSVersion = clean(osInfo[0].Version)
		inv.OSArch = clean(osInfo[0].OSArchitecture)
		inv.OSBuild = clean(osInfo[0].BuildNumber)
		inv.RegisteredUser = clean(osInfo[0].RegisteredUser)
	}
	inv.HardwareHash = generateHardwareHash(inv)
	inv.HashChanged = prevHash != "" && prevHash != inv.HardwareHash
	return inv
}

// ══════════════════════════════════════════════════════════════
// TELEMETRIA — usa GlobalMemoryStatusEx para RAM (confiável)
// ══════════════════════════════════════════════════════════════

func collectTelemetry(machineID string) Telemetry {
	tel := Telemetry{MachineID: machineID, Timestamp: time.Now().UTC(), DiskVolumes: make(map[string]float64)}

	// CPU
	var procs []Win32_PerfFormattedData_PerfOS_Processor
	if wmi.Query(`SELECT Name, PercentProcessorTime FROM Win32_PerfFormattedData_PerfOS_Processor WHERE Name='_Total'`, &procs) == nil && len(procs) > 0 {
		tel.CPUUsagePct = float64(procs[0].PercentProcessorTime)
	}

	// RAM via GlobalMemoryStatusEx
	tel.RAMTotalMB, tel.RAMUsedMB, tel.RAMUsagePct = getMemoryStatus()

	// Disco — uso por volume (C:, D:)
	var disks []Win32_LogicalDisk
	if wmi.Query("SELECT DeviceID, Size, FreeSpace FROM Win32_LogicalDisk WHERE DriveType=3", &disks) == nil {
		for _, d := range disks {
			if d.Size > 0 {
				tel.DiskVolumes[d.DeviceID] = float64(d.Size-d.FreeSpace) / float64(d.Size) * 100
			}
		}
	}

	// Rede — KB/s enviados e recebidos (soma todos os adaptadores ativos)
	var nics []Win32_PerfFormattedData_Tcpip_NetworkInterface
	if wmi.Query("SELECT Name, BytesSentPerSec, BytesReceivedPerSec FROM Win32_PerfFormattedData_Tcpip_NetworkInterface", &nics) == nil {
		var sent, recv uint64
		for _, n := range nics {
			if strings.Contains(n.Name, "Loopback") || strings.Contains(n.Name, "Teredo") || strings.Contains(n.Name, "isatap") {
				continue
			}
			sent += n.BytesSentPerSec
			recv += n.BytesReceivedPerSec
		}
		tel.NetworkSentKbps = float64(sent) / 1024
		tel.NetworkRecvKbps = float64(recv) / 1024
	}

	// Disco I/O — MB/s leitura e escrita
	var diskIO []Win32_PerfFormattedData_PerfDisk_PhysicalDisk
	if wmi.Query(`SELECT Name, DiskReadBytesPersec, DiskWriteBytesPersec FROM Win32_PerfFormattedData_PerfDisk_PhysicalDisk WHERE Name='_Total'`, &diskIO) == nil && len(diskIO) > 0 {
		tel.DiskReadMbps = float64(diskIO[0].DiskReadBytesPersec) / (1024 * 1024)
		tel.DiskWriteMbps = float64(diskIO[0].DiskWriteBytesPersec) / (1024 * 1024)
	}

	// Bateria
	var bat []Win32_Battery
	if wmi.Query("SELECT EstimatedChargeRemaining FROM Win32_Battery", &bat) == nil && len(bat) > 0 {
		pct := bat[0].EstimatedChargeRemaining
		tel.BatteryPct = &pct
	}

	log.Printf("[TEL] CPU:%.0f%% RAM:%.0f%% Net:↑%.1f↓%.1f KB/s Disk:R%.2f W%.2f MB/s",
		tel.CPUUsagePct, tel.RAMUsagePct, tel.NetworkSentKbps, tel.NetworkRecvKbps, tel.DiskReadMbps, tel.DiskWriteMbps)
	return tel
}

// ══════════════════════════════════════════════════════════════
// USB CONTROL
// ══════════════════════════════════════════════════════════════

func setUSBStorage(block bool) {
	k, err := registry.OpenKey(registry.LOCAL_MACHINE, `SYSTEM\CurrentControlSet\Services\USBSTOR`, registry.SET_VALUE)
	if err != nil {
		return
	}
	defer k.Close()
	start := uint32(3)
	if block {
		start = 4
	}
	k.SetDWordValue("Start", start)
}

// ══════════════════════════════════════════════════════════════
// AGENT
// ══════════════════════════════════════════════════════════════

type Agent struct {
	serverURL string
	machineID string
	apiKey    string
	mu        sync.Mutex
	conn      *websocket.Conn
	prevHash  string
	offlineQ  [][]byte
}

func (a *Agent) send(msg interface{}) {
	data, _ := json.Marshal(msg)
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.conn == nil {
		if len(a.offlineQ) < 500 {
			a.offlineQ = append(a.offlineQ, data)
		}
		return
	}
	a.conn.WriteMessage(websocket.TextMessage, data)
}

func (a *Agent) connect(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		default:
		}
		hdr := http.Header{"X-Machine-ID": {a.machineID}, "X-API-Key": {a.apiKey}, "X-Agent-Ver": {AgentVersion}}
		conn, _, err := websocket.DefaultDialer.DialContext(ctx, a.serverURL, hdr)
		if err != nil {
			log.Printf("[WS] failed, retry in %s: %v", ReconnectWait, err)
			time.Sleep(ReconnectWait)
			continue
		}
		log.Printf("[WS] connected to %s", a.serverURL)
		a.mu.Lock()
		a.conn = conn
		queue := a.offlineQ
		a.offlineQ = nil
		a.mu.Unlock()
		for _, msg := range queue {
			conn.WriteMessage(websocket.TextMessage, msg)
		}
		a.readLoop(ctx, conn)
		a.mu.Lock()
		a.conn = nil
		a.mu.Unlock()
		time.Sleep(ReconnectWait)
	}
}

func (a *Agent) readLoop(ctx context.Context, conn *websocket.Conn) {
	for {
		_, msg, err := conn.ReadMessage()
		if err != nil {
			return
		}
		var cmd map[string]json.RawMessage
		if err := json.Unmarshal(msg, &cmd); err != nil {
			continue
		}
		var t string
		json.Unmarshal(cmd["type"], &t)
		switch t {
		case "block_usb":
			setUSBStorage(true)
			log.Println("[CMD] USB bloqueado")
		case "unblock_usb":
			setUSBStorage(false)
			log.Println("[CMD] USB desbloqueado")
		case "ping":
			a.send(map[string]string{"type": "pong"})
		}
	}
}

func (a *Agent) inventoryLoop(ctx context.Context) {
	send := func() {
		log.Println("[INV] Coletando inventário completo...")
		inv := collectInventory(a.prevHash)
		if inv.HashChanged {
			log.Printf("[HASH] hardware alterado: %s -> %s", a.prevHash[:8], inv.HardwareHash[:8])
		}
		a.prevHash = inv.HardwareHash
		a.send(map[string]interface{}{"type": "inventory", "payload": inv})
		ramType := ""
		if len(inv.RAM) > 0 {
			ramType = inv.RAM[0].Type
		}
		log.Printf("[INV] OK — %s | %s | RAM: %.0fGB %s | GPU: %d | Net: %d | Audio: %d | Discos: %d | Software: %d",
			inv.Hostname, inv.System.Model, inv.TotalRAM_GB, ramType, len(inv.GPUs), len(inv.Network), len(inv.Audio), len(inv.Disks), len(inv.Software))
	}
	send()
	tick := time.NewTicker(InventoryEvery)
	defer tick.Stop()
	for {
		select {
		case <-tick.C:
			send()
		case <-ctx.Done():
			return
		}
	}
}

func (a *Agent) telemetryLoop(ctx context.Context) {
	tick := time.NewTicker(TelemetryEvery)
	defer tick.Stop()
	for {
		select {
		case <-tick.C:
			tel := collectTelemetry(a.machineID)
			a.send(map[string]interface{}{"type": "telemetry", "payload": tel})
		case <-ctx.Done():
			return
		}
	}
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	log.SetFlags(log.Ldate | log.Ltime | log.Lmicroseconds)
	log.Printf("Spektr Agent v%s starting", AgentVersion)
	agent := &Agent{
		serverURL: getEnv("SPEKTR_SERVER", "wss://api.spektr.io/ws"),
		machineID: getEnv("SPEKTR_MACHINE_ID", ""),
		apiKey:    getEnv("SPEKTR_API_KEY", ""),
	}
	if agent.machineID == "" || agent.apiKey == "" {
		log.Fatal("SPEKTR_MACHINE_ID e SPEKTR_API_KEY sao obrigatorios")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go agent.connect(ctx)
	go agent.inventoryLoop(ctx)
	go agent.telemetryLoop(ctx)
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
	log.Println("Spektr Agent shutting down gracefully")
	cancel()
	time.Sleep(2 * time.Second)
}
