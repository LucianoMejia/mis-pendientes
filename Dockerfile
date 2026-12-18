# Alternativa a Pterodactyl: correr con Docker.
FROM golang:1.24-alpine AS build
WORKDIR /src
COPY . .
ARG VERSION=docker
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /mis-pendientes . && mkdir -p /data

FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /app
COPY --from=build /mis-pendientes /app/mis-pendientes
COPY --from=build --chown=65532:65532 /data /app/data
ENV DATA_DIR=/app/data PORT=3000
EXPOSE 3000
VOLUME ["/app/data"]
ENTRYPOINT ["/app/mis-pendientes"]
