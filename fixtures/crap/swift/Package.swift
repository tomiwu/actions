// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "Limits",
  products: [
    .library(name: "Limits", targets: ["Limits"])
  ],
  targets: [
    .target(name: "Limits"),
    .testTarget(name: "LimitsTests", dependencies: ["Limits"]),
  ]
)
