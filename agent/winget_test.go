package main

import "testing"

func TestIsValidWingetID(t *testing.T) {
	valid := []string{"Google.Chrome", "7zip.7zip", "Adobe.Acrobat.Reader.64-bit", "Notepad++.Notepad++", "Python.Python.3.12"}
	for _, id := range valid {
		if !isValidWingetID(id) {
			t.Errorf("esperava ID válido para %q", id)
		}
	}
	invalid := []string{"", "--all", "Google.Chrome; calc.exe", "Google.Chrome && whoami", "$(id)", "a", "pkg|evil"}
	for _, id := range invalid {
		if isValidWingetID(id) {
			t.Errorf("esperava ID rejeitado (anti-injection) para %q", id)
		}
	}
}

func TestParseWingetUpgradeOutputPTBR(t *testing.T) {
	sample := "\r- \r\\ \r| \rNome                           Id                           Versão     Disponível Origem\r\n" +
		"----------------------------------------------------------------------------------------\r\n" +
		"Google Chrome                  Google.Chrome                130.0.1    131.0.2    winget\r\n" +
		"7-Zip 23.01 (x64)              7zip.7zip                    23.01      24.08      winget\r\n" +
		"Notepad++ (64-bit x64)         Notepad++.Notepad++          8.6.9      8.7.1      winget\r\n" +
		"3 atualizações disponíveis.\r\n"

	apps := parseWingetUpgradeOutput(sample)
	if len(apps) != 3 {
		t.Fatalf("esperava 3 apps, obteve %d: %+v", len(apps), apps)
	}
	if apps[0].PackageID != "Google.Chrome" || apps[0].InstalledVersion != "130.0.1" || apps[0].AvailableVersion != "131.0.2" {
		t.Errorf("app[0] inesperado: %+v", apps[0])
	}
	if apps[1].PackageID != "7zip.7zip" || apps[1].AvailableVersion != "24.08" {
		t.Errorf("app[1] inesperado: %+v", apps[1])
	}
	if apps[2].PackageID != "Notepad++.Notepad++" || apps[2].AvailableVersion != "8.7.1" {
		t.Errorf("app[2] inesperado: %+v", apps[2])
	}
}

func TestParseWingetUpgradeOutputENUS(t *testing.T) {
	sample := "Name                  Id                              Version   Available Source\n" +
		"--------------------------------------------------------------------------------\n" +
		"Adobe Acrobat Reader  Adobe.Acrobat.Reader.64-bit     24.001    24.005    winget\n" +
		"1 upgrades available.\n"

	apps := parseWingetUpgradeOutput(sample)
	if len(apps) != 1 {
		t.Fatalf("esperava 1 app, obteve %d: %+v", len(apps), apps)
	}
	if apps[0].PackageID != "Adobe.Acrobat.Reader.64-bit" || apps[0].AvailableVersion != "24.005" {
		t.Errorf("app[0] inesperado: %+v", apps[0])
	}
}

func TestSanitizeRDPFilename(t *testing.T) {
	if got := sanitizeRDPFilename("relatorio_2026.pdf"); got != "relatorio_2026.pdf" {
		t.Errorf("esperava relatorio_2026.pdf, obteve %q", got)
	}
	if got := sanitizeRDPFilename(`..\..\Windows\System32\evil.exe`); got != "evil.exe" {
		t.Errorf("path traversal nao foi sanitizado para basename: %q", got)
	}
	for _, bad := range []string{"", ".", "..", "a:b.txt", "bad|name.exe", "x*y.bat"} {
		if got := sanitizeRDPFilename(bad); got != "" {
			t.Errorf("esperava rejeicao para %q, obteve %q", bad, got)
		}
	}
}
