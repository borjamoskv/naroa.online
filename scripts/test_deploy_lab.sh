#!/usr/bin/env bash
# Comprueba que ninguna publicación pueda reactivar el Lab. No usa la red.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
mkdir bin dist .deploy infra
cp -R "$root/infra/legacy-redirect" infra/
touch dist/archivo-viejo.js
export PATH="$tmp/bin:/usr/bin:/bin" TMPDIR="$tmp"
export CF_ZONE_ID=test CF_AUTH_TOKEN=test

cat > bin/wrangler <<'EOF'
#!/usr/bin/env bash
echo "$*" >> uploads
exit "${WRANGLER_STATUS:-0}"
EOF
cat > bin/curl <<'EOF'
#!/usr/bin/env bash
case "$*" in
  *https://api.cloudflare.com/client/v4/) exit 0 ;;
  *) echo curl >> unexpected ;;
esac
EOF
cat > bin/npx <<'EOF'
#!/usr/bin/env bash
echo npx >> unexpected
exit 1
EOF
chmod +x bin/*

for option in --lab --3d lab; do
  if bash "$root/deploy.sh" "$option" --quick --preview > result.log 2>&1; then
    echo "La opción antigua $option sigue habilitada" >&2
    exit 1
  fi
done
[[ ! -e uploads && ! -e unexpected ]]
bash "$root/deploy.sh" --redirect-legacy --preview > result.log
[[ $(cat uploads) == 'pages deploy infra/legacy-redirect --project-name naroaonline --branch preview' ]]
if WRANGLER_STATUS=1 bash "$root/deploy.sh" --redirect-legacy --preview >> result.log; then
  echo "El fallo al publicar la redirección debe propagarse" >&2
  exit 1
fi
if [[ -f unexpected ]]; then
  echo "La redirección intentó modificar el Museo" >&2
  cat unexpected >&2
  exit 1
fi
> uploads
touch infra/legacy-redirect/archivo-viejo.js
if bash "$root/deploy.sh" --redirect-legacy --preview >> result.log; then
  echo "Se aceptó un archivo ajeno a la redirección" >&2
  exit 1
fi
[[ ! -s uploads ]]
bash "$root/deploy.sh" --quick --preview >> result.log
[[ $(cat uploads) == 'pages deploy .deploy --project-name naroagutierrezgil-com --branch preview --commit-dirty=true' ]]
echo "PASS: el despliegue normal solo publica el Museo y la redirección queda aislada"
