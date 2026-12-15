package main

import (
	"bytes"
	"testing"
)

func TestBuildWakeOnLANPacket(t *testing.T) {
	pkt, err := buildWakeOnLANPacket("AA:BB:CC:11:22:33")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(pkt) != 102 {
		t.Fatalf("expected 102 bytes, got %d", len(pkt))
	}
	for i := 0; i < 6; i++ {
		if pkt[i] != 0xFF {
			t.Fatalf("byte %d should be 0xFF, got 0x%X", i, pkt[i])
		}
	}
	wantMAC := []byte{0xAA, 0xBB, 0xCC, 0x11, 0x22, 0x33}
	for r := 0; r < 16; r++ {
		if !bytes.Equal(pkt[6+r*6:12+r*6], wantMAC) {
			t.Fatalf("repeat %d MAC mismatch", r)
		}
	}
	if _, err := buildWakeOnLANPacket("invalid-mac"); err == nil {
		t.Fatalf("expected error for invalid MAC")
	}
}

func TestSNMPEncodeAndParseResponse(t *testing.T) {
	req, err := buildSNMPGetRequest("public", "1.3.6.1.2.1.1.1.0", 42)
	if err != nil || len(req) < 20 || req[0] != 0x30 {
		t.Fatalf("invalid SNMP request packet: err=%v len=%d", err, len(req))
	}

	// Monta uma GetResponse SNMPv2c sintética com OCTET STRING "Brother HL-L5102DW"
	oidTLV, _ := encodeBEROID("1.3.6.1.2.1.1.1.0")
	valTLV := wrapBERTLV(0x04, []byte("Brother HL-L5102DW"))
	vb := wrapBERTLV(0x30, append(oidTLV, valTLV...))
	vbl := wrapBERTLV(0x30, vb)
	pduBody := append([]byte{0x02, 0x01, 0x2A, 0x02, 0x01, 0x00, 0x02, 0x01, 0x00}, vbl...)
	pdu := wrapBERTLV(0xA2, pduBody)
	msg := wrapBERTLV(0x30, append(append([]byte{0x02, 0x01, 0x01}, wrapBERTLV(0x04, []byte("public"))...), pdu...))

	s, _, isInt, ok := parseSNMPFirstValue(msg)
	if !ok || isInt || s != "Brother HL-L5102DW" {
		t.Fatalf("SNMP string parse failed: ok=%v isInt=%v val=%q", ok, isInt, s)
	}

	// Resposta INTEGER (nível de toner = 75)
	intTLV := wrapBERTLV(0x02, []byte{75})
	vb2 := wrapBERTLV(0x30, append(oidTLV, intTLV...))
	vbl2 := wrapBERTLV(0x30, vb2)
	pduBody2 := append([]byte{0x02, 0x01, 0x2A, 0x02, 0x01, 0x00, 0x02, 0x01, 0x00}, vbl2...)
	msg2 := wrapBERTLV(0x30, append(append([]byte{0x02, 0x01, 0x01}, wrapBERTLV(0x04, []byte("public"))...), wrapBERTLV(0xA2, pduBody2)...))
	_, n, isInt2, ok2 := parseSNMPFirstValue(msg2)
	if !ok2 || !isInt2 || n != 75 {
		t.Fatalf("SNMP int parse failed: ok=%v isInt=%v n=%d", ok2, isInt2, n)
	}
}
