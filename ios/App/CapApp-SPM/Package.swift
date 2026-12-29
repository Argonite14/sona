// swift-tools-version: 5.9
import PackageDescription

// Managed by Capacitor CLI commands. `npx cap sync ios` (run on macOS) creates
// the `symlinks/capacitor-ios` link referenced below and rewrites this file.
let package = Package(
    name: "CapApp-SPM",
    platforms: [.iOS(.v16)],
    products: [
        .library(
            name: "CapApp-SPM",
            targets: ["CapApp-SPM"])
    ],
    dependencies: [
        .package(name: "capacitor-ios", path: "symlinks/capacitor-ios"),
        .package(name: "SonaNativeAudio", path: "../../native-audio")
    ],
    targets: [
        .target(
            name: "CapApp-SPM",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios"),
                .product(name: "SonaNativeAudio", package: "SonaNativeAudio")
            ]
        )
    ]
)
