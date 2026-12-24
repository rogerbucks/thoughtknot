// swift-tools-version: 6.0
// ThoughtKnotCore: the save rules of the research app, for the iPhone, iPad and Mac apps. No outside dependencies.
// Licence: MPL-2.0, as the rest of ThoughtKnot.
import PackageDescription

let package = Package(
    name: "ThoughtKnotCore",
    platforms: [.macOS(.v14), .iOS(.v17)],
    products: [
        .library(name: "ThoughtKnotCore", targets: ["ThoughtKnotCore"]),
        .library(name: "ThoughtKnotShell", targets: ["ThoughtKnotShell"]),
    ],
    targets: [
        .target(name: "ThoughtKnotCore"),
        // The web view that holds the research app's page, for macOS and iOS. Elsewhere it builds to nothing.
        .target(
            name: "ThoughtKnotShell", dependencies: ["ThoughtKnotCore"],
            swiftSettings: [.swiftLanguageMode(.v5)]),
        // A Mac window around that web view, on made-up data, to try the page outside Claude.
        .executableTarget(
            name: "ThoughtKnotMac", dependencies: ["ThoughtKnotCore", "ThoughtKnotShell"],
            swiftSettings: [.swiftLanguageMode(.v5)]),
        .testTarget(name: "ThoughtKnotCoreTests", dependencies: ["ThoughtKnotCore"]),
    ]
)
