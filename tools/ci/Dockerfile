# Build from stdin with no repository context. The image contains tools only.
FROM node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS node
FROM ubuntu:26.04@sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd
COPY --from=node /usr/local/ /usr/local/
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers CI=true WRANGLER_SEND_METRICS=false
RUN apt-get update --error-on=any && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      ca-certificates curl git libatomic1 libstdc++6 unzip zip && \
    rm -rf /var/lib/apt/lists/* && node -v && npm -v

ARG TARGETARCH
RUN set -eu; \
    case "$TARGETARCH" in \
      amd64) arch=x64; hash=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb ;; \
      arm64) arch=arm64; hash=e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080 ;; \
      *) exit 1 ;; \
    esac; \
    curl -qfsSL --retry 2 --max-time 90 --proto '=https' --proto-redir '=https' \
      "https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_${arch}.tar.gz" -o /tmp/scan.tgz; \
    echo "$hash  /tmp/scan.tgz" | sha256sum -c -; \
    tar -xzf /tmp/scan.tgz -C /usr/local/bin gitleaks; rm /tmp/scan.tgz

# Cache only the locked headless shell and its Ubuntu libraries.
ARG PW_VERSION=1.66.1
ARG PW_SHA512=94fe5e7c097e8185a29c0c58e7bc3d366af1f38286e714f1c0d90ca7ec328041555c72cb8d222856a46a5b40e02652dc4ddaf8a8e2a3ca2c8c6f7b4b1f124102
RUN set -eu; \
    curl -qfsSL --retry 2 --max-time 90 --proto '=https' \
      "https://registry.npmjs.org/playwright-core/-/playwright-core-$PW_VERSION.tgz" -o /tmp/pw.tgz; \
    echo "$PW_SHA512  /tmp/pw.tgz" | sha512sum -c -; \
    tar -xzf /tmp/pw.tgz -C /tmp; \
    node /tmp/package/cli.js install-deps chromium; \
    rm -rf /tmp/pw.tgz /var/lib/apt/lists/*
RUN node /tmp/package/cli.js install --only-shell chromium && rm -rf /tmp/package

USER ubuntu
WORKDIR /tmp
