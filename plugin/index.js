const path = require('path')
const {
  IOSConfig,
  WarningAggregator,
  withAppBuildGradle,
  withDangerousMod,
  withEntitlementsPlist,
  withGradleProperties,
  withPlugins,
  withProjectBuildGradle,
  withSettingsGradle,
  withXcodeProject
} = require('@expo/config-plugins')
const cableConfig = require('cable/config')
const cableBuild = require('cable/commands/build')
const addSwiftPackage = require('./swift-package')

const name = 'expo-cable'

// V8 is built with pointer compression, which reserves more virtual memory when
// it's initialized than the address space of an app allows by default. See
// https://github.com/holepunchto/chromium-prebuilds.
const entitlement = 'com.apple.developer.kernel.extended-virtual-addressing'

// Bare Kit requires Android 10 or later, and its Kotlin bindings Kotlin 2.4 or
// later.
const minSdkVersion = '29'
const kotlinVersion = '2.4.20'

// Build the `expo` target of the app, as what Cable builds is kept out of git,
// and wire it into the native projects that prebuild generates.
module.exports = function withCable(config) {
  return withPlugins(config, [
    [withBuild, 'ios'],
    [withBuild, 'android'],
    withPackage,
    withEntitlement,
    withScripts,
    withRepository,
    withVersions
  ])
}

function withBuild(config, platform) {
  return withDangerousMod(config, [
    platform,
    async (config) => {
      await built(config.modRequest.projectRoot)

      return config
    }
  ])
}

// Cable writes a Swift package that brings along the resources of the cores,
// which the app links.
function withPackage(config) {
  return withXcodeProject(config, async (config) => {
    const { modResults: project, modRequest } = config
    const target = await cableConfig.target(modRequest.projectRoot, 'expo')

    const { uuid } = IOSConfig.XcodeUtils.getApplicationNativeTarget({
      project,
      projectName: modRequest.projectName
    })

    const dir = relative(modRequest.platformProjectRoot, path.join(target.out, 'ios'))

    addSwiftPackage(project, uuid, dir, 'Cable')

    return config
  })
}

function withEntitlement(config) {
  return withEntitlementsPlist(config, async (config) => {
    const target = await cableConfig.target(config.modRequest.projectRoot, 'expo')

    if (target.options.ios.engine === 'v8') config.modResults[entitlement] = true

    return config
  })
}

// Cable writes a script that includes the modules of the resources in the
// settings, and one that makes the app module depend on them.
function withScripts(config) {
  config = withSettingsGradle(config, async (config) => {
    config.modResults.contents = await apply(config, 'include.gradle')

    return config
  })

  return withAppBuildGradle(config, async (config) => {
    config.modResults.contents = await apply(config, 'dependencies.gradle')

    return config
  })
}

async function apply(config, script) {
  const { modResults, modRequest } = config
  const target = await cableConfig.target(modRequest.projectRoot, 'expo')

  const file = relative(path.dirname(modResults.path), path.join(target.out, 'android', script))

  if (modResults.contents.includes(file)) return modResults.contents

  const line =
    modResults.language === 'kt'
      ? `apply(from = ${JSON.stringify(file)})`
      : `apply from: '${file.replaceAll("'", "\\'")}'`

  return modResults.contents.replace(/\n*$/, '\n\n' + line + '\n')
}

// Bare Kit for Kotlin is published to JitPack.
function withRepository(config) {
  return withProjectBuildGradle(config, (config) => {
    const { modResults } = config

    if (modResults.language !== 'groovy') {
      WarningAggregator.addWarningAndroid(name, 'Cannot add JitPack to a Kotlin build script')

      return config
    }

    if (!/jitpack\.io/.test(modResults.contents)) {
      modResults.contents = modResults.contents.replace(
        /allprojects\s*{\s*repositories\s*{/,
        (match) => `${match}\n    maven { url 'https://www.jitpack.io' }`
      )
    }

    return config
  })
}

function withVersions(config) {
  return withGradleProperties(config, (config) => {
    raise(config.modResults, 'android.minSdkVersion', minSdkVersion)
    raise(config.modResults, 'android.kotlinVersion', kotlinVersion)

    return config
  })
}

function raise(properties, key, minimum) {
  const property = properties.find((item) => item.type === 'property' && item.key === key)

  if (property === undefined) {
    properties.push({ type: 'property', key, value: minimum })
  } else if (compare(property.value, minimum) < 0) {
    property.value = minimum
  }
}

function compare(a, b) {
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)

  for (let i = 0, n = Math.max(x.length, y.length); i < n; i++) {
    const d = (x[i] || 0) - (y[i] || 0)

    if (d !== 0) return d
  }

  return 0
}

// Both platforms are built in one go, once per prebuild. A development build
// is left in place, as cable dev serves it.
const builds = new Map()

function built(base) {
  if (!builds.has(base)) builds.set(base, build(base))

  return builds.get(base)
}

async function build(base) {
  const target = await cableConfig.target(base, 'expo')

  if (target.development) return

  // What is left to do by hand, such as installing the cores that the build
  // added to package.json, is said. The rest of what Cable did isn't.
  for await (const event of cableBuild({ base, targets: ['expo'] })) {
    if (event.type === 'step') console.warn(`expo-cable: ${event.message}`)
  }
}

// The native projects refer to files by their path in POSIX form.
function relative(from, to) {
  return path.relative(from, to).split(path.sep).join('/')
}
