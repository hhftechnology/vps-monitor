# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS web
WORKDIR /web
RUN corepack enable && corepack prepare pnpm@12.29.0 --activate
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY frontend/ ./
ARG VERSION=dev
RUN VITE_APP_VERSION="$VERSION" pnpm run build

FROM --platform=$BUILDPLATFORM golang:1.27.5-bookworm@sha256:d545147393d9f53226bb60624f0f53a6173493c9d3eb456ec800e15b9152036e AS builder
WORKDIR /src
ENV GOTOOLCHAIN=local CGO_ENABLED=0
COPY home/go.mod home/go.sum ./
RUN go mod download && go mod verify
COPY home/ ./
COPY --from=web /web/dist ./internal/static/dist
ARG TARGETARCH
ARG VERSION=dev
RUN --mount=type=cache,target=/root/.cache/go-build \
    GOOS=linux GOARCH="$TARGETARCH" go build -mod=readonly -trimpath -buildvcs=false \
    -ldflags="-s -w -X main.version=$VERSION" -o /out/vps-monitor ./cmd/server

FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssh-client \
    && rm -rf /var/lib/apt/lists/* && mkdir -p /data
WORKDIR /app
COPY LICENSE /usr/share/doc/vps-monitor/LICENSE
COPY --from=web /web/src/design-system/LICENSE /usr/share/doc/vps-monitor/design-system.LICENSE
COPY --from=builder /out/vps-monitor /app/vps-monitor
ARG VERSION=dev
ARG REVISION=local
LABEL org.opencontainers.image.title="VPS Monitor" \
      org.opencontainers.image.authors="HHFTECHNOLOGY" \
      org.opencontainers.image.source="https://github.com/hhftechnology/vps-monitor" \
      org.opencontainers.image.version=$VERSION \
      org.opencontainers.image.revision=$REVISION
EXPOSE 6789
ENTRYPOINT ["/app/vps-monitor"]
