package main

import "testing"

func TestDecodeAVProductState(t *testing.T) {
	// Windows Defender ativo e atualizado: 0x061000 (397568) ou Bitdefender 0x041000 (266240)
	en, upd := decodeAVProductState(0x061000)
	if !en || !upd {
		t.Fatalf("expected active & up-to-date for 0x061000, got enabled=%v upToDate=%v", en, upd)
	}
	// Desativado: 0x060000
	en2, _ := decodeAVProductState(0x060000)
	if en2 {
		t.Fatalf("expected disabled for 0x060000")
	}
	// Ativo mas desatualizado: 0x061010
	en3, upd3 := decodeAVProductState(0x061010)
	if !en3 || upd3 {
		t.Fatalf("expected active & outdated for 0x061010, got enabled=%v upToDate=%v", en3, upd3)
	}
}

func TestComputeSecurityScore(t *testing.T) {
	perfect := &SecurityPosture{
		AntivirusEnabled:  true,
		AntivirusUpToDate: true,
		FirewallDomain:    true,
		FirewallPrivate:   true,
		FirewallPublic:    true,
		BitLockerEnabled:  true,
		UACEnabled:        true,
		RDPNLAEnabled:     true,
		OpenPorts:         []int{445},
	}
	score, risks := ComputeSecurityScore(perfect)
	if score != 100 || len(risks) != 0 {
		t.Fatalf("expected 100/0 risks for compliant endpoint, got score=%d risks=%v", score, risks)
	}

	weak := &SecurityPosture{
		AntivirusEnabled: false,
		FirewallDomain:   false,
		FirewallPrivate:  true,
		FirewallPublic:   false,
		BitLockerEnabled: false,
		UACEnabled:       false,
		RDPNLAEnabled:    false,
		OpenPorts:        []int{23, 3389},
	}
	wScore, wRisks := ComputeSecurityScore(weak)
	if wScore >= 25 || len(wRisks) < 5 {
		t.Fatalf("expected low score & >=5 risks for weak endpoint, got score=%d risks=%v", wScore, wRisks)
	}
}
