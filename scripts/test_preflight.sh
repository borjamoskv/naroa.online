#!/usr/bin/env bash
# Comprueba el control con un índice temporal, sin tocar el del proyecto.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
mkdir -p classic/data
ca=classic/data/c2pa-ca.pem
cp "$root/$ca" "$ca"
touch .gitignore
# Solo en este repositorio temporal, incluso si se ignoran *.pem o .npmrc.
git add -f -- .gitignore "$ca"

check() {
  local expected=$1 label=$2 status=0
  bash "$root/scripts/preflight.sh" >result.log 2>&1 || status=$?
  if [ "$status" -ne "$expected" ]; then
    echo "Fallo en preflight ($label), código $status, se esperaba $expected" >&2
    exit 1
  fi
}

check 0 'CA pública original'
echo 'extra' >> "$ca"
git add -f -- "$ca"
cp "$root/$ca" "$ca"
check 1 'CA alterada solo en el índice'
git add -f -- "$ca"
cp "$ca" copia.pem
git add -f -- copia.pem
check 1 'misma CA fuera de su ruta'
git rm --cached -q copia.pem

mkdir 'con espacio'
printf '_authToken=%s\n' 'dato-de-prueba' > 'con espacio/.npmrc'
git add -f -- 'con espacio/.npmrc'
check 1 'configuración con credenciales en el índice'
git rm --cached -q 'con espacio/.npmrc'
printf '%s%s\n' '-----BEGIN ' 'PRIVATE KEY-----' > nota.txt
git add -f -- nota.txt
check 1 'marca de clave privada en el índice'
if grep -q 'PRIVATE KEY' result.log; then
  echo 'El control ha impreso el contenido del archivo' >&2
  exit 1
fi
echo 'PASS: control de certificado y credenciales'
