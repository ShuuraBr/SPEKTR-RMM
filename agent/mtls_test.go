package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"math/big"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func writeTempTestCert(t *testing.T, dir string) (string, string) {
	t.Helper()
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("generate key: %v", err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: "test-agent"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &priv.PublicKey, priv)
	if err != nil {
		t.Fatalf("create cert: %v", err)
	}
	keyBytes, err := x509.MarshalECPrivateKey(priv)
	if err != nil {
		t.Fatalf("marshal key: %v", err)
	}

	certPath := filepath.Join(dir, "client.crt")
	keyPath := filepath.Join(dir, "client.key")
	_ = os.WriteFile(certPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0600)
	_ = os.WriteFile(keyPath, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyBytes}), 0600)
	return certPath, keyPath
}

func TestLoadAgentMtlsConfig(t *testing.T) {
	// Empty config -> nil (opt-in disabled)
	cfg, err := loadAgentMtlsConfig("", "", "")
	if err != nil || cfg != nil {
		t.Fatalf("expected nil config when no files set, got cfg=%v err=%v", cfg, err)
	}

	// Valid self-signed cert/key + CA
	dir := t.TempDir()
	certPath, keyPath := writeTempTestCert(t, dir)
	cfg, err = loadAgentMtlsConfig(certPath, keyPath, certPath)
	if err != nil || cfg == nil {
		t.Fatalf("expected valid mTLS config, got err=%v", err)
	}
	if len(cfg.Certificates) != 1 || cfg.RootCAs == nil {
		t.Fatalf("expected 1 client cert and non-nil RootCAs")
	}

	// Half-configured cert without key -> error
	if _, err := loadAgentMtlsConfig(certPath, "", ""); err == nil {
		t.Fatalf("expected error when key is missing")
	}
}
