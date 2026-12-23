#!/bin/zsh
set -eu
umask 077

script_dir="${0:A:h}"
repo_root="${script_dir:h:h:h:h}"
approved_root="/Users/rossstafford/projects/cart-agent"
frontend_env="$approved_root/staffordos/ui/operator-frontend/.env.local"
issuer_env="$approved_root/staffordos/operator-issuer/.env.local"
render_cli_config="${RENDER_CLI_CONFIG:-$HOME/.render/cli.yaml}"
node_bin="/Users/rossstafford/.nvm/versions/node/v22.17.0/bin/node"
next_bin="$approved_root/staffordos/ui/operator-frontend/node_modules/next/dist/bin/next"
dependency_node_modules="$approved_root/staffordos/ui/operator-frontend/node_modules"
runtime_node_modules="$repo_root/staffordos/ui/operator-frontend/node_modules"
session_database="postgresql://rossstafford@127.0.0.1:5432/shopifixer_s00702p_20260730_local"
issuer_log="/private/tmp/staffordos-blueprint-production-issuer.log"
auth_log="/private/tmp/staffordos-blueprint-production-auth.log"
blueprint_log="/private/tmp/staffordos-blueprint-production-frontend.log"

for required in "$frontend_env" "$issuer_env" "$render_cli_config" "$node_bin" "$next_bin" "$dependency_node_modules/pg/package.json"; do
  [[ -r "$required" ]] || { print -u2 "BLUEPRINT_PRODUCTION_APPROVED_CONFIGURATION_UNAVAILABLE"; exit 2; }
done
if [[ "$runtime_node_modules" != "$dependency_node_modules" && ! -e "$runtime_node_modules" && ! -L "$runtime_node_modules" ]]; then
  ln -s "$dependency_node_modules" "$runtime_node_modules"
fi
[[ -d "$runtime_node_modules/next" && -d "$runtime_node_modules/pg" ]] || {
  print -u2 "BLUEPRINT_PRODUCTION_SHARED_DEPENDENCIES_UNAVAILABLE"
  exit 2
}
for port in 8787 3000 3220; do
  if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; then
    print -u2 "BLUEPRINT_PRODUCTION_PORT_IN_USE:$port"
    exit 2
  fi
done

set -a
. "$issuer_env"
. "$frontend_env"
set +a

[[ -n "${STAFFORDOS_OPERATOR_ALLOWED_SUBJECTS:-}" && -n "${STAFFORDOS_OPERATOR_FRONTEND_SESSION_SECRET:-}" ]] || {
  print -u2 "BLUEPRINT_PRODUCTION_OWNER_AUTHORITY_UNAVAILABLE"
  exit 2
}

render_api_key="$(awk '/^[[:space:]]+key:/{print $2; exit}' "$render_cli_config")"
[[ -n "$render_api_key" ]] || { print -u2 "BLUEPRINT_PRODUCTION_BACKEND_CREDENTIAL_SOURCE_UNAVAILABLE"; exit 2; }
env_payload="$(/usr/bin/curl -fsS --connect-timeout 5 --max-time 15 -H "Authorization: Bearer $render_api_key" "https://api.render.com/v1/services/srv-d47kiehr0fns73fh5vr0/env-vars" 2>/dev/null)" || {
  print -u2 "BLUEPRINT_PRODUCTION_BACKEND_CREDENTIAL_LOOKUP_FAILED"
  exit 2
}
internal_api_key="$(print -r -- "$env_payload" | jq -r '.[] | select(.envVar.key == "INTERNAL_API_KEY") | .envVar.value // empty' | head -n 1)"
unset render_api_key env_payload
[[ -n "$internal_api_key" ]] || { print -u2 "BLUEPRINT_PRODUCTION_BACKEND_CREDENTIAL_MISSING"; exit 2; }

export PATH="${node_bin:h}:/opt/homebrew/bin:/usr/bin:/bin"
export NODE_PATH="$approved_root/staffordos/ui/operator-frontend/node_modules"
export DATABASE_URL="$session_database"
export STAFFORDOS_OPERATOR_HANDOFF_DATABASE_URL="$session_database"
export STAFFORDOS_OPERATOR_HANDOFF_ENCRYPTION_KEY="${STAFFORDOS_OPERATOR_HANDOFF_ENCRYPTION_KEY:-$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')}"
export STAFFORDOS_OPERATOR_HANDOFF_SHARED_SECRET="${STAFFORDOS_OPERATOR_HANDOFF_SHARED_SECRET:-$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')}"
export STAFFORDOS_OPERATOR_FRONTEND_HANDOFF_URL="http://127.0.0.1:3000/api/operator/auth/callback"
export STAFFORDOS_OPERATOR_ROLES="staffordmedia_revenue_operator"
export STAFFORDOS_OPERATOR_FRONTEND_SESSION_TTL_SECONDS=1800
export STAFFORDOS_REAL_PROSPECT_SEND_ENABLED=0

children=()
cleanup() {
  for child in $children; do kill "$child" 2>/dev/null || true; done
  for child in $children; do wait "$child" 2>/dev/null || true; done
}
trap cleanup INT TERM EXIT

(
  export PORT=8787
  cd "$repo_root"
  exec "$node_bin" staffordos/operator-issuer/src/index.mjs
) >"$issuer_log" 2>&1 &
children+=($!)

(
  unset INTERNAL_API_KEY STAFFORDOS_BLUEPRINT_PRODUCTION_OPERATOR_ENABLED
  export STAFFORDOS_OPERATOR_FRONTEND_ORIGIN="http://127.0.0.1:3000"
  export STAFFORDOS_BLUEPRINT_PRODUCTION_AUTH_CONTINUATION_ENABLED=1
  cd "$repo_root/staffordos/ui/operator-frontend"
  exec "$node_bin" "$next_bin" dev --webpack --hostname 127.0.0.1 --port 3000
) >"$auth_log" 2>&1 &
children+=($!)

(
  unset STAFFORDOS_BLUEPRINT_PRODUCTION_AUTH_CONTINUATION_ENABLED
  export INTERNAL_API_KEY="$internal_api_key"
  export STAFFORDOS_INTAKE_API_URL="https://cart-agent-api.onrender.com"
  export STAFFORDOS_OPERATOR_FRONTEND_ORIGIN="http://127.0.0.1:3220"
  export STAFFORDOS_BLUEPRINT_PRODUCTION_OPERATOR_ENABLED=1
  export STAFFORDOS_LOCAL_OPERATOR_WRITES_ENABLED=true
  export STAFFORDOS_LOCAL_OPERATOR_BIND_HOST=127.0.0.1
  export STAFFORDOS_LOCAL_OPERATOR_BUNDLER=webpack
  export NODE_ENV=development
  export PORT=3220
  cd "$repo_root/staffordos/ui/operator-frontend"
  exec "$node_bin" server.mjs
) >"$blueprint_log" 2>&1 &
children+=($!)
unset internal_api_key

print "Blueprint authentication: http://127.0.0.1:3000"
print "Blueprint production operator: http://127.0.0.1:3220/operator/blueprints"
while true; do
  for child in $children; do kill -0 "$child" 2>/dev/null || { print -u2 "BLUEPRINT_PRODUCTION_RUNTIME_EXITED"; exit 1; }; done
  sleep 2
done
