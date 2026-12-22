#!/usr/bin/env bash
# Instala certificado mTLS no agente Linux/macOS do Spektr RMM com permissões restritas.
# Uso: sudo ./install-agent-mtls.sh <agent.crt> <agent.key> [ca.crt]
set -euo pipefail

CERT_SRC="${1:-}"
KEY_SRC="${2:-}"
CA_SRC="${3:-}"
TARGET_DIR="/etc/spektr-rmm/certs"
ENV_FILE="/etc/spektr-rmm/mtls.env"

if [[ -z "$CERT_SRC" || -z "$KEY_SRC" ]]; then
  echo "Uso: sudo $0 <agent.crt> <agent.key> [ca.crt]" >&2
  exit 1
fi

install -d -m 700 "$TARGET_DIR"
install -m 644 "$CERT_SRC" "$TARGET_DIR/agent.crt"
install -m 600 "$KEY_SRC"  "$TARGET_DIR/agent.key"

{
  echo "SPEKTR_TLS_CERT=$TARGET_DIR/agent.crt"
  echo "SPEKTR_TLS_KEY=$TARGET_DIR/agent.key"
  if [[ -n "$CA_SRC" && -f "$CA_SRC" ]]; then
    install -m 644 "$CA_SRC" "$TARGET_DIR/ca.crt"
    echo "SPEKTR_TLS_CA=$TARGET_DIR/ca.crt"
  fi
} > "$ENV_FILE"
chmod 600 "$ENV_FILE"

echo "[OK] Certificados mTLS instalados em $TARGET_DIR e configurados em $ENV_FILE."
if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files | grep -q spektr-agent; then
  systemctl restart spektr-agent
  echo "[OK] Serviço systemd spektr-agent reiniciado."
else
  echo "[INFO] Adicione EnvironmentFile=$ENV_FILE ao serviço systemd/launchd e reinicie o agente."
fi
