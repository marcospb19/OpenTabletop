# The server with the website and the games, all in one.

FROM node:24-slim AS website
WORKDIR /opentabletop/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
# The client takes its message types and the SDK's from `sdk`.
COPY sdk /opentabletop/sdk
COPY client ./
RUN npm run build

FROM rust:1-slim-trixie AS server
WORKDIR /opentabletop
COPY Cargo.toml Cargo.lock ./
COPY crates crates
RUN cargo build --release --locked -p opentabletop-server

# No shell in there, and nothing runs as root.
FROM gcr.io/distroless/cc-debian13:nonroot
WORKDIR /opentabletop
COPY --from=server /opentabletop/target/release/opentabletop-server ./
COPY --from=website /opentabletop/client/dist website
# The games, bundled by `npm run fixtures`, with their pictures and models.
COPY crates/script/tests/packs packs
EXPOSE 8080
ENTRYPOINT ["./opentabletop-server", "--listen", "0.0.0.0:8080", "--packs", "packs", "--website", "website"]
