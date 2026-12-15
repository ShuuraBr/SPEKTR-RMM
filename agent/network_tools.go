package main

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"log"
	"net"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ── 1. Wake-on-LAN (Magic Packet UDP porta 9) ───────────────────────────────

func parseMACClean(macStr string) ([]byte, error) {
	cleaned := strings.ToUpper(strings.TrimSpace(macStr))
	cleaned = strings.ReplaceAll(cleaned, "-", "")
	cleaned = strings.ReplaceAll(cleaned, ":", "")
	cleaned = strings.ReplaceAll(cleaned, ".", "")
	if len(cleaned) != 12 {
		return nil, fmt.Errorf("endereço MAC inválido: %q", macStr)
	}
	b, err := hex.DecodeString(cleaned)
	if err != nil || len(b) != 6 {
		return nil, fmt.Errorf("endereço MAC inválido: %q", macStr)
	}
	return b, nil
}

// buildWakeOnLANPacket gera o Magic Packet padrão IEEE 802.3 (6x 0xFF + 16x MAC = 102 bytes).
func buildWakeOnLANPacket(macStr string) ([]byte, error) {
	mac, err := parseMACClean(macStr)
	if err != nil {
		return nil, err
	}
	pkt := make([]byte, 102)
	for i := 0; i < 6; i++ {
		pkt[i] = 0xFF
	}
	for i := 0; i < 16; i++ {
		copy(pkt[6+i*6:], mac)
	}
	return pkt, nil
}

func localBroadcastAddrs() []string {
	addrs := []string{"255.255.255.255:9"}
	seen := map[string]bool{"255.255.255.255:9": true}
	ifaces, err := net.Interfaces()
	if err != nil {
		return addrs
	}
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		ifAddrs, _ := iface.Addrs()
		for _, a := range ifAddrs {
			ipnet, ok := a.(*net.IPNet)
			if !ok || ipnet.IP.To4() == nil {
				continue
			}
			ip4 := ipnet.IP.To4()
			mask := ipnet.Mask
			if len(mask) != 4 {
				continue
			}
			bcast := net.IPv4(
				ip4[0]|^mask[0],
				ip4[1]|^mask[1],
				ip4[2]|^mask[2],
				ip4[3]|^mask[3],
			)
			target := bcast.String() + ":9"
			if !seen[target] {
				seen[target] = true
				addrs = append(addrs, target)
			}
		}
	}
	return addrs
}

func sendWakeOnLAN(macStr, customBroadcast string) map[string]interface{} {
	pkt, err := buildWakeOnLANPacket(macStr)
	if err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	targets := localBroadcastAddrs()
	if cb := strings.TrimSpace(customBroadcast); cb != "" {
		if !strings.Contains(cb, ":") {
			cb += ":9"
		}
		targets = append([]string{cb}, targets...)
	}
	sentTo := []string{}
	for _, addr := range targets {
		conn, derr := net.DialTimeout("udp4", addr, 2*time.Second)
		if derr != nil {
			continue
		}
		_, werr := conn.Write(pkt)
		_ = conn.Close()
		if werr == nil {
			sentTo = append(sentTo, addr)
		}
	}
	if len(sentTo) == 0 {
		return map[string]interface{}{"ok": false, "error": "falha ao enviar Magic Packet em todas as interfaces"}
	}
	log.Printf("[WOL] Magic Packet enviado para MAC=%s via %v", macStr, sentTo)
	return map[string]interface{}{"ok": true, "mac": macStr, "broadcasts": sentTo}
}

// ── 2. Pure-Go SNMPv2c GET (ASN.1 BER — zero dependências externas) ─────────

func encodeBERLen(n int) []byte {
	if n < 128 {
		return []byte{byte(n)}
	}
	if n < 256 {
		return []byte{0x81, byte(n)}
	}
	return []byte{0x82, byte(n >> 8), byte(n & 0xFF)}
}

func encodeBEROID(oidStr string) ([]byte, error) {
	parts := strings.Split(strings.TrimPrefix(strings.TrimSpace(oidStr), "."), ".")
	if len(parts) < 2 {
		return nil, fmt.Errorf("OID inválido: %s", oidStr)
	}
	nums := make([]uint32, len(parts))
	for i, p := range parts {
		v, err := strconv.ParseUint(p, 10, 32)
		if err != nil {
			return nil, err
		}
		nums[i] = uint32(v)
	}
	var body bytes.Buffer
	body.WriteByte(byte(nums[0]*40 + nums[1]))
	for i := 2; i < len(nums); i++ {
		v := nums[i]
		if v == 0 {
			body.WriteByte(0)
			continue
		}
		var tmp [5]byte
		pos := 4
		tmp[pos] = byte(v & 0x7F)
		v >>= 7
		for v > 0 && pos > 0 {
			pos--
			tmp[pos] = byte(v&0x7F) | 0x80
			v >>= 7
		}
		body.Write(tmp[pos:])
	}
	out := append([]byte{0x06}, encodeBERLen(body.Len())...)
	return append(out, body.Bytes()...), nil
}

func wrapBERTLV(tag byte, payload []byte) []byte {
	out := append([]byte{tag}, encodeBERLen(len(payload))...)
	return append(out, payload...)
}

func buildSNMPGetRequest(community, oidStr string, reqID int32) ([]byte, error) {
	oidTLV, err := encodeBEROID(oidStr)
	if err != nil {
		return nil, err
	}
	varBind := wrapBERTLV(0x30, append(oidTLV, 0x05, 0x00)) // OID + NULL
	varBindList := wrapBERTLV(0x30, varBind)

	reqIDBytes := make([]byte, 4)
	binary.BigEndian.PutUint32(reqIDBytes, uint32(reqID))
	pduBody := bytes.Buffer{}
	pduBody.Write(wrapBERTLV(0x02, reqIDBytes)) // request-id
	pduBody.Write([]byte{0x02, 0x01, 0x00})     // error-status = 0
	pduBody.Write([]byte{0x02, 0x01, 0x00})     // error-index = 0
	pduBody.Write(varBindList)
	pdu := wrapBERTLV(0xA0, pduBody.Bytes()) // GetRequest-PDU

	msgBody := bytes.Buffer{}
	msgBody.Write([]byte{0x02, 0x01, 0x01})               // version = 1 (SNMPv2c)
	msgBody.Write(wrapBERTLV(0x04, []byte(community)))    // community
	msgBody.Write(pdu)
	return wrapBERTLV(0x30, msgBody.Bytes()), nil
}

func readBERLen(b []byte, off int) (length int, next int, ok bool) {
	if off >= len(b) {
		return 0, off, false
	}
	first := int(b[off])
	if first < 128 {
		return first, off + 1, true
	}
	numBytes := first & 0x7F
	if numBytes == 0 || numBytes > 4 || off+1+numBytes > len(b) {
		return 0, off, false
	}
	l := 0
	for i := 0; i < numBytes; i++ {
		l = (l << 8) | int(b[off+1+i])
	}
	return l, off + 1 + numBytes, true
}

// parseSNMPFirstValue extrai o primeiro valor (string ou int) de um pacote SNMP GetResponse.
func parseSNMPFirstValue(pkt []byte) (strVal string, intVal int64, isInt bool, ok bool) {
	// Percorre a árvore ASN.1 até o primeiro VarBind (0x30 dentro de 0xA2 -> 0x30 -> 0x30 -> [OID, Value])
	if len(pkt) < 10 || pkt[0] != 0x30 {
		return "", 0, false, false
	}
	_, off, good := readBERLen(pkt, 1)
	if !good {
		return "", 0, false, false
	}
	// Pula version (0x02) e community (0x04)
	for skip := 0; skip < 2; skip++ {
		if off >= len(pkt) {
			return "", 0, false, false
		}
		l, next, g := readBERLen(pkt, off+1)
		if !g || next+l > len(pkt) {
			return "", 0, false, false
		}
		off = next + l
	}
	// GetResponse-PDU (0xA2)
	if off >= len(pkt) || pkt[off] != 0xA2 {
		return "", 0, false, false
	}
	_, off, good = readBERLen(pkt, off+1)
	if !good {
		return "", 0, false, false
	}
	// Pula request-id, error-status, error-index
	for skip := 0; skip < 3; skip++ {
		if off >= len(pkt) {
			return "", 0, false, false
		}
		l, next, g := readBERLen(pkt, off+1)
		if !g || next+l > len(pkt) {
			return "", 0, false, false
		}
		if skip == 1 && l > 0 && pkt[next] != 0 {
			return "", 0, false, false // SNMP error-status != 0
		}
		off = next + l
	}
	// VarBindList (0x30) -> primeiro VarBind (0x30) -> pula OID (0x06) -> lê Value
	for step := 0; step < 2; step++ {
		if off >= len(pkt) || pkt[off] != 0x30 {
			return "", 0, false, false
		}
		_, off, good = readBERLen(pkt, off+1)
		if !good {
			return "", 0, false, false
		}
	}
	if off >= len(pkt) || pkt[off] != 0x06 {
		return "", 0, false, false
	}
	oidLen, next, g := readBERLen(pkt, off+1)
	if !g || next+oidLen >= len(pkt) {
		return "", 0, false, false
	}
	valOff := next + oidLen
	tag := pkt[valOff]
	vLen, vStart, g2 := readBERLen(pkt, valOff+1)
	if !g2 || vStart+vLen > len(pkt) {
		return "", 0, false, false
	}
	vBytes := pkt[vStart : vStart+vLen]
	switch tag {
	case 0x04: // OCTET STRING
		return strings.TrimSpace(string(vBytes)), 0, false, true
	case 0x02, 0x41, 0x42, 0x43: // INTEGER, Counter32, Gauge32, TimeTicks
		var n int64
		if tag == 0x02 && len(vBytes) > 0 && vBytes[0]&0x80 != 0 {
			n = -1
		}
		for _, b := range vBytes {
			n = (n << 8) | int64(b)
		}
		return strconv.FormatInt(n, 10), n, true, true
	default:
		return "", 0, false, false
	}
}

func snmpGet(ip, community, oid string, timeout time.Duration) (string, int64, bool, bool) {
	if community == "" {
		community = "public"
	}
	req, err := buildSNMPGetRequest(community, oid, int32(time.Now().UnixNano()&0x7FFFFFFF))
	if err != nil {
		return "", 0, false, false
	}
	conn, err := net.DialTimeout("udp4", net.JoinHostPort(ip, "161"), timeout)
	if err != nil {
		return "", 0, false, false
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(timeout))
	if _, err := conn.Write(req); err != nil {
		return "", 0, false, false
	}
	resp := make([]byte, 2048)
	n, err := conn.Read(resp)
	if err != nil || n == 0 {
		return "", 0, false, false
	}
	return parseSNMPFirstValue(resp[:n])
}

// ── 3. Probe de Dispositivos de Rede & Impressoras (TCP + SNMP RFC 3805) ────

type NetworkProbeTarget struct {
	ID            string `json:"id"`
	IP            string `json:"ip_address"`
	DeviceType    string `json:"device_type"`
	CheckPort     int    `json:"check_port"`
	SNMPCommunity string `json:"snmp_community"`
}

type TonerSupply struct {
	Name  string `json:"name"`
	Pct   int    `json:"pct"`
	Level int64  `json:"level"`
	Max   int64  `json:"max"`
}

type NetworkProbeResult struct {
	ID        string        `json:"id"`
	IP        string        `json:"ip_address"`
	Online    bool          `json:"online"`
	LatencyMs int           `json:"latency_ms"`
	SysDescr  string        `json:"sys_descr,omitempty"`
	SysName   string        `json:"sys_name,omitempty"`
	PageCount int64         `json:"page_count,omitempty"`
	Toners    []TonerSupply `json:"toners,omitempty"`
}

func probeSingleNetworkDevice(t NetworkProbeTarget) NetworkProbeResult {
	res := NetworkProbeResult{ID: t.ID, IP: t.IP}
	portsToTry := []int{}
	if t.CheckPort > 0 {
		portsToTry = append(portsToTry, t.CheckPort)
	}
	if t.DeviceType == "printer" {
		portsToTry = append(portsToTry, 9100, 80, 443, 631)
	} else {
		portsToTry = append(portsToTry, 80, 443, 22, 445)
	}

	seenPort := map[int]bool{}
	for _, port := range portsToTry {
		if seenPort[port] {
			continue
		}
		seenPort[port] = true
		start := time.Now()
		conn, err := net.DialTimeout("tcp", net.JoinHostPort(t.IP, strconv.Itoa(port)), 1500*time.Millisecond)
		if err == nil {
			_ = conn.Close()
			res.Online = true
			res.LatencyMs = int(time.Since(start).Milliseconds())
			if res.LatencyMs < 1 {
				res.LatencyMs = 1
			}
			break
		}
	}

	// Consulta SNMPv2c para modelo (sysDescr), nome e insumos de impressora (toner/páginas RFC 3805)
	comm := strings.TrimSpace(t.SNMPCommunity)
	if comm == "" {
		comm = "public"
	}
	startSNMP := time.Now()
	if desc, _, _, ok := snmpGet(t.IP, comm, "1.3.6.1.2.1.1.1.0", 1200*time.Millisecond); ok {
		res.SysDescr = desc
		if !res.Online {
			res.Online = true
			res.LatencyMs = int(time.Since(startSNMP).Milliseconds())
		}
	}
	if name, _, _, ok := snmpGet(t.IP, comm, "1.3.6.1.2.1.1.5.0", 800*time.Millisecond); ok {
		res.SysName = name
	}
	if t.DeviceType == "printer" || strings.Contains(strings.ToLower(res.SysDescr), "printer") || strings.Contains(strings.ToLower(res.SysDescr), "laser") || strings.Contains(strings.ToLower(res.SysDescr), "brother") || strings.Contains(strings.ToLower(res.SysDescr), "hp ") || strings.Contains(strings.ToLower(res.SysDescr), "epson") || strings.Contains(strings.ToLower(res.SysDescr), "ricoh") || strings.Contains(strings.ToLower(res.SysDescr), "kyocera") {
		if _, pages, isInt, ok := snmpGet(t.IP, comm, "1.3.6.1.2.1.43.10.2.1.4.1.1", 800*time.Millisecond); ok && isInt && pages > 0 {
			res.PageCount = pages
		}
		for idx := 1; idx <= 4; idx++ {
			sName, _, _, okN := snmpGet(t.IP, comm, fmt.Sprintf("1.3.6.1.2.1.43.11.1.1.6.1.%d", idx), 700*time.Millisecond)
			if !okN || sName == "" {
				break
			}
			_, maxCap, _, okM := snmpGet(t.IP, comm, fmt.Sprintf("1.3.6.1.2.1.43.11.1.1.8.1.%d", idx), 700*time.Millisecond)
			_, curLvl, _, okL := snmpGet(t.IP, comm, fmt.Sprintf("1.3.6.1.2.1.43.11.1.1.9.1.%d", idx), 700*time.Millisecond)
			pct := -1
			if okM && okL && maxCap > 0 && curLvl >= 0 {
				pct = int(curLvl * 100 / maxCap)
				if pct > 100 {
					pct = 100
				}
			}
			res.Toners = append(res.Toners, TonerSupply{
				Name:  sName,
				Pct:   pct,
				Level: curLvl,
				Max:   maxCap,
			})
		}
	}
	return res
}

func probeNetworkDevicesBatch(targets []NetworkProbeTarget) []NetworkProbeResult {
	results := make([]NetworkProbeResult, len(targets))
	var wg sync.WaitGroup
	sem := make(chan struct{}, 10)
	for i, tgt := range targets {
		wg.Add(1)
		sem <- struct{}{}
		go func(idx int, item NetworkProbeTarget) {
			defer wg.Done()
			defer func() { <-sem }()
			results[idx] = probeSingleNetworkDevice(item)
		}(i, tgt)
	}
	wg.Wait()
	return results
}

// discoverLANDevices escaneia a sub-rede /24 local em paralelo (~2s) para localizar impressoras, switches e roteadores.
func discoverLANDevices() map[string]interface{} {
	var subnetPrefix string
	ifaces, _ := net.Interfaces()
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := iface.Addrs()
		for _, a := range addrs {
			if ipnet, ok := a.(*net.IPNet); ok && ipnet.IP.To4() != nil {
				ip4 := ipnet.IP.To4()
				if ip4[0] == 169 && ip4[1] == 254 {
					continue // ignora APIPA
				}
				subnetPrefix = fmt.Sprintf("%d.%d.%d", ip4[0], ip4[1], ip4[2])
				break
			}
		}
		if subnetPrefix != "" {
			break
		}
	}
	if subnetPrefix == "" {
		return map[string]interface{}{"ok": false, "error": "nenhuma sub-rede IPv4 ativa encontrada"}
	}

	type discovered struct {
		IP         string `json:"ip_address"`
		DeviceType string `json:"device_type"`
		OpenPort   int    `json:"check_port"`
		Name       string `json:"name"`
		SysDescr   string `json:"sys_descr"`
		LatencyMs  int    `json:"latency_ms"`
	}
	var mu sync.Mutex
	var found []discovered
	var wg sync.WaitGroup
	sem := make(chan struct{}, 40)

	for host := 1; host <= 254; host++ {
		ip := fmt.Sprintf("%s.%d", subnetPrefix, host)
		wg.Add(1)
		sem <- struct{}{}
		go func(targetIP string) {
			defer wg.Done()
			defer func() { <-sem }()

			// Verifica porta de impressora (9100), HTTP (80), HTTPS (443) ou SSH (22) com timeout curto (220ms)
			checkPorts := []struct {
				port int
				kind string
			}{
				{9100, "printer"},
				{80, "other"},
				{443, "other"},
				{22, "switch"},
			}
			for _, cp := range checkPorts {
				start := time.Now()
				conn, err := net.DialTimeout("tcp", net.JoinHostPort(targetIP, strconv.Itoa(cp.port)), 220*time.Millisecond)
				if err == nil {
					_ = conn.Close()
					lat := int(time.Since(start).Milliseconds())
					if lat < 1 {
						lat = 1
					}
					kind := cp.kind
					sysDescr, _, _, okD := snmpGet(targetIP, "public", "1.3.6.1.2.1.1.1.0", 350*time.Millisecond)
					sysName, _, _, _ := snmpGet(targetIP, "public", "1.3.6.1.2.1.1.5.0", 300*time.Millisecond)
					low := strings.ToLower(sysDescr)
					if okD {
						if strings.Contains(low, "printer") || strings.Contains(low, "brother") || strings.Contains(low, "hp ") || strings.Contains(low, "laser") || strings.Contains(low, "epson") || strings.Contains(low, "ricoh") {
							kind = "printer"
						} else if strings.Contains(low, "switch") || strings.Contains(low, "cisco") || strings.Contains(low, "ubiquiti") || strings.Contains(low, "mikrotik") || strings.Contains(low, "intelbras") || strings.Contains(low, "tp-link") {
							kind = "switch"
						} else if strings.Contains(low, "fortinet") || strings.Contains(low, "pfsense") || strings.Contains(low, "router") || strings.Contains(low, "firewall") {
							kind = "firewall"
						}
					}
					if sysName == "" {
						if kind == "printer" {
							sysName = "Impressora " + targetIP
						} else if kind == "switch" {
							sysName = "Switch/Host " + targetIP
						} else {
							sysName = "Dispositivo " + targetIP
						}
					}
					mu.Lock()
					found = append(found, discovered{
						IP:         targetIP,
						DeviceType: kind,
						OpenPort:   cp.port,
						Name:       sysName,
						SysDescr:   sysDescr,
						LatencyMs:  lat,
					})
					mu.Unlock()
					return
				}
			}
		}(ip)
	}
	wg.Wait()

	sort.Slice(found, func(i, j int) bool {
		if (found[i].DeviceType == "printer") != (found[j].DeviceType == "printer") {
			return found[i].DeviceType == "printer"
		}
		return found[i].IP < found[j].IP
	})
	return map[string]interface{}{
		"ok":      true,
		"subnet":  subnetPrefix + ".0/24",
		"devices": found,
	}
}
