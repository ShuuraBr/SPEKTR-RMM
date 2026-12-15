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

func parseSNMPFirstValueRaw(pkt []byte) (rawVal []byte, intVal int64, isInt bool, ok bool) {
	// Percorre a árvore ASN.1 até o primeiro VarBind (0x30 dentro de 0xA2 -> 0x30 -> 0x30 -> [OID, Value])
	if len(pkt) < 10 || pkt[0] != 0x30 {
		return nil, 0, false, false
	}
	_, off, good := readBERLen(pkt, 1)
	if !good {
		return nil, 0, false, false
	}
	// Pula version (0x02) e community (0x04)
	for skip := 0; skip < 2; skip++ {
		if off >= len(pkt) {
			return nil, 0, false, false
		}
		l, next, g := readBERLen(pkt, off+1)
		if !g || next+l > len(pkt) {
			return nil, 0, false, false
		}
		off = next + l
	}
	// GetResponse-PDU (0xA2)
	if off >= len(pkt) || pkt[off] != 0xA2 {
		return nil, 0, false, false
	}
	_, off, good = readBERLen(pkt, off+1)
	if !good {
		return nil, 0, false, false
	}
	// Pula request-id, error-status, error-index
	for skip := 0; skip < 3; skip++ {
		if off >= len(pkt) {
			return nil, 0, false, false
		}
		l, next, g := readBERLen(pkt, off+1)
		if !g || next+l > len(pkt) {
			return nil, 0, false, false
		}
		if skip == 1 && l > 0 && pkt[next] != 0 {
			return nil, 0, false, false // SNMP error-status != 0
		}
		off = next + l
	}
	// VarBindList (0x30) -> primeiro VarBind (0x30) -> pula OID (0x06) -> lê Value
	for step := 0; step < 2; step++ {
		if off >= len(pkt) || pkt[off] != 0x30 {
			return nil, 0, false, false
		}
		_, off, good = readBERLen(pkt, off+1)
		if !good {
			return nil, 0, false, false
		}
	}
	if off >= len(pkt) || pkt[off] != 0x06 {
		return nil, 0, false, false
	}
	oidLen, next, g := readBERLen(pkt, off+1)
	if !g || next+oidLen >= len(pkt) {
		return nil, 0, false, false
	}
	valOff := next + oidLen
	tag := pkt[valOff]
	vLen, vStart, g2 := readBERLen(pkt, valOff+1)
	if !g2 || vStart+vLen > len(pkt) {
		return nil, 0, false, false
	}
	vBytes := make([]byte, vLen)
	copy(vBytes, pkt[vStart:vStart+vLen])
	switch tag {
	case 0x04: // OCTET STRING (mantém bytes brutos intactos para TLVs proprietários Brother)
		return vBytes, 0, false, true
	case 0x02, 0x41, 0x42, 0x43: // INTEGER, Counter32, Gauge32, TimeTicks
		var n int64
		if tag == 0x02 && len(vBytes) > 0 && vBytes[0]&0x80 != 0 {
			n = -1
		}
		for _, b := range vBytes {
			n = (n << 8) | int64(b)
		}
		return []byte(strconv.FormatInt(n, 10)), n, true, true
	default:
		return nil, 0, false, false
	}
}

// parseSNMPFirstValue extrai o primeiro valor (string ou int) de um pacote SNMP GetResponse.
func parseSNMPFirstValue(pkt []byte) (strVal string, intVal int64, isInt bool, ok bool) {
	raw, iv, isI, good := parseSNMPFirstValueRaw(pkt)
	if !good {
		return "", 0, false, false
	}
	if isI {
		return strconv.FormatInt(iv, 10), iv, true, true
	}
	return strings.TrimSpace(string(raw)), 0, false, true
}

func snmpGetRaw(ip, community, oid string, timeout time.Duration) ([]byte, int64, bool, bool) {
	if community == "" {
		community = "public"
	}
	req, err := buildSNMPGetRequest(community, oid, int32(time.Now().UnixNano()&0x7FFFFFFF))
	if err != nil {
		return nil, 0, false, false
	}
	conn, err := net.DialTimeout("udp4", net.JoinHostPort(ip, "161"), timeout)
	if err != nil {
		return nil, 0, false, false
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(timeout))
	if _, err := conn.Write(req); err != nil {
		return nil, 0, false, false
	}
	resp := make([]byte, 2048)
	n, err := conn.Read(resp)
	if err != nil || n == 0 {
		return nil, 0, false, false
	}
	return parseSNMPFirstValueRaw(resp[:n])
}

func snmpGet(ip, community, oid string, timeout time.Duration) (string, int64, bool, bool) {
	raw, iv, isI, ok := snmpGetRaw(ip, community, oid, timeout)
	if !ok {
		return "", 0, false, false
	}
	if isI {
		return strconv.FormatInt(iv, 10), iv, true, true
	}
	return strings.TrimSpace(string(raw)), 0, false, true
}

// parseBrotherMaintenanceTLV decodifica brInfoMaintenance (1.3.6.1.4.1.2435.2.3.9.4.2.1.5.5.8.0)
// Formato Brother: [tag(1)][type(1)][len(1)][value(len)] ... terminador 0xFF.
// Tags: 0x6f=Toner Preto (x100), 0x70=Cyan (x100), 0x71=Magenta (x100), 0x72=Yellow (x100), 0x81=Toner Preto (%).
func parseBrotherMaintenanceTLV(raw []byte) map[byte]uint32 {
	out := map[byte]uint32{}
	i := 0
	for i < len(raw) {
		tag := raw[i]
		if tag == 0xFF {
			break
		}
		if i+3 > len(raw) {
			break
		}
		l := int(raw[i+2])
		if i+3+l > len(raw) {
			break
		}
		var val uint32
		for j := 0; j < l && j < 4; j++ {
			val = (val << 8) | uint32(raw[i+3+j])
		}
		out[tag] = val
		i += 3 + l
	}
	return out
}

// parseBrotherModel extrai "Brother DCP-L5652DN" da string IEEE-1284 (OID 1.3.6.1.4.1.2435.2.3.9.1.1.7.0).
func parseBrotherModel(ieee string) string {
	var mfg, mdl string
	for _, part := range strings.Split(ieee, ";") {
		kv := strings.SplitN(strings.TrimSpace(part), ":", 2)
		if len(kv) != 2 {
			continue
		}
		switch strings.ToUpper(strings.TrimSpace(kv[0])) {
		case "MFG":
			mfg = strings.TrimSpace(kv[1])
		case "MDL":
			mdl = strings.TrimSpace(kv[1])
		}
	}
	if mdl != "" {
		if mfg != "" && !strings.HasPrefix(strings.ToLower(mdl), strings.ToLower(mfg)) {
			return mfg + " " + mdl
		}
		return mdl
	}
	return ""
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
	ID          string        `json:"id"`
	IP          string        `json:"ip_address"`
	Online      bool          `json:"online"`
	LatencyMs   int           `json:"latency_ms"`
	SysDescr    string        `json:"sys_descr,omitempty"`
	SysName     string        `json:"sys_name,omitempty"`
	PageCount   int64         `json:"page_count,omitempty"`
	Toners      []TonerSupply `json:"toners,omitempty"`
	RxMbps      *float64      `json:"rx_mbps,omitempty"`
	TxMbps      *float64      `json:"tx_mbps,omitempty"`
	ActivePorts int           `json:"active_ports,omitempty"`
}

type switchSample struct {
	inOctets  uint64
	outOctets uint64
	at        time.Time
}

var (
	switchTrafficMu    sync.Mutex
	switchTrafficCache = map[string]switchSample{}
)

// readSwitchCounters soma ifInOctets e ifOutOctets das portas UP (ifOperStatus==1) via SNMP IF-MIB.
func readSwitchCounters(ip, comm string) (totalIn uint64, totalOut uint64, upPorts int, ok bool) {
	_, ifNum, isInt, good := snmpGet(ip, comm, "1.3.6.1.2.1.2.1.0", 700*time.Millisecond)
	if !good || !isInt || ifNum <= 0 {
		return 0, 0, 0, false
	}
	if ifNum > 32 {
		ifNum = 32
	}
	for idx := int64(1); idx <= ifNum; idx++ {
		_, oper, isI, okOp := snmpGet(ip, comm, fmt.Sprintf("1.3.6.1.2.1.2.2.1.8.%d", idx), 400*time.Millisecond)
		if !okOp || !isI || oper != 1 {
			continue
		}
		upPorts++
		// Tenta contador 64-bit (ifHCInOctets/ifHCOutOctets), com fallback para 32-bit (ifInOctets/ifOutOctets)
		_, inVal, okInI, okIn := snmpGet(ip, comm, fmt.Sprintf("1.3.6.1.2.1.31.1.1.1.6.%d", idx), 350*time.Millisecond)
		if !okIn || !okInI {
			_, inVal, okInI, okIn = snmpGet(ip, comm, fmt.Sprintf("1.3.6.1.2.1.2.2.1.10.%d", idx), 350*time.Millisecond)
		}
		_, outVal, okOutI, okOut := snmpGet(ip, comm, fmt.Sprintf("1.3.6.1.2.1.31.1.1.1.10.%d", idx), 350*time.Millisecond)
		if !okOut || !okOutI {
			_, outVal, okOutI, okOut = snmpGet(ip, comm, fmt.Sprintf("1.3.6.1.2.1.2.2.1.16.%d", idx), 350*time.Millisecond)
		}
		if okIn && okInI && inVal > 0 {
			totalIn += uint64(inVal)
		}
		if okOut && okOutI && outVal > 0 {
			totalOut += uint64(outVal)
		}
	}
	return totalIn, totalOut, upPorts, upPorts > 0
}

// probeSwitchBandwidth calcula Download (Rx) e Upload (Tx) em Mbps usando delta de octetos IF-MIB.
func probeSwitchBandwidth(ip, comm string) (rxMbps, txMbps float64, activePorts int, ok bool) {
	in1, out1, up1, good1 := readSwitchCounters(ip, comm)
	if !good1 {
		return 0, 0, 0, false
	}
	now := time.Now()
	switchTrafficMu.Lock()
	prev, hasPrev := switchTrafficCache[ip]
	switchTrafficMu.Unlock()

	if !hasPrev || now.Sub(prev.at) > 15*time.Minute || now.Sub(prev.at) < 500*time.Millisecond {
		// Primeira medição: coleta 2ª amostra rápida após 1.2s para devolver Mbps imediato
		time.Sleep(1200 * time.Millisecond)
		in2, out2, up2, good2 := readSwitchCounters(ip, comm)
		if !good2 {
			switchTrafficMu.Lock()
			switchTrafficCache[ip] = switchSample{inOctets: in1, outOctets: out1, at: now}
			switchTrafficMu.Unlock()
			return 0, 0, up1, true
		}
		now2 := time.Now()
		dt := now2.Sub(now).Seconds()
		switchTrafficMu.Lock()
		switchTrafficCache[ip] = switchSample{inOctets: in2, outOctets: out2, at: now2}
		switchTrafficMu.Unlock()
		if dt <= 0 {
			return 0, 0, up2, true
		}
		var dIn, dOut uint64
		if in2 >= in1 {
			dIn = in2 - in1
		}
		if out2 >= out1 {
			dOut = out2 - out1
		}
		rx := float64(dIn*8) / (dt * 1_000_000.0)
		tx := float64(dOut*8) / (dt * 1_000_000.0)
		return float64(int(rx*100)) / 100.0, float64(int(tx*100)) / 100.0, up2, true
	}

	dt := now.Sub(prev.at).Seconds()
	switchTrafficMu.Lock()
	switchTrafficCache[ip] = switchSample{inOctets: in1, outOctets: out1, at: now}
	switchTrafficMu.Unlock()
	var dIn, dOut uint64
	if in1 >= prev.inOctets {
		dIn = in1 - prev.inOctets
	}
	if out1 >= prev.outOctets {
		dOut = out1 - prev.outOctets
	}
	rx := float64(dIn*8) / (dt * 1_000_000.0)
	tx := float64(dOut*8) / (dt * 1_000_000.0)
	return float64(int(rx*100)) / 100.0, float64(int(tx*100)) / 100.0, up1, true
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
		// Enriquecimento nativo Brother (modelo exato IEEE-1284 + % exato de toner via brInfoMaintenance TLV)
		if strings.Contains(strings.ToLower(res.SysDescr), "brother") {
			if ieee, _, _, okM := snmpGet(t.IP, comm, "1.3.6.1.4.1.2435.2.3.9.1.1.7.0", 700*time.Millisecond); okM {
				if mdl := parseBrotherModel(ieee); mdl != "" {
					res.SysDescr = mdl + " · " + res.SysDescr
				}
			}
			if rawMaint, _, _, okB := snmpGetRaw(t.IP, comm, "1.3.6.1.4.1.2435.2.3.9.4.2.1.5.5.8.0", 700*time.Millisecond); okB && len(rawMaint) > 4 {
				tlv := parseBrotherMaintenanceTLV(rawMaint)
				for i := range res.Toners {
					if res.Toners[i].Pct >= 0 {
						continue
					}
					lowN := strings.ToLower(res.Toners[i].Name)
					pctVal := -1
					if strings.Contains(lowN, "cyan") || strings.Contains(lowN, "ciano") {
						if v, ok := tlv[0x70]; ok && v <= 10000 {
							pctVal = int(v / 100)
						}
					} else if strings.Contains(lowN, "magenta") {
						if v, ok := tlv[0x71]; ok && v <= 10000 {
							pctVal = int(v / 100)
						}
					} else if strings.Contains(lowN, "yellow") || strings.Contains(lowN, "amarel") {
						if v, ok := tlv[0x72]; ok && v <= 10000 {
							pctVal = int(v / 100)
						}
					} else if strings.Contains(lowN, "toner") || strings.Contains(lowN, "black") || strings.Contains(lowN, "preto") {
						if v, ok := tlv[0x6f]; ok && v <= 10000 {
							pctVal = int(v / 100)
						} else if v, ok := tlv[0x81]; ok && v <= 100 {
							pctVal = int(v)
						}
					}
					if pctVal >= 0 && pctVal <= 100 {
						res.Toners[i].Pct = pctVal
					}
				}
			}
		}
	} else if t.DeviceType == "switch" || t.DeviceType == "router" || t.DeviceType == "firewall" {
		if rx, tx, up, okBW := probeSwitchBandwidth(t.IP, comm); okBW {
			res.RxMbps = &rx
			res.TxMbps = &tx
			res.ActivePorts = up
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

// detectPrimaryLANIPNet identifica a sub-rede CIDR REAL da interface física de rota padrão
// (ex: 192.168.2.0/23 cobrindo 192.168.2.1..192.168.3.254), ignorando placas virtuais.
func detectPrimaryLANIPNet() *net.IPNet {
	var routeIP net.IP
	if conn, err := net.DialTimeout("udp4", "8.8.8.8:80", 400*time.Millisecond); err == nil {
		if la, ok := conn.LocalAddr().(*net.UDPAddr); ok && la.IP != nil {
			routeIP = la.IP.To4()
		}
		_ = conn.Close()
	}

	ifaces, _ := net.Interfaces()
	var fallback *net.IPNet
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		lowName := strings.ToLower(iface.Name)
		isVirt := strings.Contains(lowName, "vethernet") || strings.Contains(lowName, "wsl") ||
			strings.Contains(lowName, "docker") || strings.Contains(lowName, "virtualbox") ||
			strings.Contains(lowName, "vmware") || strings.Contains(lowName, "hyper-v") ||
			strings.Contains(lowName, "tailscale") || strings.Contains(lowName, "zerotier")
		addrs, _ := iface.Addrs()
		for _, a := range addrs {
			if ipnet, ok := a.(*net.IPNet); ok && ipnet.IP.To4() != nil {
				ip4 := ipnet.IP.To4()
				if (ip4[0] == 169 && ip4[1] == 254) || ip4[0] == 127 {
					continue
				}
				if routeIP != nil && ip4.Equal(routeIP) {
					return &net.IPNet{IP: ip4.Mask(ipnet.Mask), Mask: ipnet.Mask}
				}
				if !isVirt && fallback == nil {
					fallback = &net.IPNet{IP: ip4.Mask(ipnet.Mask), Mask: ipnet.Mask}
				}
			}
		}
	}
	if fallback != nil {
		return fallback
	}
	if routeIP != nil {
		mask := net.CIDRMask(24, 32)
		return &net.IPNet{IP: routeIP.Mask(mask), Mask: mask}
	}
	return nil
}

// enumerateCIDRHosts gera todos os IPs de host de um IPNet (clampado a /22 = máx 1022 IPs para performance).
func enumerateCIDRHosts(ipnet *net.IPNet) ([]string, string) {
	ones, bits := ipnet.Mask.Size()
	if bits != 32 {
		return nil, ""
	}
	if ones < 22 {
		ones = 22
		ipnet = &net.IPNet{IP: ipnet.IP.Mask(net.CIDRMask(22, 32)), Mask: net.CIDRMask(22, 32)}
	}
	base := binary.BigEndian.Uint32(ipnet.IP.To4())
	hostCount := uint32(1) << uint(32-ones)
	if hostCount <= 2 {
		return nil, ipnet.String()
	}
	hosts := make([]string, 0, hostCount-2)
	for offset := uint32(1); offset < hostCount-1; offset++ {
		v := base + offset
		hosts = append(hosts, fmt.Sprintf("%d.%d.%d.%d", byte(v>>24), byte(v>>16), byte(v>>8), byte(v)))
	}
	return hosts, ipnet.String()
}

// discoverLANDevices escaneia a sub-rede CIDR real (ex: /24 ou /23 inteiro) em paralelo (~3s)
// para localizar impressoras, switches, roteadores e firewalls.
func discoverLANDevices(customSubnet string) map[string]interface{} {
	var targetNet *net.IPNet
	customSubnet = strings.TrimSpace(customSubnet)
	if customSubnet != "" {
		if !strings.Contains(customSubnet, "/") {
			customSubnet += "/24"
		}
		if _, parsed, err := net.ParseCIDR(customSubnet); err == nil {
			targetNet = parsed
		}
	}
	if targetNet == nil {
		targetNet = detectPrimaryLANIPNet()
	}
	if targetNet == nil {
		return map[string]interface{}{"ok": false, "error": "nenhuma sub-rede IPv4 ativa encontrada"}
	}
	hosts, subnetLabel := enumerateCIDRHosts(targetNet)
	if len(hosts) == 0 {
		return map[string]interface{}{"ok": false, "error": "faixa CIDR vazia"}
	}
	// Resolve nomes reais oficiais do Print Server / Windows (ex: 192.168.3.165 -> IMP-ADM-01)
	printerNamesByIP := collectWindowsPrinterIPNames()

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
	sem := make(chan struct{}, 128)

	for _, ip := range hosts {
		wg.Add(1)
		sem <- struct{}{}
		go func(targetIP string) {
			defer wg.Done()
			defer func() { <-sem }()

			// Verifica porta de impressora (9100), HTTP (80), HTTPS (443) ou SSH (22) com timeout rápido (160ms)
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
				conn, err := net.DialTimeout("tcp", net.JoinHostPort(targetIP, strconv.Itoa(cp.port)), 160*time.Millisecond)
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
					if friendly, okF := printerNamesByIP[targetIP]; okF && friendly != "" {
						if isGenericPrinterName(sysName) {
							sysName = friendly
						}
					}
					if isGenericPrinterName(sysName) {
						if ptr := resolvePrinterPTR(targetIP); ptr != "" {
							sysName = ptr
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
		"subnet":  subnetLabel,
		"devices": found,
	}
}
