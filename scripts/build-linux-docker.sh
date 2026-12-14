#!/usr/bin/env bash
# Builds the Linux installers (.deb, .rpm, .AppImage) inside Docker, so they can
# be produced from macOS or Windows.
#
#   scripts/build-linux-docker.sh            # x86_64 (most PCs)
#   ARCH=arm64 scripts/build-linux-docker.sh # aarch64 (Raspberry Pi, ARM servers)
#
# Installers land in dist-linux/<arch>/. Builds on Ubuntu 22.04 so the result
# runs on that release and everything newer (glibc is forward compatible only).
# On Apple silicon an x86_64 build runs under emulation and takes a while.
set -euo pipefail

ARCH="${ARCH:-amd64}"
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$APP_DIR/dist-linux/$ARCH"
IMAGE="videovault-linux-builder:$ARCH"

mkdir -p "$OUT_DIR"

docker build --platform "linux/$ARCH" -t "$IMAGE" - <<'DOCKERFILE'
FROM ubuntu:22.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential curl wget file ca-certificates git pkg-config \
      libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev libssl-dev \
      libxdo-dev patchelf xdg-utils \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y nodejs && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal
ENV PATH="/root/.cargo/bin:${PATH}"
DOCKERFILE

# The source is mounted read-only and copied inside, so the host's macOS
# node_modules and target/ are never touched or reused.
docker run --rm --platform "linux/$ARCH" \
  -v "$APP_DIR:/src:ro" \
  -v "$OUT_DIR:/out" \
  -v "videovault-cargo-$ARCH:/root/.cargo/registry" \
  -v "videovault-target-$ARCH:/build/src-tauri/target" \
  -e APPIMAGE_EXTRACT_AND_RUN=1 \
  -e NO_STRIP=true \
  "$IMAGE" bash -euo pipefail -c '
    mkdir -p /build
    tar -C /src --exclude=node_modules --exclude=src-tauri/target --exclude=.git \
        --exclude=dist --exclude="dist-linux" -cf - . | tar -C /build -xf -
    cd /build
    npm ci --no-audit --no-fund
    rm -rf src-tauri/target/release/bundle
    npm run tauri build -- --bundles deb,rpm
    find src-tauri/target/release/bundle \( -name "*.deb" -o -name "*.rpm" \) -exec cp {} /out/ \;

    # linuxdeploy (AppImage) is the fragile step, notably under emulation;
    # a failure here must not cost the .deb and .rpm above.
    if npm run tauri build -- --bundles appimage --verbose > /out/appimage-build.log 2>&1; then
      find src-tauri/target/release/bundle -name "*.AppImage" -exec cp {} /out/ \;
      rm -f /out/appimage-build.log
    else
      echo "AppImage failed; see appimage-build.log" >&2
    fi
    ls -la /out
  '

echo "Linux installers are in $OUT_DIR"
