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

func TestLoadUnixMtlsDialer(t *testing.T) {
	d, err := loadUnixMtlsDialer(Config{})
	if err != nil || d == nil || d.TLSClientConfig != nil {
		t.Fatalf("expected standard dialer with nil TLSClientConfig when unset, got err=%v", err)
	}

	dir := t.TempDir()
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("generate key: %v", err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(2),
		Subject:      pkix.Name{CommonName: "unix-agent"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &priv.PublicKey, priv)
	if err != nil {
		t.Fatalf("create cert: %v", err)
	}
	keyBytes, _ := x509.MarshalECPrivateKey(priv)
	certPath := filepath.Join(dir, "unix.crt")
	keyPath := filepath.Join(dir, "unix.key")
	_ = os.WriteFile(certPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0600)
	_ = os.WriteFile(keyPath, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyBytes}), 0600)

	d, err = loadUnixMtlsDialer(Config{TLSCertFile: certPath, TLSKeyFile: keyPath, TLSCAFile: certPath})
	if err != nil || d.TLSClientConfig == nil || len(d.TLSClientConfig.Certificates) != 1 || d.TLSClientConfig.RootCAs == nil {
		t.Fatalf("expected valid unix mTLS dialer, got err=%v", err)
	}

	if _, err := loadUnixMtlsDialer(Config{TLSCertFile: certPath}); err == nil {
		t.Fatalf("expected error when tls_key_file is missing")
	}
}
