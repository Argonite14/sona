// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "SonaNativeAudio",
    platforms: [.iOS(.v16)],
    products: [
        .library(
            name: "SonaNativeAudio",
            targets: ["SonaNativeAudio"])
    ],
    dependencies: [
        // Rewritten by `npx cap sync ios` to the Capacitor checkout in this repo.
        .package(name: "capacitor-ios", path: "../ios/App/CapApp-SPM/symlinks/capacitor-ios")
    ],
    targets: [
        .target(
            name: "SonaNativeAudio",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios")
            ],
            path: "ios/Sources/SonaNativeAudio")
    ]
)
