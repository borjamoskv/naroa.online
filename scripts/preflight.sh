#!/usr/bin/env bash
# preflight.sh — puerta pre-deploy. Corre DENTRO de un repo git.
# Falla (exit 1) si hay secretos/.env trackeados o falta higiene básica.
set -uo pipefail
root=$(git rev-parse --show-toplevel) || exit 1
cd "$root" || exit 1
FAIL=0; WARN=0
red(){ printf '\033[31m✗ %s\033[0m\n' "$1"; FAIL=1; }
yel(){ printf '\033[33m▲ %s\033[0m\n' "$1"; WARN=1; }
grn(){ printf '\033[32m✓ %s\033[0m\n' "$1"; }
PAT='sk_live_[0-9A-Za-z]{16,}|sk_test_[0-9A-Za-z]{16,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|gho_[A-Za-z0-9]{36}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[0-9A-Za-z-]{10,}|-----BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY-----|[0-9]{8,10}:[A-Za-z0-9_-]{35}'
# Se admite solo el certificado público revisado (§12), con todos sus bytes.
# Para renovar la CA hay que revisar y actualizar también esta huella.
CA_SHA256=d2abae00ab1c6b64f849367decebd59806c64988409e8d778adfa253303bb9b5

# Tanto los nombres como los contenidos proceden del índice, incluso antes del
# primer commit. En los registros de CI mostramos solo las rutas, nunca el valor.
scan() {
  local label=$1 options=$2 pattern=$3 hits
  shift 3
  if hits=$(git --literal-pathspecs grep --cached -lE "$options" "$pattern" -- "$@"); then
    red "$label:
$hits"
  elif [ "$?" -ne 1 ]; then
    red "no se pudo comprobar: $label"
  fi
}

check_index() {
  local f sha ignore=0
  local -a sources=() configs=()
  shopt -s nocasematch
  while IFS= read -r -d '' f; do
    if [[ $f =~ (^|/)\.env($|\.) && ! $f =~ \.(example|template|sample)$ ]]; then
      red ".env trackeado: $f"
    fi
    if [[ $f =~ (^|/)\.gitignore$ ]]; then ignore=1; fi
    if [ "$f" = classic/data/c2pa-ca.pem ]; then
      if ! sha=$(git show ":$f" | shasum -a 256) || [ "${sha%% *}" != "$CA_SHA256" ]; then
        red "certificado público C2PA modificado: $f"
      fi
    elif [[ $f =~ \.(pem|key|p12|pfx|pkcs12|keystore)$|(^|/)id_rsa|(^|/)\.pypirc$ && ! $f =~ \.(example|template|sample)$ ]]; then
      red "posible material de clave trackeado: $f"
    fi
    if [[ $f =~ (^|/)\.npmrc$ ]]; then configs+=("$f"); fi
    if [[ $f =~ \.(js|ts|jsx|tsx|mjs|cjs|py|rs|go|rb|php|java|json|ya?ml|toml|env|sh|txt|md|astro|vue|svelte)$ && ! $f =~ package-lock|pnpm-lock|yarn\.lock|node_modules ]]; then
      sources+=("$f")
    fi
    if [[ $f =~ (^|/)(node_modules|dist|\.vercel|\.next|\.output)/ && $WARN == 0 ]]; then
      yel "artefactos de build trackeados (ej. $f)"
    fi
  done
  [ "$ignore" -eq 1 ] || red "falta .gitignore"
  if [ "${#configs[@]}" -gt 0 ]; then
    scan ".npmrc con credenciales" -i '_authToken|_password|:_auth' "${configs[@]}"
  fi
  if [ "${#sources[@]}" -gt 0 ]; then
    scan "posible secreto hardcodeado" -I "$PAT" "${sources[@]}"
  fi
  [ "$FAIL" -eq 0 ] || return 1
  if [ "$WARN" -ne 0 ]; then echo "PREFLIGHT: PASS con avisos"
  else grn "PREFLIGHT: PASS"; fi
}

if ! git ls-files -z | check_index; then
  red "PREFLIGHT: FAIL — no desplegar"
  exit 1
fi
