package main

import "testing"

func TestParseAptUpgradable(t *testing.T) {
	sample := `Listing... Done
openssl/noble-updates 3.0.13-0ubuntu3.4 amd64 [upgradable from: 3.0.13-0ubuntu3.2]
curl/noble-security 8.5.0-2ubuntu10.6 amd64 [upgradable from: 8.5.0-2ubuntu10.1]
invalid;rm -rf/noble 1.0 amd64 [upgradable from: 0.9]
`
	pkgs := parseAptUpgradable(sample)
	if len(pkgs) != 2 {
		t.Fatalf("expected 2 valid apt packages, got %d", len(pkgs))
	}
	if pkgs[0].PackageID != "openssl" || pkgs[0].InstalledVersion != "3.0.13-0ubuntu3.2" || pkgs[0].AvailableVersion != "3.0.13-0ubuntu3.4" {
		t.Fatalf("unexpected first package: %+v", pkgs[0])
	}
	if pkgs[1].PackageID != "curl" || pkgs[1].Source != "apt" {
		t.Fatalf("unexpected second package: %+v", pkgs[1])
	}
}

func TestParseDnfCheckUpdate(t *testing.T) {
	sample := `
openssl-libs.x86_64    1:3.0.7-28.el9_4    baseos
nginx.x86_64           1:1.20.1-16.el9     appstream
bad;cmd.x86_64         1.0                 bad
`
	pkgs := parseDnfCheckUpdate(sample)
	if len(pkgs) != 2 {
		t.Fatalf("expected 2 valid dnf packages, got %d", len(pkgs))
	}
	if pkgs[0].PackageID != "openssl-libs.x86_64" || pkgs[0].AvailableVersion != "1:3.0.7-28.el9_4" || pkgs[0].Source != "dnf" {
		t.Fatalf("unexpected dnf package: %+v", pkgs[0])
	}
}
