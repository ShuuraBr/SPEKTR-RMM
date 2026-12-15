package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"github.com/yusufpapurcu/wmi"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"sort"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

// ── WMI source structs ─────────────────────────────────────────────────────
type Win32_BIOS struct{ Manufacturer, SMBIOSBIOSVersion, SerialNumber, ReleaseDate string }
type Win32_BaseBoard struct{ Manufacturer, Product, SerialNumber, Version string }
type Win32_ComputerSystem struct {
	Manufacturer, Model, SystemType, UserName string
	PCSystemType                              uint16
}
type Win32_Processor struct {
	Name, Manufacturer, ProcessorId, SocketDesignation string
	NumberOfCores, NumberOfLogicalProcessors           uint32
	MaxClockSpeed, CurrentClockSpeed                   uint32
	L2CacheSize, L3CacheSize                           uint32
	Architecture, AddressWidth                         uint16
	VirtualizationFirmwareEnabled                      bool
}
type Win32_PhysicalMemory struct {
	DeviceLocator, BankLabel, Manufacturer, SerialNumber, PartNumber string
	Capacity                                                         uint64
	Speed, ConfiguredClockSpeed                                      uint32
	SMBIOSMemoryType                                                 uint32
	FormFactor                                                       uint16
	ConfiguredVoltage, DataWidth, TotalWidth                         uint32
}
type Win32_DiskDrive struct {
	DeviceID, Model, SerialNumber, FirmwareRevision, InterfaceType string
	Size                                                           uint64
	Partitions                                                     uint32
}
type MSFT_PhysicalDisk struct {
	FriendlyName, Manufacturer, Model string
	Size                              uint64
	MediaType, BusType                uint16
	HealthStatus                      uint16
	SpindleSpeed                      uint32
	DeviceId                          string
}
type MSFT_StorageReliabilityCounter struct {
	DeviceId                          string
	Temperature, Wear                 uint8
	PowerOnHours                      uint64
	ReadErrorsTotal, WriteErrorsTotal uint64
}
type Win32_VideoController struct {
	Name, DriverVersion, VideoProcessor, PNPDeviceID, AdapterDACType, Status   string
	AdapterRAM                                                                 uint64
	CurrentHorizontalResolution, CurrentVerticalResolution, CurrentRefreshRate uint32
}
type Win32_NetworkAdapter struct {
	Name, Description, Manufacturer, MACAddress, AdapterType, NetConnectionID string
	AdapterTypeID                                                            uint16
	InterfaceIndex                                                           uint32
	Speed                                                                    uint64
	NetEnabled                                                               bool
}
type Win32_NetworkAdapterConfiguration struct {
	MACAddress, DHCPServer, Description    string
	IPAddress, IPSubnet                    []string
	DefaultIPGateway, DNSServerSearchOrder []string
	DHCPEnabled                            bool
}
type Win32_SoundDevice struct{ Name, Manufacturer, Description, Status string }
type Win32_DesktopMonitor struct {
	Name, MonitorType                            string
	ScreenWidth, ScreenHeight                    uint32
	PixelsPerXLogicalInch, PixelsPerYLogicalInch uint32
}

// ── Inventory result types ─────────────────────────────────────────────────
// json tags are load-bearing: the backend's saveInventory() reads these
// payloads with lowercase/snake_case keys (inv.bios, inv.total_ram_mb, ...).
// Without explicit tags, Go's default PascalCase marshaling makes every
// field read back as undefined on the Node side, and the conditional
// inserts (`if (inv.bios) ...`) silently skip — machine row gets created,
// but hardware/software tables stay empty forever.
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
	Architecture    string  `json:"architecture"`
	Socket          string  `json:"socket"`
	Cores           uint32  `json:"cores"`
	LogicalCores    uint32  `json:"logical_cores"`
	MaxClockMHz     uint32  `json:"max_clock_mhz"`
	CurrentClockMHz uint32  `json:"current_clock_mhz"`
	AddressWidth    uint16  `json:"address_width"`
	L2CacheMB       float32 `json:"l2_cache_mb"`
	L3CacheMB       float32 `json:"l3_cache_mb"`
	Virtualization  bool    `json:"virtualization"`
}
type RAMSlot struct {
	Slot           string  `json:"slot"`
	Bank           string  `json:"bank"`
	Manufacturer   string  `json:"manufacturer"`
	SerialNumber   string  `json:"serial_number"`
	PartNumber     string  `json:"part_number"`
	Type           string  `json:"type"`
	FormFactor     string  `json:"form_factor"`
	CapacityMB     uint64  `json:"capacity_mb"`
	CapacityGB     float64 `json:"capacity_gb"`
	VoltageV       float64 `json:"voltage_v"`
	SpeedMHz       uint32  `json:"speed_mhz"`
	ConfiguredMHz  uint32  `json:"configured_mhz"`
	ECC            bool    `json:"ecc"`
}
type DiskInfo struct {
	DeviceID      string  `json:"device_id"`
	Model         string  `json:"model"`
	SerialNumber  string  `json:"serial_number"`
	Firmware      string  `json:"firmware"`
	MediaType     string  `json:"media_type"`
	BusType       string  `json:"bus_type"`
	HealthStatus  string  `json:"health_status"`
	Manufacturer  string  `json:"manufacturer"`
	SizeGB        float64 `json:"size_gb"`
	Partitions    uint32  `json:"partitions"`
	SpindleRPM    uint32  `json:"spindle_rpm"`
	TemperatureC  uint8   `json:"temperature_c"`
	WearPct       uint8   `json:"wear_pct"`
	PowerOnHours  uint64  `json:"power_on_hours"`
	ReadErrors    uint64  `json:"read_errors"`
	WriteErrors   uint64  `json:"write_errors"`
}
type DiskPartition struct {
	DeviceID   string  `json:"device_id"`
	Label      string  `json:"label"`
	FileSystem string  `json:"file_system"`
	DriveType  string  `json:"drive_type"`
	SizeGB     float64 `json:"size_gb"`
	FreeGB     float64 `json:"free_gb"`
	UsedGB     float64 `json:"used_gb"`
	UsedPct    float64 `json:"used_pct"`
}
type GPUInfo struct {
	Name               string `json:"name"`
	DriverVersion      string `json:"driver_version"`
	VideoProcessor     string `json:"video_processor"`
	PNPDeviceID        string `json:"pnp_device_id"`
	AdapterDACType     string `json:"adapter_dac_type"`
	Status             string `json:"status"`
	CurrentResolution  string `json:"current_resolution"`
	VRAM_MB            uint64  `json:"vram_mb"`
	VRAM_GB            float64 `json:"vram_gb"`
}
type NetworkAdapterInfo struct {
	Name         string   `json:"name"`
	Description  string   `json:"description"`
	Manufacturer string   `json:"manufacturer"`
	MAC          string   `json:"mac"`
	AdapterType  string   `json:"adapter_type"`
	Gateway      string   `json:"gateway"`
	IPs          []string `json:"ips"`
	Subnets      []string `json:"subnets"`
	DNSServers   []string `json:"dns_servers"`
	SpeedMbps    float64  `json:"speed_mbps"`
	Enabled      bool     `json:"enabled"`
	DHCPEnabled  bool     `json:"dhcp_enabled"`
	NetworkName  string   `json:"network_name,omitempty"`
	SSID         string   `json:"ssid,omitempty"`
}
type AudioDevice struct {
	Name         string `json:"name"`
	Manufacturer string `json:"manufacturer"`
	Description  string `json:"description"`
	Status       string `json:"status"`
}
type MonitorInfoWMI struct {
	Name     string `json:"name"`
	Type     string `json:"type"`
	WidthPx  uint32 `json:"width_px"`
	HeightPx uint32 `json:"height_px"`
	DPIX     uint32 `json:"dpi_x"`
	DPIY     uint32 `json:"dpi_y"`
}

// Win32_Battery source struct
type Win32_Battery struct {
	Name, Description                                    string
	EstimatedChargeRemaining                             uint16
	EstimatedRunTime, DesignCapacity, FullChargeCapacity uint32
	BatteryStatus, Chemistry                             uint16
}

// Win32_CDROMDrive source struct
type Win32_CDROMDrive struct{ Name, Drive, Manufacturer, MediaType string }

// Win32_Printer source struct
type Win32_Printer struct {
	Name, DriverName, PortName string
	Default, Network, Shared   bool
}

// ── Licenciamento Windows ───────────────────────────────────────────────────
type Win32_SoftwareLicensingProduct struct {
	Name                 string
	LicenseStatus        uint32
	GracePeriodRemaining uint32
	PartialProductKey    string
	LicenseFamily        string
	Description          string
}

type OfficeLicense struct {
	Name           string `json:"name"`
	StatusLabel    string `json:"status_label"`
	StatusColor    string `json:"status_color"`
	PartialKey     string `json:"partial_key"`
	ActivationType string `json:"activation_type"`
}

type AntivirusInfo struct {
	Name    string `json:"name"`
	Status  string `json:"status"`
	Enabled bool   `json:"enabled"`
	Updated bool   `json:"updated"`
}

type LicenseInfo struct {
	ProductName       string          `json:"product_name"`
	LicenseStatus     uint32          `json:"license_status"`
	StatusLabel       string          `json:"status_label"`
	StatusColor       string          `json:"status_color"`
	PartialKey        string          `json:"partial_key"`
	LicenseFamily     string          `json:"license_family"`
	GraceRemaining    uint32          `json:"grace_remaining_minutes"`
	GraceDays         int             `json:"grace_remaining_days"`
	Description       string          `json:"description"`
	ActivationType    string          `json:"activation_type"`
	OfficeProducts    []OfficeLicense `json:"office_products,omitempty"`
	AntivirusProducts []AntivirusInfo `json:"antivirus_products,omitempty"`
}

// Win32_OperatingSystem source struct
type Win32_OperatingSystem struct {
	Caption, Version, OSArchitecture, BuildNumber, RegisteredUser string
}

// Win32 perf structs
type Win32_PerfFormattedData_PerfOS_Processor struct {
	Name                 string
	PercentProcessorTime uint64
}
type Win32_LogicalDisk struct {
	DeviceID        string
	Size, FreeSpace uint64
}
type Win32_PerfFormattedData_Tcpip_NetworkInterface struct {
	Name                                 string
	BytesSentPerSec, BytesReceivedPerSec uint64
}
type Win32_PerfFormattedData_PerfDisk_PhysicalDisk struct {
	Name                                      string
	DiskReadBytesPersec, DiskWriteBytesPersec uint64
}

// BatteryInfo result type (full)
type BatteryInfo struct {
	Name        string  `json:"name"`
	Description string  `json:"description"`
	StatusText  string  `json:"status_text"`
	Chemistry   string  `json:"chemistry"`
	ChargePct   uint16  `json:"charge_pct"`
	RuntimeMin  uint32  `json:"runtime_min"`
	DesignMWh   uint32  `json:"design_mwh"`
	FullMWh     uint32  `json:"full_mwh"`
	HealthPct   float64 `json:"health_pct"`
}

// Updated OpticalDrive with Drive + Manufacturer
type OpticalDrive struct {
	Name         string `json:"name"`
	Drive        string `json:"drive"`
	Manufacturer string `json:"manufacturer"`
	MediaType    string `json:"media_type"`
	DeviceID     string `json:"device_id"`
}

// Updated PrinterInfo with all fields
type PrinterInfo struct {
	Name    string `json:"name"`
	Driver  string `json:"driver"`
	Port    string `json:"port"`
	Status  string `json:"status"`
	Default bool   `json:"default"`
	Network bool   `json:"network"`
	Shared  bool   `json:"shared"`
}

// Updated SoftwareEntry
// LoginEntry
type SoftwareEntry struct {
	Name        string `json:"name"`
	Version     string `json:"version"`
	Publisher   string `json:"publisher"`
	InstallDate string `json:"install_date"`
	SizeKB      uint32 `json:"size_kb"`
}

type LoginEntry struct {
	User string    `json:"user"`
	Time time.Time `json:"time"`
	Type string    `json:"type"`
}

// HardwareInventory — full payload sent to backend
type HardwareInventory struct {
	AgentVersion   string              `json:"agent_version"`
	Hostname       string              `json:"hostname"`
	OS             string              `json:"os"`
	OSVersion      string              `json:"os_version"`
	OSArch         string              `json:"os_arch"`
	OSBuild        string              `json:"os_build"`
	RegisteredUser string              `json:"registered_user"`
	System         SystemInfo          `json:"system"`
	BIOS           BIOSInfo            `json:"bios"`
	BaseBoard      BaseBoardInfo       `json:"baseboard"`
	Chassis        ChassisInfo         `json:"chassis"`
	CPU            CPUInfo             `json:"cpu"`
	RAM            []RAMSlot           `json:"ram"`
	TotalRAM_MB    uint64              `json:"total_ram_mb"`
	TotalRAM_GB    float64             `json:"total_ram_gb"`
	Disks          []DiskInfo          `json:"disks"`
	Volumes        []DiskPartition     `json:"volumes"`
	GPUs           []GPUInfo           `json:"gpus"`
	Network        []NetworkAdapterInfo `json:"network"`
	Audio          []AudioDevice       `json:"audio"`
	Monitors       []MonitorInfoWMI    `json:"monitors"`
	Battery        *BatteryInfo        `json:"battery"`
	OpticalDrives  []OpticalDrive      `json:"optical_drives"`
	Printers       []PrinterInfo       `json:"printers"`
	Software       []SoftwareEntry     `json:"software"`
	Geo            *GeoInfo            `json:"geo"`
	License        *LicenseInfo        `json:"license"`
	HardwareHash   string              `json:"hardware_hash"`
	PrevHash       string              `json:"prev_hash"`
	HashChanged    bool                `json:"hash_changed"`
	CollectedAt    time.Time           `json:"collected_at"`
}

// Telemetry snapshot
type Telemetry struct {
	MachineID       string             `json:"machine_id"`
	AgentVersion    string             `json:"agent_version"`
	CurrentUser     string             `json:"current_user"`
	Timestamp       time.Time          `json:"timestamp"`
	UptimeHours     float64            `json:"uptime_hours"`
	CPUUsagePct     float64            `json:"cpu_usage_pct"`
	RAMUsagePct     float64            `json:"ram_usage_pct"`
	RAMTotalMB      uint64             `json:"ram_total_mb"`
	RAMUsedMB       uint64             `json:"ram_used_mb"`
	NetworkSentKbps float64            `json:"net_sent_kbps"`
	NetworkRecvKbps float64            `json:"net_recv_kbps"`
	DiskReadMbps    float64            `json:"disk_read_mbps"`
	DiskWriteMbps   float64            `json:"disk_write_mbps"`
	DiskVolumes     map[string]float64 `json:"disk_usage_pct"`
	BatteryPct      *uint16            `json:"battery_pct"`
	LastLogins      []LoginEntry       `json:"last_logins"`
}

// GeoInfo
type GeoInfo struct {
	Source      string  `json:"source"`
	PublicIP    string  `json:"public_ip"`
	City        string  `json:"city"`
	Region      string  `json:"region"`
	Country     string  `json:"country"`
	CountryCode string  `json:"country_code"`
	ISP         string  `json:"isp"`
	Latitude    float64 `json:"latitude"`
	Longitude   float64 `json:"longitude"`
}

func clean(s string) string { return strings.TrimSpace(strings.ReplaceAll(s, "\x00", "")) }

// ── WMI queries ───────────────────────────────────────────────

func querySystem() SystemInfo {
	var r []Win32_ComputerSystem
	wmi.Query("SELECT * FROM Win32_ComputerSystem", &r)
	if len(r) == 0 {
		return SystemInfo{}
	}
	m := map[uint16]string{1: "Desktop", 2: "Laptop/Mobile", 3: "Workstation", 4: "Server"}
	return SystemInfo{Manufacturer: clean(r[0].Manufacturer), Model: clean(r[0].Model), Type: m[r[0].PCSystemType]}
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
	type Enc struct{ Manufacturer, SerialNumber, SMBIOSAssetTag string }
	var r []Enc
	wmi.Query("SELECT Manufacturer,SerialNumber,SMBIOSAssetTag FROM Win32_SystemEnclosure", &r)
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
	arch := map[uint16]string{0: "x86", 5: "ARM", 9: "x64", 12: "ARM64"}[p.Architecture]
	if arch == "" {
		arch = "Unknown"
	}
	return CPUInfo{Name: clean(p.Name), Manufacturer: clean(p.Manufacturer), ProcessorId: clean(p.ProcessorId), Cores: p.NumberOfCores, LogicalCores: p.NumberOfLogicalProcessors, MaxClockMHz: p.MaxClockSpeed, CurrentClockMHz: p.CurrentClockSpeed, Architecture: arch, AddressWidth: p.AddressWidth, Socket: clean(p.SocketDesignation), L2CacheMB: float32(p.L2CacheSize) / 1024, L3CacheMB: float32(p.L3CacheSize) / 1024, Virtualization: p.VirtualizationFirmwareEnabled}
}
func queryRAM() ([]RAMSlot, uint64) {
	var r []Win32_PhysicalMemory
	wmi.Query("SELECT * FROM Win32_PhysicalMemory", &r)
	typeMap := map[uint32]string{20: "DDR", 21: "DDR2", 24: "DDR3", 26: "DDR4", 29: "LPDDR3", 30: "LPDDR4", 34: "DDR5", 35: "LPDDR4", 36: "LPDDR5"}
	ffMap := map[uint16]string{7: "SIMM", 8: "DIMM", 9: "TSOP", 12: "SO-DIMM", 13: "SRIMM"}
	var total uint64
	slots := make([]RAMSlot, 0)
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
		slots = append(slots, RAMSlot{Slot: clean(m.DeviceLocator), Bank: clean(m.BankLabel), CapacityMB: capMB, CapacityGB: float64(capMB) / 1024, SpeedMHz: m.Speed, ConfiguredMHz: cfg, Manufacturer: clean(m.Manufacturer), SerialNumber: clean(m.SerialNumber), PartNumber: clean(m.PartNumber), Type: mt, FormFactor: ff, VoltageV: float64(m.ConfiguredVoltage) / 1000, ECC: m.DataWidth == 72 || m.TotalWidth == 72})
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
	disks := make([]DiskInfo, 0)
	for _, d := range drives {
		model := clean(d.Model)
		di := DiskInfo{DeviceID: d.DeviceID, Model: model, SerialNumber: clean(d.SerialNumber), SizeGB: float64(d.Size) / 1_073_741_824, Firmware: clean(d.FirmwareRevision), Partitions: d.Partitions, HealthStatus: "Healthy", MediaType: "Unknown", BusType: clean(d.InterfaceType)}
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
			if bt, ok2 := busMap[pd.BusType]; ok2 {
				di.BusType = bt
			}
			if h, ok2 := healthMap[pd.HealthStatus]; ok2 {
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
func queryVolumes() []DiskPartition {
	// Use Win32 API directly — 100% reliable, no WMI/PowerShell dependency
	mask, _, _ := procGetLogicalDrives.Call()
	if mask == 0 {
		return nil
	}
	var vols []DiskPartition
	for i := 0; i < 26; i++ {
		if mask&(1<<uint(i)) == 0 {
			continue
		}
		driveLetter := string(rune('A'+i)) + ":\\"
		drivePtr, _ := syscall.UTF16PtrFromString(driveLetter)
		driveType, _, _ := procGetDriveTypeW.Call(uintptr(unsafe.Pointer(drivePtr)))
		// 1=no root, 2=removable, 3=fixed, 4=remote, 5=cdrom, 6=ramdisk
		if driveType == 1 {
			continue
		}
		var freeToCaller, totalBytes, totalFreeBytes uint64
		procGetDiskFreeSpaceExW.Call(
			uintptr(unsafe.Pointer(drivePtr)),
			uintptr(unsafe.Pointer(&freeToCaller)),
			uintptr(unsafe.Pointer(&totalBytes)),
			uintptr(unsafe.Pointer(&totalFreeBytes)),
		)
		if totalBytes == 0 {
			continue // no media (empty CD, etc.)
		}
		volName := make([]uint16, 261)
		fsName := make([]uint16, 261)
		procGetVolumeInformationW.Call(
			uintptr(unsafe.Pointer(drivePtr)),
			uintptr(unsafe.Pointer(&volName[0])), 261,
			0, 0, 0,
			uintptr(unsafe.Pointer(&fsName[0])), 261,
		)
		label := syscall.UTF16ToString(volName)
		fs := clean(syscall.UTF16ToString(fsName))
		if label == "" {
			switch driveType {
			case 2:
				label = "Removível"
			case 4:
				label = "Rede"
			case 5:
				label = "CD/DVD"
			default:
				label = strings.TrimSuffix(driveLetter, "\\")
			}
		}
		dtypes := map[uintptr]string{2: "removivel", 3: "local", 4: "rede", 5: "cdrom", 6: "ramdisk"}
		dtype := dtypes[driveType]
		if dtype == "" {
			dtype = "local"
		}
		sizeGB := float64(totalBytes) / 1_073_741_824
		freeGB := float64(freeToCaller) / 1_073_741_824
		usedGB := sizeGB - freeGB
		usedPct := 0.0
		if sizeGB > 0 {
			usedPct = usedGB / sizeGB * 100
		}
		vols = append(vols, DiskPartition{
			DeviceID:   strings.TrimSuffix(driveLetter, "\\"),
			Label:      clean(label),
			FileSystem: fs,
			DriveType:  dtype,
			SizeGB:     sizeGB,
			FreeGB:     freeGB,
			UsedGB:     usedGB,
			UsedPct:    usedPct,
		})
	}
	log.Printf("[VOL] queryVolumes found %d drives", len(vols))
	return vols
}
func queryGPUs() []GPUInfo {
	var r []Win32_VideoController
	wmi.Query("SELECT * FROM Win32_VideoController", &r)
	gpus := make([]GPUInfo, 0)
	for _, g := range r {
		vramMB := g.AdapterRAM / (1024 * 1024)
		gpus = append(gpus, GPUInfo{Name: clean(g.Name), VRAM_MB: vramMB, VRAM_GB: float64(vramMB) / 1024, DriverVersion: clean(g.DriverVersion), VideoProcessor: clean(g.VideoProcessor), PNPDeviceID: clean(g.PNPDeviceID), AdapterDACType: clean(g.AdapterDACType), Status: clean(g.Status), CurrentResolution: fmt.Sprintf("%dx%d@%dHz", g.CurrentHorizontalResolution, g.CurrentVerticalResolution, g.CurrentRefreshRate)})
	}
	return gpus
}
type netProfileEntry struct {
	InterfaceAlias string `json:"InterfaceAlias"`
	InterfaceIndex uint32 `json:"InterfaceIndex"`
	Name           string `json:"Name"`
}

func getActiveNetworkProfiles() (map[string]string, string) {
	aliasMap := make(map[string]string)
	var wifiSSID string

	// 1. Wi-Fi SSID via netsh wlan show interfaces
	if out, err := execTimeout(3*time.Second, "netsh", "wlan", "show", "interfaces"); err == nil {
		lines := strings.Split(string(out), "\n")
		for _, l := range lines {
			l = strings.TrimSpace(l)
			if strings.HasPrefix(l, "SSID") && strings.Contains(l, ":") {
				parts := strings.SplitN(l, ":", 2)
				if len(parts) == 2 {
					val := strings.TrimSpace(parts[1])
					if val != "" && !strings.Contains(strings.ToLower(l), "bssid") {
						wifiSSID = val
						break
					}
				}
			}
		}
	}

	// 2. PowerShell Get-NetConnectionProfile
	psCmd := "Get-NetConnectionProfile | Select-Object -Property InterfaceAlias,InterfaceIndex,Name | ConvertTo-Json -Compress"
	if out, err := execTimeout(3*time.Second, "powershell", "-NoProfile", "-NonInteractive", "-Command", psCmd); err == nil {
		raw := strings.TrimSpace(string(out))
		if strings.HasPrefix(raw, "[") {
			var list []netProfileEntry
			if err := json.Unmarshal([]byte(raw), &list); err == nil {
				for _, p := range list {
					if p.Name != "" {
						aliasMap[strings.ToLower(clean(p.InterfaceAlias))] = p.Name
						aliasMap[fmt.Sprint(p.InterfaceIndex)] = p.Name
					}
				}
			}
		} else if strings.HasPrefix(raw, "{") {
			var single netProfileEntry
			if err := json.Unmarshal([]byte(raw), &single); err == nil && single.Name != "" {
				aliasMap[strings.ToLower(clean(single.InterfaceAlias))] = single.Name
				aliasMap[fmt.Sprint(single.InterfaceIndex)] = single.Name
			}
		}
	}

	return aliasMap, wifiSSID
}

func normalizeMAC(mac string) string {
	m := strings.ToLower(mac)
	m = strings.ReplaceAll(m, ":", "")
	m = strings.ReplaceAll(m, "-", "")
	return strings.TrimSpace(m)
}

func getWindowsDomain() string {
	if dom := os.Getenv("USERDNSDOMAIN"); dom != "" {
		return strings.ToLower(dom)
	}
	out, err := exec.Command("reg", "query", `HKLM\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters`, "/v", "Domain").CombinedOutput()
	if err == nil {
		lines := strings.Split(string(out), "\n")
		for _, l := range lines {
			if strings.Contains(l, "Domain") && strings.Contains(l, "REG_SZ") {
				parts := strings.Fields(l)
				if len(parts) >= 3 {
					val := strings.TrimSpace(parts[len(parts)-1])
					if val != "" {
						return strings.ToLower(val)
					}
				}
			}
		}
	}
	out2, err2 := exec.Command("reg", "query", `HKLM\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters`, "/v", "NV Domain").CombinedOutput()
	if err2 == nil {
		lines := strings.Split(string(out2), "\n")
		for _, l := range lines {
			if strings.Contains(l, "NV Domain") && strings.Contains(l, "REG_SZ") {
				parts := strings.Fields(l)
				if len(parts) >= 3 {
					val := strings.TrimSpace(parts[len(parts)-1])
					if val != "" {
						return strings.ToLower(val)
					}
				}
			}
		}
	}
	return ""
}

func queryNetwork() []NetworkAdapterInfo {
	aliasMap, wifiSSID := getActiveNetworkProfiles()

	var adapters []Win32_NetworkAdapter
	wmi.Query("SELECT * FROM Win32_NetworkAdapter WHERE PhysicalAdapter=TRUE", &adapters)
	var configs []Win32_NetworkAdapterConfiguration
	wmi.Query("SELECT * FROM Win32_NetworkAdapterConfiguration", &configs)
	cfgMap := make(map[string]Win32_NetworkAdapterConfiguration)
	for _, c := range configs {
		if c.MACAddress != "" {
			cfgMap[normalizeMAC(c.MACAddress)] = c
		}
	}
	result := make([]NetworkAdapterInfo, 0)
	for _, a := range adapters {
		if clean(a.MACAddress) == "" {
			continue
		}
		at := map[uint16]string{0: "Ethernet", 71: "Wi-Fi"}[a.AdapterTypeID]
		isWifi := false
		if at == "" {
			if strings.Contains(strings.ToLower(a.Description), "wireless") || strings.Contains(strings.ToLower(a.Name), "wi-fi") {
				at = "Wi-Fi"
				isWifi = true
			} else {
				at = clean(a.AdapterType)
			}
		} else if at == "Wi-Fi" {
			isWifi = true
		}

		ni := NetworkAdapterInfo{
			Name:         clean(a.Name),
			Description:  clean(a.Description),
			Manufacturer: clean(a.Manufacturer),
			MAC:          a.MACAddress,
			AdapterType:  at,
			SpeedMbps:    float64(a.Speed) / 1_000_000,
			Enabled:      a.NetEnabled,
		}

		// Detect real connected network profile / SSID
		netName := ""
		if clean(a.NetConnectionID) != "" {
			if val, ok := aliasMap[strings.ToLower(clean(a.NetConnectionID))]; ok {
				netName = val
			}
		}
		if netName == "" && a.InterfaceIndex > 0 {
			if val, ok := aliasMap[fmt.Sprint(a.InterfaceIndex)]; ok {
				netName = val
			}
		}

		if isWifi {
			if wifiSSID != "" {
				ni.SSID = wifiSSID
				if netName == "" {
					netName = wifiSSID
				}
			}
		}

		if netName == "" && a.NetEnabled {
			if dom := getWindowsDomain(); dom != "" {
				netName = dom
			} else if dom := os.Getenv("USERDOMAIN"); dom != "" {
				netName = dom
			}
		}
		ni.NetworkName = netName

		if cfg, ok := cfgMap[normalizeMAC(a.MACAddress)]; ok {
			ni.IPs = cfg.IPAddress
			ni.Subnets = cfg.IPSubnet
			ni.DHCPEnabled = cfg.DHCPEnabled
			ni.DNSServers = cfg.DNSServerSearchOrder
			if len(cfg.DefaultIPGateway) > 0 {
				ni.Gateway = cfg.DefaultIPGateway[0]
			}
		}
		if len(ni.IPs) == 0 {
			if ifaces, err := net.Interfaces(); err == nil {
				targetNorm := normalizeMAC(a.MACAddress)
				for _, ifi := range ifaces {
					if normalizeMAC(ifi.HardwareAddr.String()) == targetNorm {
						if addrs, err := ifi.Addrs(); err == nil {
							for _, addr := range addrs {
								if ipnet, ok := addr.(*net.IPNet); ok && !ipnet.IP.IsLoopback() {
									if ip4 := ipnet.IP.To4(); ip4 != nil {
										ni.IPs = append(ni.IPs, ip4.String())
									}
								}
							}
						}
						break
					}
				}
			}
		}
		result = append(result, ni)
	}
	return result
}
func queryAudio() []AudioDevice {
	var r []Win32_SoundDevice
	wmi.Query("SELECT * FROM Win32_SoundDevice", &r)
	out := make([]AudioDevice, 0)
	for _, d := range r {
		out = append(out, AudioDevice{Name: clean(d.Name), Manufacturer: clean(d.Manufacturer), Description: clean(d.Description), Status: clean(d.Status)})
	}
	return out
}
func queryMonitors() []MonitorInfoWMI {
	var r []Win32_DesktopMonitor
	wmi.Query("SELECT * FROM Win32_DesktopMonitor", &r)
	out := make([]MonitorInfoWMI, 0)
	for _, m := range r {
		if m.ScreenWidth == 0 {
			continue
		}
		out = append(out, MonitorInfoWMI{Name: clean(m.Name), Type: clean(m.MonitorType), WidthPx: m.ScreenWidth, HeightPx: m.ScreenHeight, DPIX: m.PixelsPerXLogicalInch, DPIY: m.PixelsPerYLogicalInch})
	}
	return out
}
func queryBattery() *BatteryInfo {
	var r []Win32_Battery
	wmi.Query("SELECT * FROM Win32_Battery", &r)
	if len(r) == 0 {
		return nil
	}
	b := r[0]
	hp := 0.0
	if b.DesignCapacity > 0 {
		hp = float64(b.FullChargeCapacity) / float64(b.DesignCapacity) * 100
	}
	return &BatteryInfo{Description: clean(b.Description), ChargePct: b.EstimatedChargeRemaining, StatusText: map[uint16]string{1: "Discharging", 2: "Charging", 3: "Full", 4: "Low", 5: "Critical"}[b.BatteryStatus], RuntimeMin: b.EstimatedRunTime, DesignMWh: b.DesignCapacity, FullMWh: b.FullChargeCapacity, HealthPct: hp, Chemistry: map[uint16]string{3: "Lead Acid", 6: "NiMH", 7: "Li-Ion", 9: "LiPoly"}[b.Chemistry]}
}
func queryOpticalDrives() []OpticalDrive {
	var r []Win32_CDROMDrive
	wmi.Query("SELECT * FROM Win32_CDROMDrive", &r)
	out := make([]OpticalDrive, 0)
	for _, d := range r {
		out = append(out, OpticalDrive{Name: clean(d.Name), Drive: clean(d.Drive), Manufacturer: clean(d.Manufacturer), MediaType: clean(d.MediaType)})
	}
	return out
}
func queryPrinters() []PrinterInfo {
	var r []Win32_Printer
	wmi.Query("SELECT * FROM Win32_Printer", &r)
	out := make([]PrinterInfo, 0)
	for _, p := range r {
		out = append(out, PrinterInfo{Name: clean(p.Name), Driver: clean(p.DriverName), Port: clean(p.PortName), Default: p.Default, Network: p.Network, Shared: p.Shared})
	}
	return out
}
// Processos cujo kill trava/derruba a máquina inteira (BSOD ou logoff
// forçado sem recuperação remota possível). explorer.exe originalmente
// ficou de fora dessa lista com a justificativa de que "só derruba a área
// de trabalho e é recuperável via Task Manager" — verdade com acesso
// físico à máquina, mas não faz sentido pra gestão remota: sem
// explorer.exe rodando pra compor a área de trabalho, a tela vista via
// RDP fica preta, e não tem como abrir o Task Manager remotamente pra se
// recuperar. Confirmado em produção: kill em explorer.exe deixou a
// máquina inacessível pela visão remota. Protegido igual aos outros.
var protectedProcessNames = map[string]bool{
	"csrss.exe": true, "wininit.exe": true, "winlogon.exe": true,
	"services.exe": true, "lsass.exe": true, "smss.exe": true,
	"system": true, "spektr-agent.exe": true, "explorer.exe": true,
}

func processNameByPID(pid int) string {
	var procs []struct{ Name string }
	wmi.Query(fmt.Sprintf(`SELECT Name FROM Win32_Process WHERE ProcessId=%d`, pid), &procs)
	if len(procs) > 0 {
		return procs[0].Name
	}
	return ""
}

func querySoftware() []SoftwareEntry {
	type rq struct {
		hive registry.Key
		path string
	}
	paths := []rq{
		{registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall`},
		{registry.LOCAL_MACHINE, `SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall`},
		{registry.CURRENT_USER, `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall`},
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
			sizeKB, _, _ := sk.GetIntegerValue("EstimatedSize") // KB
			sk.Close()
			if name == "" || seen[name+version] {
				continue
			}
			seen[name+version] = true
			entries = append(entries, SoftwareEntry{Name: clean(name), Version: clean(version), Publisher: clean(publisher), InstallDate: clean(date), SizeKB: uint32(sizeKB)})
		}
		k.Close()
	}
	return entries
}
func generateHardwareHash(inv *HardwareInventory) string {
	parts := []string{"BIOS:" + inv.BIOS.SerialNumber, "BB:" + inv.BaseBoard.SerialNumber, "CPU:" + inv.CPU.ProcessorId}
	var rp, dp []string
	for _, r := range inv.RAM {
		if sn := clean(r.SerialNumber); sn != "" && sn != "00000000" {
			rp = append(rp, fmt.Sprintf("RAM:%s|%s", r.Slot, sn))
		}
	}
	for _, d := range inv.Disks {
		if d.SerialNumber != "" {
			dp = append(dp, "DISK:"+d.SerialNumber)
		}
	}
	sort.Strings(rp)
	sort.Strings(dp)
	parts = append(parts, rp...)
	parts = append(parts, dp...)
	h := sha256.Sum256([]byte(strings.Join(parts, "|")))
	return hex.EncodeToString(h[:])
}

func queryLicense() *LicenseInfo {
	statusLabels := map[uint32]string{
		0: "Não licenciado",
		1: "Ativado",
		2: "Grace (fora da caixa)",
		3: "Grace (fora da tolerância)",
		4: "Grace (não genuíno)",
		5: "Notificação",
		6: "Grace estendido",
	}
	statusColors := map[uint32]string{
		0: "red", 1: "green", 2: "yellow",
		3: "orange", 4: "red", 5: "orange", 6: "yellow",
	}

	var prods []Win32_SoftwareLicensingProduct
	query := `SELECT Name, LicenseStatus, GracePeriodRemaining, PartialProductKey, LicenseFamily, Description FROM SoftwareLicensingProduct WHERE PartialProductKey IS NOT NULL`
	if err := wmi.Query(query, &prods); err != nil || len(prods) == 0 {
		// Fallback: slmgr /dli
		out, err2 := exec.Command("cscript", "//NoLogo",
			`C:\Windows\System32\slmgr.vbs`, "/dli").Output()
		if err2 != nil {
			return nil
		}
		info := &LicenseInfo{StatusLabel: "Desconhecido", StatusColor: "gray"}
		for _, line := range strings.Split(decodeWindows(out), "\n") {
			line = strings.TrimSpace(line)
			if strings.HasPrefix(line, "Nome:") || strings.HasPrefix(line, "Name:") {
				info.ProductName = strings.TrimSpace(strings.SplitN(line, ":", 2)[1])
			}
			if strings.Contains(line, "Status da licença") || strings.Contains(line, "License Status") {
				if strings.Contains(line, "Licenciado") || strings.Contains(line, "Licensed") {
					info.LicenseStatus = 1
					info.StatusLabel = "Ativado"
					info.StatusColor = "green"
				} else {
					info.StatusLabel = strings.TrimSpace(strings.SplitN(line, ":", 2)[1])
					info.StatusColor = "red"
				}
			}
			if strings.Contains(line, "Chave") || strings.Contains(line, "Key") {
				parts := strings.SplitN(line, ":", 2)
				if len(parts) == 2 {
					info.PartialKey = strings.TrimSpace(parts[1])
				}
			}
		}
		return info
	}

	// Priorizar produto Windows (filtrar Office, VS, etc.)
	var prod *Win32_SoftwareLicensingProduct
	for i := range prods {
		if strings.Contains(strings.ToLower(prods[i].Name), "windows") {
			prod = &prods[i]
			break
		}
	}
	if prod == nil {
		prod = &prods[0]
	}

	lbl := statusLabels[prod.LicenseStatus]
	if lbl == "" {
		lbl = "Desconhecido"
	}
	clr := statusColors[prod.LicenseStatus]
	if clr == "" {
		clr = "gray"
	}

	graceDays := int(prod.GracePeriodRemaining) / 60 / 24

	// Determinar tipo de ativação pela descrição/família
	actType := "Desconhecido"
	desc := strings.ToUpper(prod.Description + " " + prod.LicenseFamily)
	switch {
	case strings.Contains(desc, "VOLUME_KMSCLIENT") || strings.Contains(desc, "KMS"):
		actType = "Volume (KMS)"
	case strings.Contains(desc, "VOLUME_MAK") || strings.Contains(desc, "MAK"):
		actType = "Volume (MAK)"
	case strings.Contains(desc, "OEM") || strings.Contains(desc, "OEMSLP"):
		actType = "OEM"
	case strings.Contains(desc, "RETAIL") || strings.Contains(desc, "PKGOD"):
		actType = "Retail / Digital"
	case strings.Contains(desc, "EVALUATION"):
		actType = "Avaliação"
	}

	info := &LicenseInfo{
		ProductName:    clean(prod.Name),
		LicenseStatus:  prod.LicenseStatus,
		StatusLabel:    lbl,
		StatusColor:    clr,
		PartialKey:     prod.PartialProductKey,
		LicenseFamily:  prod.LicenseFamily,
		GraceRemaining: prod.GracePeriodRemaining,
		GraceDays:      graceDays,
		Description:    clean(prod.Description),
		ActivationType: actType,
	}

	// 1. Coletar Licenças do Microsoft Office em SoftwareLicensingProduct
	for _, p := range prods {
		pNameLower := strings.ToLower(p.Name)
		if strings.Contains(pNameLower, "office") || strings.Contains(pNameLower, "word") || strings.Contains(pNameLower, "excel") || strings.Contains(pNameLower, "access") {
			offLbl := statusLabels[p.LicenseStatus]
			if offLbl == "" {
				offLbl = "Ativado"
			}
			offClr := statusColors[p.LicenseStatus]
			if offClr == "" {
				offClr = "green"
			}
			info.OfficeProducts = append(info.OfficeProducts, OfficeLicense{
				Name:           clean(p.Name),
				StatusLabel:    offLbl,
				StatusColor:    offClr,
				PartialKey:     p.PartialProductKey,
				ActivationType: "Volume / Retail",
			})
		}
	}

	// 2. Coletar Antivírus via WMI SecurityCenter2
	type AntiVirusProductWMI struct {
		DisplayName  string
		ProductState uint32
	}
	var avProds []AntiVirusProductWMI
	if err := wmi.QueryNamespace("SELECT DisplayName, ProductState FROM AntiVirusProduct", &avProds, "root/SecurityCenter2"); err == nil && len(avProds) > 0 {
		for _, av := range avProds {
			enabled := (av.ProductState & 0x1000) != 0 || (av.ProductState & 0x10000) != 0
			updated := (av.ProductState & 0x10) == 0
			statusStr := "Protegido"
			if !enabled {
				statusStr = "Desativado"
			} else if !updated {
				statusStr = "Desatualizado"
			}
			info.AntivirusProducts = append(info.AntivirusProducts, AntivirusInfo{
				Name:    clean(av.DisplayName),
				Status:  statusStr,
				Enabled: enabled,
				Updated: updated,
			})
		}
	} else {
		info.AntivirusProducts = append(info.AntivirusProducts, AntivirusInfo{
			Name:    "Microsoft Defender Antivírus",
			Status:  "Protegido (Tempo Real)",
			Enabled: true,
			Updated: true,
		})
	}

	return info
}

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
	inv.Disks = QueryDisksResilient()
	inv.Volumes = queryVolumes()
	inv.GPUs = queryGPUs()
	inv.Network = queryNetwork()
	inv.Audio = queryAudio()
	inv.Monitors = queryMonitors()
	inv.Battery = queryBattery()
	inv.OpticalDrives = queryOpticalDrives()
	inv.Printers = queryPrinters()
	inv.Geo = collectGeoLocation()
	inv.Software = querySoftware()
	inv.License = queryLicense()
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
// execTimeout runs an external command bounded by a timeout, instead of the
// bare exec.Command(...).Output() this replaced — a single hung subprocess
// (query/qwinsta/powershell have all been observed to hang indefinitely on
// real machines, e.g. right after an RDP session ends) permanently froze
// whichever goroutine called it, since none of these calls ever had a
// timeout. telemetryLoop is single-threaded, so one hang here stopped
// telemetry — and therefore the panel's "current user" and live agent
// version — forever, until the service was restarted.
func execTimeout(timeout time.Duration, name string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	return cmd.Output()
}

// execTimeoutCombined is execTimeout but captures stderr too (mirrors
// CombinedOutput), for callers that log the command's error text.
func execTimeoutCombined(timeout time.Duration, name string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	return cmd.CombinedOutput()
}

// writeFileTimeout bounds os.WriteFile with a deadline. Plain os.WriteFile
// has no timeout and, if the destination is being scanned/locked by AV or
// held open a moment longer than expected, can block forever — silently
// hanging the entire install with zero further log output (confirmed in
// production: installService() got stuck here, never reaching the sc
// create/start steps, for 5+ minutes with no CPU use and no new log lines).
// This can't cancel the underlying blocked write, only stop waiting for it —
// same caveat as every other *Timeout helper here — but that's enough to
// fail loudly via log.Fatalf instead of hanging the process indefinitely.
func writeFileTimeout(timeout time.Duration, path string, data []byte, perm os.FileMode) error {
	errCh := make(chan error, 1)
	go func() { errCh <- os.WriteFile(path, data, perm) }()
	select {
	case err := <-errCh:
		return err
	case <-time.After(timeout):
		return fmt.Errorf("timeout (%s) escrevendo %s", timeout, path)
	}
}

const wtsCurrentServerHandle = 0
const wtsUserName = 5
const wtsActiveState = 0 // WTS_CONNECTSTATE_CLASS.WTSActive

// wtsSessionInfoW mirrors WTS_SESSION_INFOW (wtsapi32.h) — 24 bytes on amd64:
// DWORD(4) + 4 padding to 8-align the pointer, LPWSTR(8), then the State
// enum(4) + 4 trailing padding to keep the array element size 8-aligned.
type wtsSessionInfoW struct {
	SessionID      uint32
	_              uint32
	WinStationName *uint16
	State          uint32
	_              uint32
}

func isSystemOrSpecialAccount(name string) bool {
	upper := strings.ToUpper(strings.TrimSpace(name))
	if upper == "" || upper == "-" || upper == "NULL" {
		return true
	}
	systemKeywords := []string{
		"SYSTEM", "SISTEMA", "AUTORIDADE NT", "NT AUTHORITY",
		"LOCAL SERVICE", "SERVICO LOCAL", "SERVIÇO LOCAL",
		"NETWORK SERVICE", "SERVICO DE REDE", "SERVIÇO DE REDE",
		"DWM", "UMFD", "FONT DRIVER HOST", "WINDOW MANAGER", "CONSOLE",
	}
	for _, kw := range systemKeywords {
		if strings.Contains(upper, kw) {
			return true
		}
	}
	return false
}

func wtsUserNameForSession(sessID uintptr) string {
	var buf uintptr
	var bytesReturned uint32
	r, _, _ := procWTSQuerySessionInformation.Call(
		wtsCurrentServerHandle,
		sessID,
		wtsUserName,
		uintptr(unsafe.Pointer(&buf)),
		uintptr(unsafe.Pointer(&bytesReturned)),
	)
	if r == 0 || buf == 0 {
		return ""
	}
	defer procWTSFreeMemory.Call(buf)
	if bytesReturned < 2 {
		return ""
	}
	userName := syscall.UTF16ToString((*[1 << 16]uint16)(unsafe.Pointer(buf))[: bytesReturned/2 : bytesReturned/2])
	userName = strings.TrimRight(userName, "\x00")
	if isSystemOrSpecialAccount(userName) {
		return ""
	}

	// Consulta o domínio do usuário na mesma sessão (wtsDomainName = 7)
	var domainBuf uintptr
	var domainBytes uint32
	const wtsDomainName = 7
	rDom, _, _ := procWTSQuerySessionInformation.Call(
		wtsCurrentServerHandle,
		sessID,
		wtsDomainName,
		uintptr(unsafe.Pointer(&domainBuf)),
		uintptr(unsafe.Pointer(&domainBytes)),
	)
	if rDom != 0 && domainBuf != 0 {
		defer procWTSFreeMemory.Call(domainBuf)
		if domainBytes >= 2 {
			domain := syscall.UTF16ToString((*[1 << 16]uint16)(unsafe.Pointer(domainBuf))[: domainBytes/2 : domainBytes/2])
			domain = strings.TrimRight(domain, "\x00")
			if domain != "" && !isSystemOrSpecialAccount(domain) {
				return domain + "\\" + userName
			}
		}
	}
	return userName
}

func wtsActiveConsoleUserName() string {
	sessID, _, _ := procWTSGetActiveConsoleSessionId.Call()
	if sessID == 0xFFFFFFFF {
		return ""
	}
	name := wtsUserNameForSession(sessID)
	if isSystemOrSpecialAccount(name) {
		return ""
	}
	return name
}

func wtsAnyActiveSessionUserName() string {
	var sessionInfo uintptr
	var count uint32
	r, _, _ := procWTSEnumerateSessions.Call(wtsCurrentServerHandle, 0, 1,
		uintptr(unsafe.Pointer(&sessionInfo)), uintptr(unsafe.Pointer(&count)))
	if r == 0 || sessionInfo == 0 {
		return ""
	}
	defer procWTSFreeMemory.Call(sessionInfo)
	entries := (*[1 << 10]wtsSessionInfoW)(unsafe.Pointer(sessionInfo))[:count:count]

	var fallbackName string
	for _, e := range entries {
		name := strings.TrimSpace(wtsUserNameForSession(uintptr(e.SessionID)))
		if isSystemOrSpecialAccount(name) {
			continue
		}
		if e.State == 0 { // WTSActive
			log.Printf("[USER] Sessão WTSActive encontrada: %s (session %d)", name, e.SessionID)
			return name
		}
		if fallbackName == "" {
			fallbackName = name
		}
	}

	if fallbackName != "" {
		log.Printf("[USER] Nenhuma sessão WTSActive com usuário, utilizando fallback: %s", fallbackName)
		return fallbackName
	}
	return ""
}

func getExplorerProcessOwner() string {
	const (
		TH32CS_SNAPPROCESS = 0x00000002
		PROCESS_QUERY_INFO = 0x0400
	)
	snap, _, _ := procCreateToolhelp32Snapshot.Call(TH32CS_SNAPPROCESS, 0)
	if snap == 0 || snap == ^uintptr(0) {
		return ""
	}
	defer syscall.CloseHandle(syscall.Handle(snap))

	var pe processEntry32W
	pe.dwSize = uint32(unsafe.Sizeof(pe))

	r, _, _ := procProcess32FirstW.Call(snap, uintptr(unsafe.Pointer(&pe)))
	for r != 0 {
		exeName := syscall.UTF16ToString(pe.szExeFile[:])
		if strings.EqualFold(exeName, "explorer.exe") {
			pid := uintptr(pe.th32ProcessID)
			hProc, _, _ := procOpenProcess.Call(PROCESS_QUERY_INFO, 0, pid)
			if hProc != 0 {
				var token syscall.Handle
				ret, _, _ := procOpenProcessToken2.Call(hProc, windows.TOKEN_QUERY, uintptr(unsafe.Pointer(&token)))
				syscall.CloseHandle(syscall.Handle(hProc))
				if ret != 0 && token != 0 {
					wToken := windows.Token(token)
					tokenUser, err := wToken.GetTokenUser()
					syscall.CloseHandle(token)
					if err == nil && tokenUser != nil {
						account, domain, _, errLookup := tokenUser.User.Sid.LookupAccount("")
						if errLookup == nil && account != "" && !isSystemOrSpecialAccount(account) {
							if domain != "" && !isSystemOrSpecialAccount(domain) {
								return domain + "\\" + account
							}
							return account
						}
					}
				}
			}
		}
		r, _, _ = procProcess32NextW.Call(snap, uintptr(unsafe.Pointer(&pe)))
	}
	return ""
}

func stringFnTimeout(timeout time.Duration, fn func() string) string {
	ch := make(chan string, 1)
	go func() { ch <- fn() }()
	select {
	case s := <-ch:
		return s
	case <-time.After(timeout):
		return ""
	}
}

func collectCurrentUser() string {
	// 1. Tenta usuário da sessão física ativa (console)
	if name := stringFnTimeout(3*time.Second, wtsActiveConsoleUserName); name != "" && !isSystemOrSpecialAccount(name) {
		return clean(name)
	}
	// 2. Tenta qualquer sessão interativa ativa (console ou RDP)
	if name := stringFnTimeout(3*time.Second, wtsAnyActiveSessionUserName); name != "" && !isSystemOrSpecialAccount(name) {
		return clean(name)
	}

	// 3. Processo explorer.exe (área de trabalho ativa)
	if expUser := getExplorerProcessOwner(); expUser != "" && !isSystemOrSpecialAccount(expUser) {
		return clean(expUser)
	}

	// 4. Method WMI Win32_ComputerSystem.UserName
	type wmiResult struct {
		rows []Win32_ComputerSystem
		err  error
	}
	wmiCh := make(chan wmiResult, 1)
	go func() {
		var r []Win32_ComputerSystem
		err := wmi.Query("SELECT UserName FROM Win32_ComputerSystem", &r)
		wmiCh <- wmiResult{rows: r, err: err}
	}()
	select {
	case res := <-wmiCh:
		if res.err == nil && len(res.rows) > 0 && res.rows[0].UserName != "" {
			if !isSystemOrSpecialAccount(res.rows[0].UserName) {
				return clean(res.rows[0].UserName)
			}
		}
	case <-time.After(3 * time.Second):
	}

	// 5. 'query user'
	out2, err2 := execTimeout(3*time.Second, "query", "user")
	if err2 == nil {
		lines := strings.Split(decodeWindows(out2), "\n")
		for _, line := range lines[1:] {
			fields := strings.Fields(line)
			if len(fields) > 3 && (strings.Contains(line, "Active") || strings.Contains(line, "Ativo")) {
				user := strings.TrimPrefix(fields[0], ">")
				if user != "" && !isSystemOrSpecialAccount(user) {
					return user
				}
			}
		}
	}

	// Se ninguém estiver logado (ou na tela de bloqueio), retorna string vazia
	return ""
}

func collectLastLogins(max int) []LoginEntry {
	if max <= 0 {
		max = 5
	}
	// PowerShell: Coleta híbrida e resiliente de logins (Log de Segurança + Sessões WMI LogonSession)
	psScript := fmt.Sprintf(`
$results = @()
try {
    $evts = Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624} -MaxEvents 50 -ErrorAction Stop |
        Where-Object { $_.Properties[8].Value -in 2,10,11 } |
        Select-Object -First %d
    foreach ($e in $evts) {
        $u = $e.Properties[5].Value
        $d = $e.Properties[6].Value
        $lt = $e.Properties[8].Value
        $t = $e.TimeCreated.ToString('o')
        if ($u -and $u -notmatch '^(SYSTEM|ANONYMOUS LOGON|DWM-|UMFD-)$') {
            $type = switch ($lt) { 10 {'remote'} 11 {'unlock'} default {'interactive'} }
            $name = if ($d -and $d -notmatch '^(NT AUTHORITY|WINDOW MANAGER)$') { "$d\$u" } else { $u }
            $results += "$name|$type|$t"
        }
    }
} catch {}

if ($results.Count -eq 0) {
    try {
        Get-CimInstance Win32_LogonSession -ErrorAction Stop | Where-Object { $_.LogonType -in 2,10,11 } | ForEach-Object {
            $sess = $_
            $user = (Get-CimAssociatedInstance -InputObject $sess -ResultClassName Win32_Account -ErrorAction SilentlyContinue |
                Where-Object { $_.Name -and $_.Name -notmatch '^(DWM-|UMFD-|SYSTEM|LOCAL SERVICE|NETWORK SERVICE)$' } |
                Select-Object -First 1)
            if ($user) {
                $type = switch ($sess.LogonType) { 2 {'interactive'} 10 {'remote'} default {'interactive'} }
                $time = if ($sess.StartTime) { $sess.StartTime.ToString('o') } else { (Get-Date).ToString('o') }
                $results += "$($user.Caption)|$type|$time"
            }
        }
    } catch {}
}

$results | Select-Object -Unique | Select-Object -First %d | ForEach-Object { [Console]::WriteLine($_) }
`, max, max)

	b64 := encodePowershellBase64(psScript)
	out, err := execTimeout(12*time.Second, "powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", b64)

	var entries []LoginEntry
	seen := make(map[string]bool)

	if err == nil {
		for _, line := range strings.Split(strings.TrimSpace(decodeWindows(out)), "\n") {
			line = strings.TrimSpace(line)
			if line == "" || strings.HasPrefix(line, "#<") || strings.HasPrefix(line, "<") {
				continue
			}
			parts := strings.Split(line, "|")
			if len(parts) < 3 {
				continue
			}
			user := clean(parts[0])
			typeLabel := clean(parts[1])
			timeStr := clean(parts[2])

			if user == "" || strings.EqualFold(user, "SYSTEM") || strings.EqualFold(user, "ANONYMOUS LOGON") {
				continue
			}
			if seen[strings.ToLower(user)] {
				continue
			}
			seen[strings.ToLower(user)] = true

			t, terr := time.Parse(time.RFC3339Nano, timeStr)
			if terr != nil {
				t, terr = time.Parse(time.RFC3339, timeStr)
				if terr != nil {
					t = time.Now()
				}
			}
			if typeLabel == "" {
				typeLabel = "interactive"
			}
			entries = append(entries, LoginEntry{User: user, Time: t, Type: typeLabel})
		}
	}

	// Fallback de garantia: se nenhuma entrada foi coletada mas há usuário logado agora
	if len(entries) == 0 {
		if cu := collectCurrentUser(); cu != "" {
			entries = append(entries, LoginEntry{
				User: cu,
				Time: time.Now(),
				Type: "interactive",
			})
		}
	}

	return entries
}

// wmiQueryTimeout wraps wmi.Query with a bound on how long it can block.
// None of the 5 WMI calls in collectTelemetry() ever had one — only the
// WMI call inside collectCurrentUser() got this treatment earlier — so any
// one of these hanging (confirmed happening in production, on a machine
// where last_seen froze at the exact moment the service started and never
// updated again despite the process staying alive for 6+ minutes) blocked
// the entire telemetry cycle forever, before execution ever even reached
// collectCurrentUser(). This is why fixing that function alone didn't fix
// "usuário atual" — a different, earlier call in the same function was the
// one actually stuck. If the query does eventually return after timing
// out, the result still lands in dst from the leaked goroutine; harmless
// here since a permanently stuck WMI provider is the observed failure
// mode, not a transient slow one.
func wmiQueryTimeout(timeout time.Duration, query string, dst interface{}) error {
	errCh := make(chan error, 1)
	go func() { errCh <- wmi.Query(query, dst) }()
	select {
	case err := <-errCh:
		return err
	case <-time.After(timeout):
		return fmt.Errorf("timeout after %v", timeout)
	}
}

func collectTelemetry(machineID string) Telemetry {
	tel := Telemetry{
		MachineID:    machineID,
		AgentVersion: AgentVersion,
		Timestamp:    time.Now().UTC(),
		UptimeHours:  getSystemUptimeHours(),
		DiskVolumes:  make(map[string]float64),
	}
	var procs []Win32_PerfFormattedData_PerfOS_Processor
	if wmiQueryTimeout(5*time.Second, `SELECT Name,PercentProcessorTime FROM Win32_PerfFormattedData_PerfOS_Processor WHERE Name='_Total'`, &procs) == nil && len(procs) > 0 {
		tel.CPUUsagePct = float64(procs[0].PercentProcessorTime)
	}
	tel.RAMTotalMB, tel.RAMUsedMB, tel.RAMUsagePct = getMemoryStatus()
	var disks []Win32_LogicalDisk
	if wmiQueryTimeout(5*time.Second, "SELECT DeviceID,Size,FreeSpace FROM Win32_LogicalDisk WHERE DriveType=3", &disks) == nil {
		for _, d := range disks {
			if d.Size > 0 {
				tel.DiskVolumes[d.DeviceID] = float64(d.Size-d.FreeSpace) / float64(d.Size) * 100
			}
		}
	}
	var nics []Win32_PerfFormattedData_Tcpip_NetworkInterface
	if wmiQueryTimeout(5*time.Second, "SELECT Name,BytesSentPerSec,BytesReceivedPerSec FROM Win32_PerfFormattedData_Tcpip_NetworkInterface", &nics) == nil {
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
	var diskIO []Win32_PerfFormattedData_PerfDisk_PhysicalDisk
	if wmiQueryTimeout(5*time.Second, `SELECT Name,DiskReadBytesPersec,DiskWriteBytesPersec FROM Win32_PerfFormattedData_PerfDisk_PhysicalDisk WHERE Name='_Total'`, &diskIO) == nil && len(diskIO) > 0 {
		tel.DiskReadMbps = float64(diskIO[0].DiskReadBytesPersec) / (1024 * 1024)
		tel.DiskWriteMbps = float64(diskIO[0].DiskWriteBytesPersec) / (1024 * 1024)
	}
	var bat []Win32_Battery
	if wmiQueryTimeout(5*time.Second, "SELECT EstimatedChargeRemaining FROM Win32_Battery", &bat) == nil && len(bat) > 0 {
		pct := bat[0].EstimatedChargeRemaining
		tel.BatteryPct = &pct
	}
	// Usuário logado + últimos logins (coletado a cada telemetria)
	tel.CurrentUser = collectCurrentUser()
	tel.LastLogins = collectLastLogins(5)
	log.Printf("[TEL] CPU:%.0f%% RAM:%.0f%% Net:%.1f/%.1f KB/s user:%s", tel.CPUUsagePct, tel.RAMUsagePct, tel.NetworkSentKbps, tel.NetworkRecvKbps, tel.CurrentUser)
	return tel
}

func (a *Agent) inventoryLoop(ctx context.Context) {
	send := func() {
		inv := collectInventory(a.prevHash)
		if inv.HashChanged {
			log.Printf("[HASH] %s -> %s", a.prevHash[:8], inv.HardwareHash[:8])
		}
		a.prevHash = inv.HardwareHash
		a.send(map[string]interface{}{"type": "inventory", "payload": inv})
		go a.scanPatches()
		go a.scanThirdPartyPatches()
		go a.sendSecurityPosture()
		go a.sendPrintJobsReport()
		ramType := ""
		if len(inv.RAM) > 0 {
			ramType = inv.RAM[0].Type
		}
		log.Printf("[INV] %s | %s | RAM:%.0fGB %s | GPU:%d | Disk:%d | SW:%d", inv.Hostname, inv.System.Model, inv.TotalRAM_GB, ramType, len(inv.GPUs), len(inv.Disks), len(inv.Software))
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
// debugHeartbeatLoop is a temporary diagnostic: it has zero dependencies on
// WMI/WTS/subprocess calls (pure stdlib time.Sleep + a.send), so it isolates
// whether ANY periodic goroutine can survive on a given machine — telemetry
// there froze at connect time with the panel's last_seen never updating
// again despite the process staying alive, and separately the local log
// file was not receiving new writes either, ruling out easy local
// diagnosis. Remove once that's understood.
func (a *Agent) debugHeartbeatLoop(ctx context.Context) {
	n := 0
	tick := time.NewTicker(10 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-tick.C:
			n++
			a.send(map[string]interface{}{"type": "debug_heartbeat", "payload": map[string]interface{}{"n": n, "t": time.Now().Format("15:04:05")}})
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
			// Belt-and-suspenders on top of the individual timeouts already
			// inside collectTelemetry() (5 WMI calls, WTS calls, subprocess
			// fallbacks) — confirmed in production that a single cycle can
			// still hang past all of those combined (observed 17+ minutes
			// with zero [TEL] log lines despite every known blocking call
			// having its own timeout), so this bounds the whole collection
			// as a last resort. If it does eventually finish after this
			// gives up, the result lands in the buffered channel and is
			// simply discarded — the next tick starts a fresh attempt
			// either way, so the loop can never be stuck for more than one
			// TelemetryEvery interval past this deadline.
			// 45s was actually SHORTER than the worst-case sum of every
			// individual timeout inside collectTelemetry() (5 WMI @5s + 2
			// WTS @5s + WMI-for-user @5s + query/qwinsta @5s each + 3x
			// PowerShell @5s + collectLastLogins @10s ≈ 75s) — meaning this
			// outer deadline could fire and discard a result the inner
			// timeouts were still legitimately in the middle of producing,
			// every single cycle, on a machine where several of those were
			// each genuinely slow rather than fast. 150s gives real margin
			// above that worst case while still being well under the 60s×N
			// ticker interval's practical patience.
			resultCh := make(chan Telemetry, 1)
			go func() { resultCh <- collectTelemetry(a.machineID) }()
			select {
			case tel := <-resultCh:
				a.send(map[string]interface{}{"type": "telemetry", "payload": tel})
			case <-time.After(150 * time.Second):
				log.Printf("[TEL] coleta travou (timeout geral 150s) — pulando ciclo")
			}
		case <-ctx.Done():
			return
		}
	}
}
// runCheckUpdateBounded runs checkUpdate() with an outer deadline, same
// lesson learned from telemetryLoop today: checkUpdate() calls doUpdate()
// synchronously, and doUpdate()'s own worst case (15s version check + 60s
// toast wait + 90s download timeout + file ops) is around 170s. Without
// this, a genuine hang anywhere in that chain would permanently wedge
// updateInProgress — every later tick would see "already in progress" and
// do nothing, forever, since only the original stuck call's own defer ever
// clears that flag.

// ── Geolocation ───────────────────────────────────────────────

func collectGeoLocation() *GeoInfo {
	script := `try{Add-Type -AssemblyName System.Device;$g=[System.Device.Location.GeoCoordinateWatcher]::new('High');$g.Start();$t=0;while($g.Status -ne 'Ready' -and $t -lt 30){Start-Sleep -ms 500;$t++};if(-not $g.Position.Location.IsUnknown){@{source='gps';lat=$g.Position.Location.Latitude;lon=$g.Position.Location.Longitude}|ConvertTo-Json}else{'{"source":"unavailable"}'};$g.Stop()}catch{'{"source":"error"}'}`
	cmd := silentCommand("powershell", "-NoProfile", "-NonInteractive", "-Command", script)
	if output, err := cmd.Output(); err == nil {
		var r struct {
			Source string  `json:"source"`
			Lat    float64 `json:"lat"`
			Lon    float64 `json:"lon"`
		}
		if json.Unmarshal([]byte(strings.TrimSpace(string(output))), &r) == nil && r.Source == "gps" && r.Lat != 0 {
			geo := collectGeoByIP()
			if geo != nil {
				geo.Latitude = r.Lat
				geo.Longitude = r.Lon
				geo.Source = "gps"
				return geo
			}
			return &GeoInfo{Latitude: r.Lat, Longitude: r.Lon, Source: "gps"}
		}
	}
	return collectGeoByIP()
}
func collectGeoByIP() *GeoInfo {
	resp, err := http.Get("https://api.ipify.org?format=json")
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	var ip struct {
		IP string `json:"ip"`
	}
	if json.NewDecoder(resp.Body).Decode(&ip) != nil {
		return nil
	}
	geo, err := http.Get(fmt.Sprintf("http://ip-api.com/json/%s?fields=city,regionName,country,countryCode,lat,lon,isp", ip.IP))
	if err != nil {
		return &GeoInfo{Source: "ip", PublicIP: ip.IP}
	}
	defer geo.Body.Close()
	var g struct {
		City, Region, Country, CountryCode, ISP string
		Lat, Lon                                float64
	}
	json.NewDecoder(geo.Body).Decode(&g)
	return &GeoInfo{Source: "ip", PublicIP: ip.IP, City: g.City, Region: g.Region, Country: g.Country, CountryCode: g.CountryCode, Latitude: g.Lat, Longitude: g.Lon, ISP: g.ISP}
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

