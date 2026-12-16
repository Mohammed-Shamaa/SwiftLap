# Linux Swift runner

Run this service on a dedicated Linux host with a rootless Docker daemon. Keep
the listener on loopback behind an HTTPS proxy with request rate limiting.
Do not mount the host Docker socket into the Swift job containers.

Pull the official compiler image, then start the runner with Node 22 or later:

    docker pull swift:6.2-jammy
    export SWIFTLAB_RUNNER_TOKEN="$(openssl rand -hex 32)"
    node infrastructure/swift-runner/server.mjs

Set the same token and the runner's HTTPS base URL as server-side environment
variables on the web app: SWIFTLAB_RUNNER_TOKEN and SWIFTLAB_RUNNER_URL.

The Console uses swiftc for standalone sources and swift run when the root
contains Package.swift. For multiple loose files, use main.swift for top-level
statements. This first version accepts Swift source files only and has no
network access in the job, so packages requiring downloads or resources are
outside its scope. It runs one job per worker with CPU, memory, output and
time limits. SwiftUI projects continue using the browser preview.
