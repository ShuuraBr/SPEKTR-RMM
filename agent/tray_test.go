package main

import (
	"strings"
	"testing"
)

func TestDeriveAPIBaseURLAndTrayScript(t *testing.T) {
	if got := deriveAPIBaseURL("wss://api-spektr.objetivaatacadista.com.br/ws"); got != "https://api-spektr.objetivaatacadista.com.br" {
		t.Fatalf("unexpected wss base: %s", got)
	}
	if got := deriveAPIBaseURL("ws://192.168.1.10:3001/ws"); got != "http://192.168.1.10:3001" {
		t.Fatalf("unexpected ws base: %s", got)
	}

	script := buildTrayPowerShellScript("https://api.example.com", "PC-01", "key123", "O'Brien-PC", "2.50.62")
	if !strings.Contains(script, "O''Brien-PC") {
		t.Fatalf("expected single-quote escaping in PowerShell script")
	}
	if !strings.Contains(script, "/api/tickets/from-agent") {
		t.Fatalf("expected ticket endpoint in tray script")
	}
}

func TestTruncateRunesAndXMLEscape(t *testing.T) {
	got := truncateRunes("João Conceição da Silva Pereira Neto", 10)
	if len([]rune(got)) != 10 || !strings.HasSuffix(got, "…") {
		t.Fatalf("unexpected truncated runes: %q", got)
	}
	esc := xmlEscape(`Breno <Admin> & "TI"`)
	if esc != `Breno &lt;Admin&gt; &amp; &quot;TI&quot;` {
		t.Fatalf("unexpected xmlEscape: %q", esc)
	}
}
