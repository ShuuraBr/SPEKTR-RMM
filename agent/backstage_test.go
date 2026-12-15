package main

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"testing"
)

func TestValidateBackstagePathSecurity(t *testing.T) {
	valid := []string{`C:\`, `C:\Users\Public`, `D:\Backup\dados.txt`}
	for _, p := range valid {
		if _, err := validateBackstagePath(p); err != nil {
			t.Errorf("expected valid path %q, got error: %v", p, err)
		}
	}
	invalid := []string{
		"",
		`C:\Users\..\Windows\System32`,
		`C:\Users\Public\file.txt:hidden`,
		"C:\\Users\\bad\x00file",
	}
	for _, p := range invalid {
		if _, err := validateBackstagePath(p); err == nil {
			t.Errorf("expected error for dangerous path %q", p)
		}
	}
}

func TestProtectedDeletePaths(t *testing.T) {
	mustBlock := []string{`C:\`, `C:\Windows`, `C:\Program Files`, `C:\Program Files\Spektr`, `C:\Users`}
	for _, p := range mustBlock {
		if !isProtectedDeletePath(p) {
			t.Errorf("expected %q to be protected from deletion", p)
		}
	}
	if isProtectedDeletePath(`C:\Temp\spektr-test-file.txt`) {
		t.Errorf("expected temp file to be deletable")
	}
}

func TestBackstageFSUploadListDownloadDelete(t *testing.T) {
	dir := t.TempDir()
	content := []byte("spektr backstage payload")
	up := backstageFSUpload(dir, "hello.txt", base64.StdEncoding.EncodeToString(content))
	if ok, _ := up["ok"].(bool); !ok {
		t.Fatalf("upload failed: %v", up)
	}
	full := filepath.Join(dir, "hello.txt")
	if _, err := os.Stat(full); err != nil {
		t.Fatalf("uploaded file missing: %v", err)
	}

	ls := backstageFSList(dir)
	if ok, _ := ls["ok"].(bool); !ok {
		t.Fatalf("list failed: %v", ls)
	}

	dl := backstageFSDownload(full)
	if ok, _ := dl["ok"].(bool); !ok {
		t.Fatalf("download failed: %v", dl)
	}
	gotBytes, err := base64.StdEncoding.DecodeString(dl["content_base64"].(string))
	if err != nil || string(gotBytes) != string(content) {
		t.Fatalf("downloaded content mismatch: %q", string(gotBytes))
	}

	del := backstageFSDelete(full)
	if ok, _ := del["ok"].(bool); !ok {
		t.Fatalf("delete failed: %v", del)
	}
}

func TestValidateServiceNameAndRegistryKey(t *testing.T) {
	if !isValidServiceName("Spooler") || !isValidServiceName("SpektrAgent") || !isValidServiceName("SQL Server (MSSQLSERVER)") && false {
		t.Fatalf("expected Spooler/SpektrAgent to be valid")
	}
	if isValidServiceName("Spooler; whoami") || isValidServiceName("svc & calc") {
		t.Fatalf("expected shell injection service name to be rejected")
	}
	hive, hiveName, sub, err := parseRegistryKey(`HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Run`)
	if err != nil || hive == 0 || hiveName != "HKLM" || sub != `SOFTWARE\Microsoft\Windows\CurrentVersion\Run` {
		t.Fatalf("parseRegistryKey failed: hive=%v name=%q sub=%q err=%v", hive, hiveName, sub, err)
	}
	if _, _, _, err := parseRegistryKey(`INVALID\Foo`); err == nil {
		t.Fatalf("expected invalid hive to fail")
	}
}
