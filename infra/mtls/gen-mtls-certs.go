// infra/mtls/gen-mtls-certs.go
// Spektr RMM — Gerador zero-dependência de CA Privada e Certificados mTLS de Agentes (ECDSA P-256)
// Uso:
//   go run infra/mtls/gen-mtls-certs.go -action init-ca -out infra/mtls/pki
//   go run infra/mtls/gen-mtls-certs.go -action issue -cn <machine_id> -out infra/mtls/pki
//   go run infra/mtls/gen-mtls-certs.go -action fingerprint -cert infra/mtls/pki/<machine_id>.crt
package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/pem"
	"flag"
	"fmt"
	"math/big"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var safeNameRe = regexp.MustCompile(`[^A-Za-z0-9._-]+`)

func fatal(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "[ERRO] "+format+"\n", args...)
	os.Exit(1)
}

func randomSerial() *big.Int {
	limit := new(big.Int).Lsh(big.NewInt(1), 128)
	n, err := rand.Int(rand.Reader, limit)
	if err != nil {
		fatal("gerar serial: %v", err)
	}
	return n
}

func writePEM(path, pemType string, der []byte, perm os.FileMode) {
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, perm)
	if err != nil {
		fatal("gravar %s: %v", path, err)
	}
	defer f.Close()
	if err := pem.Encode(f, &pem.Block{Type: pemType, Bytes: der}); err != nil {
		fatal("encode PEM %s: %v", path, err)
	}
}

func certFingerprintSHA256(der []byte) string {
	sum := sha256.Sum256(der)
	return hex.EncodeToString(sum[:])
}

func initCA(outDir, org string, days int, force bool) {
	if err := os.MkdirAll(outDir, 0700); err != nil {
		fatal("criar diretório %s: %v", outDir, err)
	}
	caCertPath := filepath.Join(outDir, "ca.crt")
	caKeyPath := filepath.Join(outDir, "ca.key")
	if !force {
		if _, err := os.Stat(caCertPath); err == nil {
			fatal("CA já existe em %s (use -force para sobrescrever)", caCertPath)
		}
	}

	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		fatal("gerar chave CA: %v", err)
	}

	now := time.Now().UTC()
	tmpl := &x509.Certificate{
		SerialNumber: randomSerial(),
		Subject: pkix.Name{
			Organization: []string{org},
			CommonName:   "Spektr RMM Agent Root CA",
		},
		NotBefore:             now.Add(-5 * time.Minute),
		NotAfter:              now.AddDate(0, 0, days),
		KeyUsage:              x509.KeyUsageCertSign | x509.KeyUsageCRLSign | x509.KeyUsageDigitalSignature,
		BasicConstraintsValid: true,
		IsCA:                  true,
		MaxPathLen:            1,
	}

	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &priv.PublicKey, priv)
	if err != nil {
		fatal("assinar CA: %v", err)
	}
	keyDER, err := x509.MarshalECPrivateKey(priv)
	if err != nil {
		fatal("serializar chave CA: %v", err)
	}

	writePEM(caCertPath, "CERTIFICATE", der, 0644)
	writePEM(caKeyPath, "EC PRIVATE KEY", keyDER, 0600)

	fmt.Printf("[OK] CA privada criada com sucesso!\n")
	fmt.Printf("  Certificado CA : %s\n", caCertPath)
	fmt.Printf("  Chave privada  : %s (NUNCA versionar no Git)\n", caKeyPath)
	fmt.Printf("  Validade       : %d dias (até %s)\n", days, tmpl.NotAfter.Format("2006-01-02"))
	fmt.Printf("  SHA-256        : %s\n", certFingerprintSHA256(der))
}

func loadCA(outDir string) (*x509.Certificate, *ecdsa.PrivateKey) {
	certBytes, err := os.ReadFile(filepath.Join(outDir, "ca.crt"))
	if err != nil {
		fatal("ler ca.crt (execute -action init-ca primeiro): %v", err)
	}
	block, _ := pem.Decode(certBytes)
	if block == nil {
		fatal("ca.crt inválido (PEM não encontrado)")
	}
	caCert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		fatal("parse ca.crt: %v", err)
	}

	keyBytes, err := os.ReadFile(filepath.Join(outDir, "ca.key"))
	if err != nil {
		fatal("ler ca.key: %v", err)
	}
	kBlock, _ := pem.Decode(keyBytes)
	if kBlock == nil {
		fatal("ca.key inválido (PEM não encontrado)")
	}
	caKey, err := x509.ParseECPrivateKey(kBlock.Bytes)
	if err != nil {
		fatal("parse ca.key: %v", err)
	}
	return caCert, caKey
}

func issueClientCert(outDir, cn, org string, days int) {
	cn = strings.TrimSpace(cn)
	if cn == "" {
		fatal("informe -cn <machine_id> para emitir certificado de agente")
	}
	caCert, caKey := loadCA(outDir)

	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		fatal("gerar chave cliente: %v", err)
	}

	now := time.Now().UTC()
	tmpl := &x509.Certificate{
		SerialNumber: randomSerial(),
		Subject: pkix.Name{
			Organization: []string{org},
			CommonName:   cn,
		},
		NotBefore:   now.Add(-5 * time.Minute),
		NotAfter:    now.AddDate(0, 0, days),
		KeyUsage:    x509.KeyUsageDigitalSignature,
		ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth},
	}

	der, err := x509.CreateCertificate(rand.Reader, tmpl, caCert, &priv.PublicKey, caKey)
	if err != nil {
		fatal("assinar certificado de agente: %v", err)
	}
	keyDER, err := x509.MarshalECPrivateKey(priv)
	if err != nil {
		fatal("serializar chave de agente: %v", err)
	}

	clientsDir := filepath.Join(outDir, "agents")
	if err := os.MkdirAll(clientsDir, 0700); err != nil {
		fatal("criar diretório %s: %v", clientsDir, err)
	}
	safe := safeNameRe.ReplaceAllString(cn, "_")
	certPath := filepath.Join(clientsDir, safe+".crt")
	keyPath := filepath.Join(clientsDir, safe+".key")

	writePEM(certPath, "CERTIFICATE", der, 0644)
	writePEM(keyPath, "EC PRIVATE KEY", keyDER, 0600)

	fmt.Printf("[OK] Certificado mTLS emitido para agente CN=%s\n", cn)
	fmt.Printf("  Certificado : %s\n", certPath)
	fmt.Printf("  Chave       : %s\n", keyPath)
	fmt.Printf("  Validade    : %d dias (até %s)\n", days, tmpl.NotAfter.Format("2006-01-02"))
	fmt.Printf("  SHA-256     : %s\n", certFingerprintSHA256(der))
	fmt.Printf("  Revogação   : adicione o SHA-256 acima em MTLS_REVOKED_FINGERPRINTS\n")
}

func printFingerprint(certPath string) {
	if strings.TrimSpace(certPath) == "" {
		fatal("informe -cert <caminho.crt>")
	}
	b, err := os.ReadFile(certPath)
	if err != nil {
		fatal("ler %s: %v", certPath, err)
	}
	block, _ := pem.Decode(b)
	if block == nil {
		fatal("arquivo PEM inválido: %s", certPath)
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		fatal("parse certificado: %v", err)
	}
	fmt.Printf("CN      : %s\n", cert.Subject.CommonName)
	fmt.Printf("Expira  : %s\n", cert.NotAfter.Format("2006-01-02"))
	fmt.Printf("SHA-256 : %s\n", certFingerprintSHA256(block.Bytes))
}

func main() {
	action := flag.String("action", "init-ca", "Ação: init-ca | issue | fingerprint")
	outDir := flag.String("out", "infra/mtls/pki", "Diretório PKI (gitignored)")
	cn := flag.String("cn", "", "Common Name (machine_id do endpoint)")
	org := flag.String("org", "Spektr RMM", "Organização do certificado")
	days := flag.Int("days", 0, "Validade em dias (padrão: 1825 CA, 365 agente)")
	certFile := flag.String("cert", "", "Arquivo .crt para calcular fingerprint")
	force := flag.Bool("force", false, "Sobrescrever CA existente")
	flag.Parse()

	switch strings.ToLower(strings.TrimSpace(*action)) {
	case "init-ca":
		d := *days
		if d <= 0 {
			d = 1825
		}
		initCA(*outDir, *org, d, *force)
	case "issue":
		d := *days
		if d <= 0 {
			d = 365
		}
		issueClientCert(*outDir, *cn, *org, d)
	case "fingerprint":
		printFingerprint(*certFile)
	default:
		fatal("ação desconhecida: %s (use init-ca | issue | fingerprint)", *action)
	}
}
