package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"testing"
	"time"
)

func TestParseOSReleaseAndMemInfo(t *testing.T) {
	name, ver := parseOSRelease("NAME=\"Ubuntu\"\nPRETTY_NAME=\"Ubuntu 24.04.1 LTS\"\nVERSION_ID=\"24.04\"\n")
	if name != "Ubuntu 24.04.1 LTS" || ver != "24.04" {
		t.Fatalf("unexpected os-release: %q %q", name, ver)
	}
	mb, pct := parseLinuxMemInfo("MemTotal:       16384000 kB\nMemFree:         2000000 kB\nMemAvailable:    8192000 kB\n")
	if mb != 16000 || pct < 49.9 || pct > 50.1 {
		t.Fatalf("unexpected meminfo: mb=%d pct=%.2f", mb, pct)
	}
}

func TestUnixPathAndProtectedGuards(t *testing.T) {
	if _, err := validateUnixPath("/var/log/../etc/shadow"); err == nil {
		t.Fatalf("expected path traversal rejection")
	}
	if !isProtectedUnixDeletePath("/") || !isProtectedUnixDeletePath("/etc") || !isProtectedUnixDeletePath("/System") {
		t.Fatalf("expected protected root paths blocked")
	}
	if isProtectedUnixDeletePath("/tmp/spektr-test.log") {
		t.Fatalf("expected /tmp file allowed")
	}
}

func TestUnixVerifyCommandHMAC(t *testing.T) {
	ts := time.Now().UnixMilli()
	payload := []byte(`{"session_id":"abc"}`)
	msg := fmt.Sprintf("remote_shell_start:%d:%s", ts, string(payload))
	mac := hmac.New(sha256.New, []byte(defaultSystemHMACSecret))
	mac.Write([]byte(msg))
	sig := hex.EncodeToString(mac.Sum(nil))

	if !verifyCommandHMAC("remote_shell_start", payload, ts, sig, defaultSystemHMACSecret) {
		t.Fatalf("expected valid HMAC")
	}
	if verifyCommandHMAC("remote_shell_start", payload, ts-400000, sig, defaultSystemHMACSecret) {
		t.Fatalf("expected expired HMAC rejected")
	}
}

func TestParseAptUpgradableAndBinaryHeader(t *testing.T) {
	sample := "Listing... Done\nopenssl/noble-updates 3.0.13-0ubuntu3.4 amd64 [upgradable from: 3.0.13-0ubuntu3.2]\ncurl/noble-security 8.5.0-2ubuntu10.4 amd64 [upgradable from: 8.5.0-2ubuntu10.1]\n"
	pkgs := parseAptUpgradable(sample)
	if len(pkgs) != 2 || pkgs[0].PackageID != "openssl" || pkgs[0].InstalledVersion != "3.0.13-0ubuntu3.2" {
		t.Fatalf("unexpected apt parse result: %+v", pkgs)
	}
	if !isValidUnixBinaryHeader([]byte{0x7F, 'E', 'L', 'F', 0x02}) {
		t.Fatalf("expected valid ELF header")
	}
	if !isValidUnixBinaryHeader([]byte{0xCF, 0xFA, 0xED, 0xFE}) {
		t.Fatalf("expected valid Mach-O header")
	}
	if isValidUnixBinaryHeader([]byte("<html>404</html>")) {
		t.Fatalf("expected HTML rejected as binary")
	}
}

func TestUnixResilienceHelpersAndKillPIDGuard(t *testing.T) {
	if isSafeKillPID(-1) || isSafeKillPID(0) || isSafeKillPID(1) {
		t.Fatalf("expected PID <= 1 rejected")
	}
	if !isSafeKillPID(4242) {
		t.Fatalf("expected normal PID 4242 allowed")
	}
	if !isAutoRestartEnabled(1) || !isAutoRestartEnabled(true) || !isAutoRestartEnabled("true") || !isAutoRestartEnabled(float64(1)) {
		t.Fatalf("expected truthy auto_restart values enabled")
	}
	if isAutoRestartEnabled(0) || isAutoRestartEnabled(false) || isAutoRestartEnabled("0") || isAutoRestartEnabled(nil) {
		t.Fatalf("expected falsy auto_restart values disabled")
	}
}
