#!/usr/bin/env bash
# Comprueba el alcance de --lab sin credenciales ni llamadas de red.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
mkdir bin dist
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

bash "$root/deploy.sh" --lab --quick --preview > result.log
[[ $(cat uploads) == 'pages deploy dist --project-name naroaonline --branch preview --commit-dirty=true' ]]
if WRANGLER_STATUS=1 bash "$root/deploy.sh" --lab --quick --preview >> result.log; then
  echo "El fallo al publicar el Lab debe propagarse" >&2
  exit 1
fi
if [[ -f unexpected ]]; then
  echo "El despliegue del Lab intentó modificar el Museo" >&2
  cat unexpected >&2
  exit 1
fi
echo "PASS: el despliegue del Lab queda limitado a su proyecto de Pages"
