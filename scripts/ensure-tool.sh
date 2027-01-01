#!/usr/bin/env bash
# Print the path of a lint tool with the pinned version. Download the tool if PATH has a different version.
# Usage: ensure-tool.sh actionlint|zizmor|shellcheck
# A caller can set <TOOL>_VERSION together with <TOOL>_SHA256 (the checksum of the release archive),
# and TOOLS_DIR (the download directory).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tool="${1:?usage: ensure-tool.sh actionlint|zizmor|shellcheck}"

case "$tool" in
  actionlint) pinned=1.7.12 version="${ACTIONLINT_VERSION:-1.7.12}" sha256="${ACTIONLINT_SHA256:-}" ;;
  zizmor) pinned=1.34.0 version="${ZIZMOR_VERSION:-1.34.0}" sha256="${ZIZMOR_SHA256:-}" ;;
  shellcheck) pinned=0.12.0 version="${SHELLCHECK_VERSION:-0.12.0}" sha256="${SHELLCHECK_SHA256:-}" ;;
  *) echo "ensure-tool: unknown tool: $tool" >&2; exit 2 ;;
esac

# An explicit checksum always selects the download.
if [ -z "$sha256" ] && found="$(command -v "$tool")"; then
  text="$("$found" --version 2>/dev/null || true)"
  if grep -qwF -- "$version" <<<"$text"; then
    echo "$found"
    exit 0
  fi
fi

target="${TOOLS_DIR:-$here/../.tools}/$tool-$version/$tool"
if [ -x "$target" ]; then
  echo "$target"
  exit 0
fi

platform="$(uname -s)-$(uname -m)"
[ "$platform" != Darwin-arm64 ] || platform=Darwin-aarch64
[ "$platform" != Linux-arm64 ] || platform=Linux-aarch64
case "$tool/$platform" in
  actionlint/Linux-x86_64) asset=linux_amd64 known=8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8 ;;
  actionlint/Linux-aarch64) asset=linux_arm64 known=325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6 ;;
  actionlint/Darwin-x86_64) asset=darwin_amd64 known=5b44c3bc2255115c9b69e30efc0fecdf498fdb63c5d58e17084fd5f16324c644 ;;
  actionlint/Darwin-aarch64) asset=darwin_arm64 known=aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f ;;
  zizmor/Linux-x86_64) asset=x86_64-unknown-linux-gnu known=00033f081cb32597a3b65c1eb127d463fa2ea3a568ff3f0c0a0b7eeb4c0fed50 ;;
  zizmor/Linux-aarch64) asset=aarch64-unknown-linux-gnu known=c150b694fae62a0e7f543dfac0ddb3d2662a2016d3948e5fb7c15ac28212f75f ;;
  zizmor/Darwin-x86_64) asset=x86_64-apple-darwin known=ac98b6446bc3bf7d47f977414ffb2f4a61f870bfcd6dc264a859f96b958923e0 ;;
  zizmor/Darwin-aarch64) asset=aarch64-apple-darwin known=11900d0d5422481b8991367e94ae4951f351060948e3ba8cd5d7436c6bc8ae0d ;;
  shellcheck/Linux-x86_64) asset=linux.x86_64 known=11b3672390576d2dc9d7172d52d51a90f917100b07e0f840a1a96bcc6bc9294e ;;
  shellcheck/Linux-aarch64) asset=linux.aarch64 known=67c620344c90f87fe229844d537bc45499c9e6bb93efeb136d0ccf05b6f51aed ;;
  shellcheck/Darwin-x86_64) asset=darwin.x86_64 known=5d7d970bb3b1f4bbc085bb832931732628969873df9e13678cd0204ab540fc65 ;;
  shellcheck/Darwin-aarch64) asset=darwin.aarch64 known=c014f7e5f766d68c9ce6f2cd322f8c2b7e531dc7ad7f008b30ec76b6d606a307 ;;
  *) echo "ensure-tool: no $tool release for $platform" >&2; exit 2 ;;
esac

if [ -z "$sha256" ]; then
  if [ "$version" != "$pinned" ]; then
    echo "ensure-tool: $tool $version is not the pinned version $pinned. Set $(tr '[:lower:]' '[:upper:]' <<<"$tool")_SHA256 also." >&2
    exit 2
  fi
  sha256="$known"
fi

releases="https://github.com"
case "$tool" in
  actionlint) url="$releases/rhysd/actionlint/releases/download/v$version/actionlint_${version}_$asset.tar.gz" member=actionlint ;;
  zizmor) url="$releases/zizmorcore/zizmor/releases/download/v$version/zizmor-$asset.tar.gz" member=zizmor ;;
  shellcheck) url="$releases/koalaman/shellcheck/releases/download/v$version/shellcheck-v$version.$asset.tar.gz" member="shellcheck-v$version/shellcheck" ;;
esac

mkdir -p "$(dirname "$target")"
# Use a temporary directory on the same disk. The move is atomic, so parallel calls are safe.
tmp="$(mktemp -d "$(dirname "$target")/download.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
echo "ensure-tool: download $tool $version" >&2
curl -fsSL --retry 3 -o "$tmp/archive.tar.gz" "$url"
actual="$( (sha256sum "$tmp/archive.tar.gz" 2>/dev/null || shasum -a 256 "$tmp/archive.tar.gz") | cut -d ' ' -f 1)"
if [ "$actual" != "$sha256" ]; then
  echo "ensure-tool: wrong checksum for $url: $actual" >&2
  exit 1
fi
tar -xzf "$tmp/archive.tar.gz" -C "$tmp" "$member"
mv -f "$tmp/$member" "$target"
echo "$target"
