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
	"syscall"
)

const (
	DefaultAppURL = "https://spektr.objetivaatacadista.com.br"
	AppName       = "Spektr RMM"
)

func main() {
	targetURL := DefaultAppURL
	if len(os.Args) > 1 && os.Args[1] != "" {
		targetURL = os.Args[1]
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
		// Fallback para o comando padrão do sistema
		cmd := exec.Command("cmd", "/c", "start", targetURL)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
		_ = cmd.Start()
		return
	}

	// Argumentos para rodar como Aplicação Desktop Nativa (janela própria, sem barra de navegação/URL)
	args := []string{
		fmt.Sprintf("--app=%s", targetURL),
		fmt.Sprintf("--user-data-dir=%s", profileDir),
		"--window-size=1400,900",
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
