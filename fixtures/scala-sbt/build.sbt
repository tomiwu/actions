ThisBuild / scalaVersion := "3.10.1"

lazy val core = project.settings(
  scalacOptions += "-deprecation",
  libraryDependencies += "org.scalameta" %% "munit" % "1.3.6" % Test
)
lazy val app = project.dependsOn(core)
lazy val root = project.in(file(".")).aggregate(core, app)
