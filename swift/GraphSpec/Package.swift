// swift-tools-version: 6.0
// GraphSpec for Swift: the process core of the graph spec, with no outside dependencies.
// Licence: MPL-2.0, as the JavaScript and Python libraries.
import PackageDescription

let package = Package(
    name: "GraphSpec",
    platforms: [.macOS(.v13), .iOS(.v16)],
    products: [.library(name: "GraphSpec", targets: ["GraphSpec"])],
    targets: [
        .target(name: "GraphSpec"),
        .testTarget(name: "GraphSpecTests", dependencies: ["GraphSpec"]),
    ]
)
