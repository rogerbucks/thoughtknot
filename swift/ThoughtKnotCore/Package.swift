// swift-tools-version: 6.0
// ThoughtKnotCore: the save rules of the research app, for the iPhone, iPad and Mac apps. The libraries have no
// outside dependencies. The Mac program alone links one: the updater.
// Licence: MPL-2.0, as the rest of ThoughtKnot.
import PackageDescription

let package = Package(
    name: "ThoughtKnotCore",
    platforms: [.macOS(.v14), .iOS(.v17)],
    products: [
        .library(name: "ThoughtKnotCore", targets: ["ThoughtKnotCore"]),
        .library(name: "ThoughtKnotShell", targets: ["ThoughtKnotShell"]),
    ],
    dependencies: [
        // The updater of the Mac app. The iPhone, iPad and Linux builds never link it.
        .package(url: "https://github.com/sparkle-project/Sparkle", exact: "2.11.1")
    ],
    targets: [
        // SQLite is part of the system on every platform. Linux reaches it through this map; Apple has its own module.
        .systemLibrary(name: "CSQLite", pkgConfig: "sqlite3", providers: [.apt(["libsqlite3-dev"])]),
        .target(
            name: "ThoughtKnotCore",
            dependencies: [.target(name: "CSQLite", condition: .when(platforms: [.linux]))]),
        // The web view that holds the research app's page, for macOS and iOS. Elsewhere it builds to nothing.
        .target(
            name: "ThoughtKnotShell", dependencies: ["ThoughtKnotCore"],
            swiftSettings: [.swiftLanguageMode(.v5)]),
        // Asks Claude through Claude Code on a Mac. On iPhone and iPad it builds to nothing.
        .target(name: "ThoughtKnotClaude", dependencies: ["ThoughtKnotCore"]),
        // A Mac window around that web view, on made-up data, to try the page outside Claude.
        .executableTarget(
            name: "ThoughtKnotMac",
            dependencies: [
                "ThoughtKnotCore", "ThoughtKnotShell", "ThoughtKnotClaude",
                .product(name: "Sparkle", package: "Sparkle", condition: .when(platforms: [.macOS])),
            ],
            swiftSettings: [.swiftLanguageMode(.v5)]),
        .testTarget(name: "ThoughtKnotCoreTests", dependencies: ["ThoughtKnotCore", "ThoughtKnotClaude"]),
    ]
)
