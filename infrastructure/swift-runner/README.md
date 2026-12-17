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
For standalone hosting behind a proxy, set SWIFTLAB_WEB_ORIGIN to the public
web origin (for example, https://studio.example.com) so compiler requests are
checked against that address instead of the server's internal bind address.

The Console uses swiftc for standalone sources and swift run when the root
contains Package.swift. For multiple loose files, use main.swift for top-level
statements. This first version accepts Swift source files only and has no
network access in the job, so packages requiring downloads or resources are
outside its scope. It runs one job per worker with CPU, memory, output and
time limits. SwiftUI projects continue using the browser preview.

## Swift Package Manager on Vercel Hobby

Import the folder containing the root Package.swift. SwiftLab runs its default
executable with the official Linux Swift toolchain. Include package resources,
Package.resolved if applicable, and any dependencies stored inside the folder.
For an external library checked into Vendor/Example, use
`.package(path: "Vendor/Example")` in the root manifest and reference its product
from the executable target.

On Vercel, public HTTPS GitHub dependencies in Swift package manifests are
resolved in a disposable sandbox with access limited to GitHub hosts. Only
manifests and lockfiles are staged during resolution. The resolver then closes
network access before uploading source and resource files and running the
executable. Private repositories, other hosts, and binary artifacts fetched at
build time are outside this support. The self-hosted Docker runner remains
offline and accepts vendored dependencies. The request limit is 128 files and
512 KiB of encoded input. The sandbox has a short execution limit, so projects
that take longer to compile can time out. These limits also apply on Hobby.
