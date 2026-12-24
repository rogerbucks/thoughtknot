// swift-tools-version: 6.0
// ThoughtKnotCore: the save rules of the research app, for the iPhone, iPad and Mac apps. No outside dependencies.
// Licence: MPL-2.0, as the rest of ThoughtKnot.
import PackageDescription

let package = Package(
    name: "ThoughtKnotCore",
    platforms: [.macOS(.v14), .iOS(.v17)],
    products: [.library(name: "ThoughtKnotCore", targets: ["ThoughtKnotCore"])],
    targets: [
        .target(name: "ThoughtKnotCore"),
        .testTarget(name: "ThoughtKnotCoreTests", dependencies: ["ThoughtKnotCore"]),
    ]
)
