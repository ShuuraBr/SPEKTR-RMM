package main

import (
	"encoding/binary"
	"fmt"
	"log"
	"sort"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/yusufpapurcu/wmi"
	"golang.org/x/sys/windows/registry"
)

// SecurityPosture representa a postura de segurança e compliance (LGPD/CIS) do endpoint.
type SecurityPosture struct {
	CollectedAt       time.Time `json:"collected_at"`
	Score             int       `json:"score"`
	BitLockerEnabled  bool      `json:"bitlocker_enabled"`
	BitLockerStatus   string    `json:"bitlocker_status"`
	AntivirusName     string    `json:"antivirus_name"`
	AntivirusEnabled  bool      `json:"antivirus_enabled"`
	AntivirusUpToDate bool      `json:"antivirus_up_to_date"`
	FirewallDomain    bool      `json:"firewall_domain"`
	FirewallPrivate   bool      `json:"firewall_private"`
	FirewallPublic    bool      `json:"firewall_public"`
	UACEnabled        bool      `json:"uac_enabled"`
	RDPNLAEnabled     bool      `json:"rdp_nla_enabled"`
	OpenPorts         []int     `json:"open_ports"`
	RiskFlags         []string  `json:"risk_flags"`
}

var (
	modIPHlpAPI            = syscall.NewLazyDLL("iphlpapi.dll")
	procGetExtendedTcpTab  = modIPHlpAPI.NewProc("GetExtendedTcpTable")
)

type wmiAntiVirusProduct struct {
	DisplayName  string
	ProductState uint32
}

type wmiEncryptableVolume struct {
	DriveLetter      string
	ProtectionStatus uint32
	ConversionStatus uint32
}

func readRegDword(hive registry.Key, path, name string, fallback uint32) uint32 {
	k, err := registry.OpenKey(hive, path, registry.QUERY_VALUE)
	if err != nil {
		return fallback
	}
	defer k.Close()
	v, _, err := k.GetIntegerValue(name)
	if err != nil {
		return fallback
	}
	return uint32(v)
}

// decodeAVProductState decodifica a bitmask oficial do WMI root\SecurityCenter2 AntiVirusProduct.
// Byte 1 (0xFF000): 0x10000 = ativo (scanner real-time ligado)
// Byte 0 (0x00FF0): 0x00000 = definições atualizadas (bit 0x10 = desatualizado)
func decodeAVProductState(state uint32) (enabled bool, upToDate bool) {
	scannerState := (state >> 12) & 0xF
	enabled = scannerState == 1 || scannerState == 2
	defState := (state >> 4) & 0xF
	upToDate = defState == 0
	return
}

func collectAntivirusStatus() (name string, enabled bool, upToDate bool) {
	var prods []wmiAntiVirusProduct
	err := wmi.QueryNamespace("SELECT displayName, productState FROM AntiVirusProduct", &prods, `root\SecurityCenter2`)
	if err == nil && len(prods) > 0 {
		// Prioriza AV ativo (ex: Bitdefender, Kaspersky, Windows Defender)
		for _, p := range prods {
			en, upd := decodeAVProductState(p.ProductState)
			if en {
				return strings.TrimSpace(p.DisplayName), true, upd
			}
		}
		first := prods[0]
		en, upd := decodeAVProductState(first.ProductState)
		return strings.TrimSpace(first.DisplayName), en, upd
	}
	// Fallback para Windows Server (sem SecurityCenter2): checa serviço WinDefend no Registry
	startVal := readRegDword(registry.LOCAL_MACHINE, `SYSTEM\CurrentControlSet\Services\WinDefend`, "Start", 4)
	if startVal == 2 || startVal == 3 {
		return "Windows Defender (Service)", true, true
	}
	return "Não detectado", false, false
}

func collectBitLockerStatus() (enabled bool, status string) {
	var vols []wmiEncryptableVolume
	err := wmi.QueryNamespace(
		"SELECT DriveLetter, ProtectionStatus, ConversionStatus FROM Win32_EncryptableVolume",
		&vols,
		`root\CIMV2\Security\MicrosoftVolumeEncryption`,
	)
	if err == nil && len(vols) > 0 {
		for _, v := range vols {
			if strings.EqualFold(strings.TrimSpace(v.DriveLetter), "C:") {
				switch v.ProtectionStatus {
				case 1:
					return true, "Protegido (C:)"
				case 2:
					return false, "Suspenso (C:)"
				default:
					if v.ConversionStatus == 2 {
						return true, "Criptografando (C:)"
					}
					return false, "Desativado (C:)"
				}
			}
		}
		for _, v := range vols {
			if v.ProtectionStatus == 1 {
				return true, fmt.Sprintf("Protegido (%s)", v.DriveLetter)
			}
		}
		return false, "Desativado"
	}
	return false, "Indisponível / Desativado"
}

// collectListeningTCPPorts usa GetExtendedTcpTable (iphlpapi.dll) para listar portas TCP IPv4 em LISTEN (0.0.0.0) sem subprocesso.
func collectListeningTCPPorts() []int {
	if procGetExtendedTcpTab.Find() != nil {
		return nil
	}
	const (
		afInet               = 2
		tcpTableOwnerPidAll  = 5
		mibTcpStateListen    = 2
	)
	var size uint32
	procGetExtendedTcpTab.Call(0, uintptr(unsafe.Pointer(&size)), 0, afInet, tcpTableOwnerPidAll, 0)
	if size == 0 || size > 4*1024*1024 {
		return nil
	}
	buf := make([]byte, size)
	ret, _, _ := procGetExtendedTcpTab.Call(
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(unsafe.Pointer(&size)),
		0, afInet, tcpTableOwnerPidAll, 0,
	)
	if ret != 0 || len(buf) < 4 {
		return nil
	}
	numEntries := int(binary.LittleEndian.Uint32(buf[0:4]))
	const rowSize = 24 // MIB_TCPROW_OWNER_PID = 6 * uint32
	portSet := make(map[int]struct{})
	for i := 0; i < numEntries; i++ {
		off := 4 + i*rowSize
		if off+rowSize > len(buf) {
			break
		}
		state := binary.LittleEndian.Uint32(buf[off : off+4])
		if state != mibTcpStateListen {
			continue
		}
		localAddr := binary.LittleEndian.Uint32(buf[off+4 : off+8])
		// Ignora loopback 127.x.x.x (primeiro octeto == 127)
		if (localAddr & 0xFF) == 127 {
			continue
		}
		// dwLocalPort está em network byte order nos 2 primeiros bytes
		port := int(binary.BigEndian.Uint16(buf[off+8 : off+10]))
		if port > 0 && port < 49152 {
			portSet[port] = struct{}{}
		}
	}
	ports := make([]int, 0, len(portSet))
	for p := range portSet {
		ports = append(ports, p)
	}
	sort.Ints(ports)
	if len(ports) > 40 {
		ports = ports[:40]
	}
	return ports
}

// ComputeSecurityScore calcula o Score (0-100) e lista de riscos de compliance de forma determinística.
func ComputeSecurityScore(p *SecurityPosture) (int, []string) {
	score := 0
	var risks []string

	// 1. Antivírus (25 pts)
	if p.AntivirusEnabled {
		score += 20
		if p.AntivirusUpToDate {
			score += 5
		} else {
			risks = append(risks, "Antivírus com definições desatualizadas")
		}
	} else {
		risks = append(risks, "Antivírus inativo ou não detectado")
	}

	// 2. Firewall Windows (25 pts: Domínio 8, Privado 8, Público 9)
	if p.FirewallDomain {
		score += 8
	} else {
		risks = append(risks, "Firewall perfil Domínio desativado")
	}
	if p.FirewallPrivate {
		score += 8
	} else {
		risks = append(risks, "Firewall perfil Privado desativado")
	}
	if p.FirewallPublic {
		score += 9
	} else {
		risks = append(risks, "Firewall perfil Público desativado")
	}

	// 3. BitLocker / Criptografia de Disco (20 pts)
	if p.BitLockerEnabled {
		score += 20
	} else {
		risks = append(risks, "BitLocker desativado na unidade do sistema")
	}

	// 4. UAC (15 pts)
	if p.UACEnabled {
		score += 15
	} else {
		risks = append(risks, "UAC (Controle de Conta de Usuário) desativado")
	}

	// 5. Exposição de Rede / Portas (15 pts)
	netPts := 15
	highRiskPorts := map[int]string{
		21:   "21/FTP",
		23:   "23/Telnet",
		445:  "445/SMB",
		3389: "3389/RDP",
		5900: "5900/VNC",
	}
	for _, port := range p.OpenPorts {
		if label, risky := highRiskPorts[port]; risky {
			if port == 21 || port == 23 || port == 5900 {
				netPts -= 8
				risks = append(risks, fmt.Sprintf("Porta crítica exposta: %s", label))
			} else if port == 3389 && !p.RDPNLAEnabled {
				netPts -= 6
				risks = append(risks, "RDP (3389) exposto sem NLA")
			}
		}
	}
	if netPts < 0 {
		netPts = 0
	}
	score += netPts
	if score > 100 {
		score = 100
	}
	if score < 0 {
		score = 0
	}
	return score, risks
}

// collectSecurityPosture coleta toda a postura de segurança do endpoint de forma rápida e nativa.
func collectSecurityPosture() *SecurityPosture {
	p := &SecurityPosture{
		CollectedAt: time.Now().UTC(),
	}
	p.AntivirusName, p.AntivirusEnabled, p.AntivirusUpToDate = collectAntivirusStatus()
	p.BitLockerEnabled, p.BitLockerStatus = collectBitLockerStatus()

	p.FirewallDomain = readRegDword(registry.LOCAL_MACHINE, `SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\DomainProfile`, "EnableFirewall", 0) == 1
	p.FirewallPrivate = readRegDword(registry.LOCAL_MACHINE, `SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\StandardProfile`, "EnableFirewall", 0) == 1
	p.FirewallPublic = readRegDword(registry.LOCAL_MACHINE, `SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\PublicProfile`, "EnableFirewall", 0) == 1
	p.UACEnabled = readRegDword(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System`, "EnableLUA", 0) == 1
	p.RDPNLAEnabled = readRegDword(registry.LOCAL_MACHINE, `SYSTEM\CurrentControlSet\Control\Terminal Server\WinStations\RDP-Tcp`, "UserAuthentication", 1) == 1
	p.OpenPorts = collectListeningTCPPorts()

	p.Score, p.RiskFlags = ComputeSecurityScore(p)
	return p
}

func (a *Agent) sendSecurityPosture() {
	p := collectSecurityPosture()
	log.Printf("[SECURITY_POSTURE] Score=%d/100 AV=%s(%v) BitLocker=%v FW=(%v/%v/%v) UAC=%v Portas=%d",
		p.Score, p.AntivirusName, p.AntivirusEnabled, p.BitLockerEnabled,
		p.FirewallDomain, p.FirewallPrivate, p.FirewallPublic, p.UACEnabled, len(p.OpenPorts))
	a.send(map[string]interface{}{
		"type":    "security_posture",
		"payload": p,
	})
}
