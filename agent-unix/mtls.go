package main

import (
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

func loadUnixMtlsDialer(cfg Config) (*websocket.Dialer, error) {
	certFile := strings.TrimSpace(cfg.TLSCertFile)
	if certFile == "" {
		certFile = strings.TrimSpace(os.Getenv("SPEKTR_TLS_CERT"))
	}
	keyFile := strings.TrimSpace(cfg.TLSKeyFile)
	if keyFile == "" {
		keyFile = strings.TrimSpace(os.Getenv("SPEKTR_TLS_KEY"))
	}
	caFile := strings.TrimSpace(cfg.TLSCAFile)
	if caFile == "" {
		caFile = strings.TrimSpace(os.Getenv("SPEKTR_TLS_CA"))
	}

	dialer := &websocket.Dialer{
		HandshakeTimeout: 15 * time.Second,
	}
	if certFile == "" && keyFile == "" && caFile == "" {
		return dialer, nil
	}

	tlsCfg := &tls.Config{MinVersion: tls.VersionTLS12}
	if certFile != "" || keyFile != "" {
		if certFile == "" || keyFile == "" {
			return nil, fmt.Errorf("both tls_cert_file and tls_key_file must be configured for mTLS")
		}
		cert, err := tls.LoadX509KeyPair(certFile, keyFile)
		if err != nil {
			return nil, fmt.Errorf("load unix mTLS keypair: %w", err)
		}
		tlsCfg.Certificates = []tls.Certificate{cert}
	}
	if caFile != "" {
		pemBytes, err := os.ReadFile(caFile)
		if err != nil {
			return nil, fmt.Errorf("read CA file: %w", err)
		}
		pool, err := x509.SystemCertPool()
		if err != nil || pool == nil {
			pool = x509.NewCertPool()
		}
		if !pool.AppendCertsFromPEM(pemBytes) {
			return nil, fmt.Errorf("invalid CA PEM in %s", caFile)
		}
		tlsCfg.RootCAs = pool
	}
	dialer.TLSClientConfig = tlsCfg
	return dialer, nil
}
