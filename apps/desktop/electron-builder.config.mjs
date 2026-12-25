// Installers for Windows, macOS and Linux. A script rather than YAML because updates and signing depend on
// what the person building it has set:
//   LUMIO_BUILD_SERVER_URL   the server the app opens (otherwise it asks on first start)
//   LUMIO_BUILD_UPDATE_URL   a folder on a web server holding the release files (otherwise updates are off)
//   CSC_LINK, CSC_KEY_PASSWORD                             signing certificate
//   APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID   macOS notarization
const updateUrl = process.env.LUMIO_BUILD_UPDATE_URL;

/** @type {import("electron-builder").Configuration} */
export default {
  appId: "app.lumio.desktop",
  productName: "Lumio",
  // Names the install and update folders, which would otherwise be "@lumiodesktop".
  extraMetadata: { name: "lumio" },
  directories: { output: "release", buildResources: "build" },
  // build.ts bundles everything into dist/, so no node_modules go in.
  files: ["dist/**/*", "!dist/**/*.map", "package.json", "!node_modules/**/*"],
  npmRebuild: false,
  asar: true,
  protocols: [{ name: "Lumio", schemes: ["lumio"] }],
  // Also writes the app-update.yml and latest*.yml files the updater reads.
  publish: updateUrl ? [{ provider: "generic", url: updateUrl }] : null,
  // The shipped program is only ever Lumio: it cannot be started as a plain Node runtime or run other code.
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    enableCookieEncryption: true,
    resetAdHocDarwinSignature: true,
  },
  win: { icon: "dist/icon.png", target: [{ target: "nsis", arch: ["x64"] }] },
  nsis: {
    oneClick: true,
    perMachine: false,
    include: "build/installer.nsh",
    artifactName: "Lumio-Setup-${version}.${ext}",
    // Uninstalling leaves settings and the sign-in, so reinstalling picks up where it was.
    deleteAppDataOnUninstall: false,
  },
  mac: {
    icon: "dist/icon.png",
    category: "public.app-category.video",
    // The updater needs the zip; people download the dmg.
    target: [
      { target: "dmg", arch: ["x64", "arm64"] },
      { target: "zip", arch: ["x64", "arm64"] },
    ],
    artifactName: "Lumio-${version}-${arch}.${ext}",
    hardenedRuntime: true,
    entitlements: "build/entitlements.mac.plist",
    entitlementsInherit: "build/entitlements.mac.plist",
    notarize: Boolean(process.env.APPLE_TEAM_ID),
    extendInfo: {
      NSCameraUsageDescription: "Lumio uses your camera so people in a meeting can see you.",
      NSMicrophoneUsageDescription: "Lumio uses your microphone so people in a meeting can hear you.",
      NSAudioCaptureUsageDescription: "Lumio shares your computer's sound when you choose to share it.",
    },
  },
  linux: { icon: "dist/icon.png", category: "Network", target: ["AppImage", "deb"], maintainer: "Lumio" },
};
