/**
 * Root helper installed on macOS and allowed through sudo without a password.
 *
 * Everything the calling user can influence is untrusted here: stdin, the environment, Homebrew
 * directories in PATH and files under /usr/local/etc. Configs are rebuilt from an allowlist, so
 * wg-quick hooks such as PostUp can never reach it.
 */
export const MAC_HELPER_VERSION = 'v9';
export const MAC_HELPER_PATH = '/usr/local/libexec/vpn3004-helper';
export const MAC_BUNDLED_WG_INSTALL_DIR = '/usr/local/libexec/vpn3004-wg';

// String.raw keeps shell backslashes intact. Do not use the shell's dollar-brace syntax in here.
const HELPER_TEMPLATE = String.raw`#!/bin/sh
set -e
umask 077
export PATH="@WG_DIR@:/usr/bin:/bin:/usr/sbin:/sbin"
export LC_ALL=C
STATE="/var/db/vpn3004"
LEGACY="/usr/local/etc/wireguard"
CONF="$STATE/wg3004.conf"
ORIG_CONF="$STATE/wg3004.orig.conf"
STOP_CONF="$STATE/stop/wg3004.conf"
DNS_BAK="$STATE/wifi-dns.bak"
LOCKDIR="/var/run/vpn3004.lock"

acquire_lock() {
  i=0
  while ! mkdir "$LOCKDIR" 2>/dev/null; do
    i=$((i + 1))
    if [ "$i" -gt 40 ]; then rm -rf "$LOCKDIR"; break; fi
    sleep 0.15
  done
  trap 'rm -rf "$LOCKDIR"' EXIT INT TERM
}

# Rebuild a config from stdin using known-safe keys only. Anything unexpected rejects the whole file.
sanitize_conf() {
  awk '
    function trim(s) { gsub(/^[ \t]+|[ \t]+$/, "", s); return s }
    function is_key(v) { return length(v) == 44 && v ~ /^[A-Za-z0-9+\/]+=$/ }
    function is_num(v) { return length(v) <= 5 && v ~ /^[0-9]+$/ }
    function is_ip(v) {
      return v ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/ || (v ~ /^[0-9a-fA-F:.]+$/ && v ~ /:/)
    }
    function is_list(v, cidr,   n, i, a, item) {
      n = split(v, a, ",")
      if (n < 1) return 0
      for (i = 1; i <= n; i++) {
        item = trim(a[i])
        if (cidr) sub(/\/[0-9]+$/, "", item)
        if (!is_ip(item)) return 0
      }
      return 1
    }
    function is_endpoint(v) {
      return v ~ /^[A-Za-z0-9][A-Za-z0-9.-]*:[0-9]+$/ || v ~ /^\[[0-9a-fA-F:.]+\]:[0-9]+$/
    }
    function reject() { bad = 1; exit 1 }
    {
      sub(/\r$/, ""); sub(/#.*/, "")
      line = trim($0)
      if (line == "") next
      low = tolower(line)
      if (low == "[interface]" || low == "[peer]") {
        if (low in sections) reject()
        sections[low] = 1
        section = low
        next
      }
      eq = index(line, "=")
      if (section == "" || eq == 0) reject()
      key = tolower(trim(substr(line, 1, eq - 1)))
      val = trim(substr(line, eq + 1))
      if (key in seen) reject()
      seen[key] = 1
      ok = 0
      if (section == "[interface]") {
        if (key == "privatekey") { ok = is_key(val); name = "PrivateKey" }
        else if (key == "address") { ok = is_list(val, 1); name = "Address" }
        else if (key == "dns") { ok = is_list(val, 0); name = "DNS" }
        else if (key == "mtu") { ok = is_num(val); name = "MTU" }
        if (ok) iface = iface name " = " val "\n"
      } else {
        if (key == "publickey") { ok = is_key(val); name = "PublicKey" }
        else if (key == "presharedkey") { ok = is_key(val); name = "PresharedKey" }
        else if (key == "endpoint") { ok = is_endpoint(val); name = "Endpoint" }
        else if (key == "allowedips") { ok = is_list(val, 1); name = "AllowedIPs" }
        else if (key == "persistentkeepalive") { ok = is_num(val); name = "PersistentKeepalive" }
        if (ok) peer = peer name " = " val "\n"
      }
      if (!ok) reject()
    }
    END {
      if (bad) exit 1
      if (!("privatekey" in seen) || !("address" in seen) || !("publickey" in seen)) exit 1
      if (!("endpoint" in seen) || !("allowedips" in seen)) exit 1
      if (!("mtu" in seen)) iface = iface "MTU = 1380\n"
      printf "[Interface]\n%s\n[Peer]\n%s", iface, peer
    }
  '
}

conf_value() {
  awk -v want="$1" 'index($0, want " = ") == 1 { print substr($0, length(want) + 4); exit }' "$2"
}

# Older helpers kept their files where Homebrew users can write. Import them once, re-checked.
import_legacy_state() {
  for name in wg3004.orig.conf wg3004.conf; do
    if [ ! -f "$ORIG_CONF" ] && [ -f "$LEGACY/$name" ]; then
      if sanitize_conf < "$LEGACY/$name" > "$ORIG_CONF.new" 2>/dev/null; then
        mv "$ORIG_CONF.new" "$ORIG_CONF"
      else
        rm -f "$ORIG_CONF.new"
      fi
    fi
  done
  if [ ! -f "$DNS_BAK" ] && [ -f "$LEGACY/wifi-dns.bak" ]; then
    head -c 512 "$LEGACY/wifi-dns.bak" > "$DNS_BAK" || true
  fi
  rm -f "$LEGACY/wg3004.orig.conf" "$LEGACY/wg3004.conf" "$LEGACY/wifi-dns.bak"
}

run_wg_quick() {
  env -i PATH="$PATH" HOME=/var/root LC_ALL=C wg-quick "$@"
}

# "down" only needs the interface name, so it never reads a real config
stop_tunnel() {
  mkdir -p "$STATE/stop"
  echo "[Interface]" > "$STOP_CONF"
  run_wg_quick down "$STOP_CONF" >/dev/null 2>&1 || true
  sleep 0.5
}

flush_dns() {
  dscacheutil -flushcache >/dev/null 2>&1 || true
  killall -HUP mDNSResponder >/dev/null 2>&1 || true
}

backup_wifi_dns() {
  if [ -f "$DNS_BAK" ]; then return 0; fi
  cur="$(networksetup -getdnsservers Wi-Fi 2>/dev/null || true)"
  if echo "$cur" | grep -qi "aren't any"; then
    echo "Empty" > "$DNS_BAK"
  elif echo "$cur" | grep -qE "^(1\.1\.1\.1|8\.8\.8\.8|9\.9\.9\.9)$"; then
    echo "Empty" > "$DNS_BAK"
  elif [ -n "$cur" ]; then
    echo "$cur" | tr "\n" " " > "$DNS_BAK"
  else
    echo "Empty" > "$DNS_BAK"
  fi
}

apply_saved_dns() {
  target="Empty"
  if [ -f "$DNS_BAK" ]; then
    saved="$(tr '\n' ' ' < "$DNS_BAK" 2>/dev/null || true)"
    if echo "$saved" | grep -qE '^[0-9a-fA-F:. ]*[0-9a-fA-F][0-9a-fA-F:. ]*$'; then target="$saved"; fi
  fi
  # shellcheck disable=SC2086
  networksetup -setdnsservers Wi-Fi $target >/dev/null 2>&1 || true
  networksetup -setsearchdomains Wi-Fi Empty >/dev/null 2>&1 || true
}

reset_wifi_dns_for_handshake() {
  apply_saved_dns
  flush_dns
  sleep 0.35
}

restore_wifi_dns() {
  apply_saved_dns
  rm -f "$DNS_BAK"
}

resolve_ipv4() {
  case "$1" in
    *[!0-9.]*) found="$(dscacheutil -q host -a name "$1" 2>/dev/null | awk '/ip_address:/{print $2; exit}')" ;;
    *) found="$1" ;;
  esac
  if echo "$found" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$'; then echo "$found"; fi
}

cleanup_stale_routes() {
  if [ -f "$CONF" ]; then
    ep_host="$(conf_value Endpoint "$CONF" | sed 's/:[0-9]*$//')"
    if [ -n "$ep_host" ]; then
      ep_ip="$(resolve_ipv4 "$ep_host")"
      if [ -n "$ep_ip" ]; then
        route -q -n delete -inet "$ep_ip" >/dev/null 2>&1 || true
      fi
    fi
  fi
  if [ ! -e /var/run/wireguard/wg3004.name ]; then
    route -q -n delete -inet 0.0.0.0/1 >/dev/null 2>&1 || true
    route -q -n delete -inet 128.0.0.0/1 >/dev/null 2>&1 || true
    route -q -n delete -inet6 ::/1 >/dev/null 2>&1 || true
    route -q -n delete -inet6 8000::/1 >/dev/null 2>&1 || true
  fi
}

# Brings up ORIG_CONF, which only ever holds sanitize_conf output
start_tunnel() {
  backup_wifi_dns
  stop_tunnel
  cleanup_stale_routes
  reset_wifi_dns_for_handshake

  WANT_DNS="$(conf_value DNS "$ORIG_CONF" | tr ',' ' ')"
  if [ -z "$WANT_DNS" ] && conf_value AllowedIPs "$ORIG_CONF" | grep -q '0\.0\.0\.0/0'; then
    WANT_DNS="1.1.1.1 8.8.8.8"
  fi
  EP_RAW="$(conf_value Endpoint "$ORIG_CONF")"
  EP_IP="$(resolve_ipv4 "$(echo "$EP_RAW" | sed 's/:[0-9]*$//')")"
  EP_PORT="$(echo "$EP_RAW" | sed 's/.*://')"
  # Keep DNS out of the wg-quick conf so its monitor_daemon never thrashes mDNSResponder on route events
  awk -v ip="$EP_IP" -v port="$EP_PORT" '
    index($0, "DNS = ") == 1 { next }
    ip != "" && index($0, "Endpoint = ") == 1 { print "Endpoint = " ip ":" port; next }
    { print }
  ' "$ORIG_CONF" > "$CONF.build"
  mv "$CONF.build" "$CONF"

  if ! run_wg_quick up "$CONF"; then
    cleanup_stale_routes
    restore_wifi_dns
    flush_dns
    exit 1
  fi
  if [ -n "$WANT_DNS" ]; then
    # shellcheck disable=SC2086
    networksetup -setdnsservers Wi-Fi $WANT_DNS >/dev/null 2>&1 || true
  fi
  flush_dns
}

if [ "$1" = "version" ]; then
  echo "@VERSION@"
  exit 0
fi

mkdir -p "$STATE"
chmod 700 "$STATE"

case "$1" in
  up)
    acquire_lock
    import_legacy_state
    if ! sanitize_conf > "$ORIG_CONF.new"; then
      rm -f "$ORIG_CONF.new"
      echo "Rejected WireGuard config: only standard tunnel settings are allowed" >&2
      exit 5
    fi
    mv "$ORIG_CONF.new" "$ORIG_CONF"
    start_tunnel >&2
    ;;
  up-cached)
    acquire_lock
    import_legacy_state
    if [ ! -f "$ORIG_CONF" ]; then exit 3; fi
    start_tunnel >&2
    conf_value Address "$ORIG_CONF" | sed 's/[/,].*//'
    ;;
  down)
    acquire_lock
    import_legacy_state
    stop_tunnel
    cleanup_stale_routes
    restore_wifi_dns
    flush_dns
    ;;
  repair)
    acquire_lock
    import_legacy_state
    stop_tunnel
    rm -f "$DNS_BAK"
    cleanup_stale_routes
    restore_wifi_dns
    flush_dns
    ;;
  *)
    exit 2
    ;;
esac
`;

export function buildMacHelperScript(): string {
  return HELPER_TEMPLATE.replace('@WG_DIR@', MAC_BUNDLED_WG_INSTALL_DIR).replace('@VERSION@', MAC_HELPER_VERSION);
}
