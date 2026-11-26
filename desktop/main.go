// Spektr RMM — Native Desktop Launcher (Windows)
// Compilado em Go com -H=windowsgui (100% sem console preto)
// Executa a Central Spektr em modo de aplicativo desktop dedicado (Edge WebView2 App Mode)
// com perfil de dados isolado e persistência de login segura em %LOCALAPPDATA%\SpektrRMM\Profile

package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

const (
	DefaultAppURL = "https://spektr.objetivaatacadista.com.br"
	APIURL        = "https://api-spektr.objetivaatacadista.com.br"
	AppName       = "Spektr RMM"
	AppVersion    = "2.50.48"
)

func createShortcuts(exePath string) {
	userProfile := os.Getenv("USERPROFILE")
	if userProfile == "" {
		return
	}

	desktopLnk := filepath.Join(userProfile, "Desktop", "Spektr RMM.lnk")
	startMenuDir := filepath.Join(os.Getenv("APPDATA"), `Microsoft\Windows\Start Menu\Programs`)
	startMenuLnk := filepath.Join(startMenuDir, "Spektr RMM.lnk")

	// Criar atalho na Área de Trabalho se ainda não existir
	if _, err := os.Stat(desktopLnk); os.IsNotExist(err) {
		psScript := fmt.Sprintf(`$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%s'); $s.TargetPath = '%s'; $s.Description = 'Spektr RMM — Central de Gestão & Monitoramento'; $s.Save()`, desktopLnk, exePath)
		cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", psScript)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
		_ = cmd.Run()
	}

	// Criar atalho no Menu Iniciar se ainda não existir
	if _, err := os.Stat(startMenuLnk); os.IsNotExist(err) {
		psScript := fmt.Sprintf(`$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%s'); $s.TargetPath = '%s'; $s.Description = 'Spektr RMM — Central de Gestão & Monitoramento'; $s.Save()`, startMenuLnk, exePath)
		cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", psScript)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
		_ = cmd.Run()
	}
}

func main() {
	exePath, _ := os.Executable()
	go createShortcuts(exePath)

	targetURL := DefaultAppURL
	if len(os.Args) > 1 && os.Args[1] != "" {
		targetURL = os.Args[1]
	}

	// Adicionar parâmetro desktop se ausente
	if !strings.Contains(targetURL, "app=desktop") {
		sep := "?"
		if strings.Contains(targetURL, "?") {
			sep = "&"
		}
		targetURL = targetURL + sep + "app=desktop"
	}

	localAppData := os.Getenv("LOCALAPPDATA")
	if localAppData == "" {
		localAppData = os.Getenv("USERPROFILE")
	}
	profileDir := filepath.Join(localAppData, "SpektrRMM", "DesktopProfile")
	_ = os.MkdirAll(profileDir, 0755)

	// Procurar Edge / WebView2 host no sistema
	edgePaths := []string{
		`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`,
		`C:\Program Files\Microsoft\Edge\Application\msedge.exe`,
		filepath.Join(os.Getenv("LOCALAPPDATA"), `Microsoft\Edge\Application\msedge.exe`),
		`C:\Program Files\Google\Chrome\Application\chrome.exe`,
		`C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`,
	}

	var browserExe string
	for _, p := range edgePaths {
		if _, err := os.Stat(p); err == nil {
			browserExe = p
			break
		}
	}

	if browserExe == "" {
		cmd := exec.Command("cmd", "/c", "start", targetURL)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
		_ = cmd.Start()
		return
	}

	// Argumentos nativos para Desktop App Mode isolado
	userAgent := fmt.Sprintf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 SpektrDesktop/%s", AppVersion)

	args := []string{
		fmt.Sprintf("--app=%s", targetURL),
		fmt.Sprintf("--user-data-dir=%s", profileDir),
		fmt.Sprintf("--user-agent=%s", userAgent),
		"--window-size=1440,900",
		"--app-name=Spektr RMM",
		"--disable-infobars",
		"--disable-features=Translate",
		"--enable-features=OverlayScrollbar",
	}

	cmd := exec.Command(browserExe, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    false,
		CreationFlags: 0x08000000,
	}

	_ = cmd.Start()
}
