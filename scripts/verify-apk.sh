#!/usr/bin/env bash
set -euo pipefail
APK="${1:?APK path required}"
NICHE="${2:?Canonical niche required}"
test -s "$APK"
# Reject HTML downloads, malformed ZIP files and missing binary Android content.
python3 - "$APK" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as apk:
    if apk.testzip() is not None: raise SystemExit('APK ZIP integrity check failed')
    names = set(apk.namelist())
    if 'AndroidManifest.xml' not in names or 'classes.dex' not in names: raise SystemExit('Not an Android APK')
    if apk.read('AndroidManifest.xml')[:4] != bytes([3, 0, 8, 0]): raise SystemExit('Android manifest is not binary AXML')
PY
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
test -n "$SDK"
BUILD_TOOLS="$(find "$SDK/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)"
"$BUILD_TOOLS/apksigner" verify --verbose --print-certs "$APK" > /tmp/swish-apk-signature.txt
cat /tmp/swish-apk-signature.txt
if [ -z "${SWISH_RELEASE_CERT_SHA256:-}" ]; then echo 'Expected persistent release certificate SHA-256 is required'; exit 1; fi
# Android Build Tools has used both the legacy `Signer #1` and the
# scheme-specific `V2 Signer` labels. Parse either label, but still require the
# expected persistent certificate rather than treating a missing value as valid.
ACTUAL_CERT="$(awk '
  tolower($0) ~ /^[[:space:]]*(signer #[0-9]+|v[0-9.]+ signer): certificate sha-?256 digest:/ {
    value=$0
    sub(/^.*:[[:space:]]*/, "", value)
    gsub(/[:[:space:]]/, "", value)
    print tolower(value)
    exit
  }
' /tmp/swish-apk-signature.txt)"
EXPECTED_CERT=$(printf '%s' "$SWISH_RELEASE_CERT_SHA256" | tr -d ':[:space:]' | tr '[:upper:]' '[:lower:]')
if [ -z "$ACTUAL_CERT" ] || [ "$ACTUAL_CERT" != "$EXPECTED_CERT" ]; then
 echo "APK is not signed by the approved persistent certificate: expected=$EXPECTED_CERT actual=${ACTUAL_CERT:-unavailable}"
 exit 1
fi
test "$(awk -F: 'tolower($1) ~ /^[[:space:]]*number of signers[[:space:]]*$/ { value=$2; gsub(/[[:space:]]/, "", value); print value; exit }' /tmp/swish-apk-signature.txt)" = 1 || { echo 'Exactly one APK signer is required'; exit 1; }
"$BUILD_TOOLS/aapt" dump badging "$APK" > /tmp/swish-apk-badging.txt
node - "$NICHE" <<'NODE'
const fs = require('node:fs');
const product = require(process.cwd() + '/niche-modules.json').products[process.argv[2]];
if (!product) throw new Error('Unknown niche');
const badging = fs.readFileSync('/tmp/swish-apk-badging.txt', 'utf8');
if (!badging.includes("package: name='" + product.androidPackage + "'")) throw new Error('APK package identity mismatch');
if (!badging.includes("application-label:'" + product.name + "'")) throw new Error('APK app label mismatch');
if (!badging.includes("targetSdkVersion:'36'")) throw new Error('APK must target Android 16 (API 36) for Google Play submissions');
if (!badging.includes('launchable-activity:')) throw new Error('APK has no launcher activity');
console.log('APK ZIP, signature, package, label and launcher verified for ' + product.id);
NODE
# Device launch, authentication and inventory checks remain separate release gates.
