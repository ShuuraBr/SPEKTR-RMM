package main

import (
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"os"
	"strings"
)

// loadAgentMtlsConfig loads an optional mTLS client certificate + root CA for
// WebSocket dialing. Re-reading from disk on each reconnect enables zero-downtime
// certificate rotation without restarting the Windows service.
func loadAgentMtlsConfig(certFile, keyFile, caFile string) (*tls.Config, error) {
	if strings.TrimSpace(certFile) == "" {
		certFile = strings.TrimSpace(os.Getenv("SPEKTR_TLS_CERT"))
	}
	if strings.TrimSpace(keyFile) == "" {
		keyFile = strings.TrimSpace(os.Getenv("SPEKTR_TLS_KEY"))
	}
	if strings.TrimSpace(caFile) == "" {
		caFile = strings.TrimSpace(os.Getenv("SPEKTR_TLS_CA"))
	}

	if certFile == "" && keyFile == "" && caFile == "" {
		return nil, nil
	}

	tlsCfg := &tls.Config{
		MinVersion: tls.VersionTLS12,
	}

	if certFile != "" || keyFile != "" {
		if certFile == "" || keyFile == "" {
			return nil, fmt.Errorf("both SPEKTR_TLS_CERT and SPEKTR_TLS_KEY must be set for mTLS")
		}
		cert, err := tls.LoadX509KeyPair(certFile, keyFile)
		if err != nil {
			return nil, fmt.Errorf("load client cert/key: %w", err)
		}
		tlsCfg.Certificates = []tls.Certificate{cert}
	}

	if caFile != "" {
		pemBytes, err := os.ReadFile(caFile)
		if err != nil {
			return nil, fmt.Errorf("read CA bundle: %w", err)
		}
		pool, err := x509.SystemCertPool()
		if err != nil || pool == nil {
			pool = x509.NewCertPool()
		}
		if !pool.AppendCertsFromPEM(pemBytes) {
			return nil, fmt.Errorf("no valid certificates found in CA bundle %s", caFile)
		}
		tlsCfg.RootCAs = pool
	}

	return tlsCfg, nil
}
