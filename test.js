const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const test = require('brittle')
const { compileModsAsync } = require('@expo/config-plugins')
const { target } = require('cable/config')
const withCable = require('./app.plugin')

let projects = 0

test('prebuild builds the cores and wires them into Android', async (t) => {
  const root = await project(t)

  await prebuild(root, 'android')

  t.ok(fs.existsSync(path.join(root, 'cable/expo/cores/core/index.bundle.mjs')))
  t.ok(
    read(root, 'android/settings.gradle').includes(
      "apply from: '../cable/expo/android/include.gradle'"
    )
  )
  t.ok(
    read(root, 'android/app/build.gradle').includes(
      "apply from: '../../cable/expo/android/dependencies.gradle'"
    )
  )
  t.ok(read(root, 'android/build.gradle').includes('jitpack.io'))
  t.ok(read(root, 'android/gradle.properties').includes('android.minSdkVersion=29'))

  await prebuild(root, 'android')

  t.is(read(root, 'android/settings.gradle').split('include.gradle').length, 2, 'applied once')
})

test('prebuild leaves a development build in place', { timeout: 60000 }, async (t) => {
  const root = await project(t)

  await dev(t, root)
  await prebuild(root, 'android')

  t.ok((await target(root, 'expo')).development)
})

test('the app requests extended virtual addressing for V8 on iOS', async (t) => {
  for (const [engine, requested] of [
    ['v8', true],
    ['javascriptcore', false]
  ]) {
    const root = await project(t, { ios: { engine } })

    const config = await introspect(root)

    t.is(
      config.ios.entitlements['com.apple.developer.kernel.extended-virtual-addressing'] === true,
      requested,
      engine
    )
  }
})

// An Expo app with a skeleton of the Android project for the mods to change.
async function project(t, options = {}) {
  const root = path.join(__dirname, 'node_modules', '.tmp', `${process.pid}-${++projects}`)

  // Runs last, as Windows can't remove the working directory of a live process.
  t.teardown(() => fs.promises.rm(root, { recursive: true, force: true }), { order: Infinity })

  const files = {
    'package.json': JSON.stringify({ name: 'app', dependencies: { expo: '*' } }),
    'core.js': 'module.exports = function start() {}\n',
    'cable.config.js': `module.exports = { cores: { core: './core.js' }, targets: { expo: { out: 'cable/expo', options: ${JSON.stringify({ identifier: 'com.example.app', ...options })} } } }\n`,
    'android/settings.gradle': "rootProject.name = 'app'\n",
    'android/build.gradle': 'allprojects {\n  repositories {\n  }\n}\n',
    'android/app/build.gradle': 'dependencies {\n}\n',
    'android/gradle.properties': ''
  }

  for (const [name, source] of Object.entries(files)) {
    await fs.promises.mkdir(path.dirname(path.join(root, name)), { recursive: true })
    await fs.promises.writeFile(path.join(root, name), source)
  }

  return root
}

function config(root) {
  return withCable({
    name: 'app',
    slug: 'app',
    ios: { bundleIdentifier: 'com.example.app' },
    android: { package: 'com.example.app' },
    _internal: { projectRoot: root }
  })
}

function prebuild(root, platform) {
  return compileModsAsync(config(root), { projectRoot: root, platforms: [platform] })
}

function introspect(root) {
  return compileModsAsync(config(root), {
    projectRoot: root,
    platforms: ['ios'],
    introspect: true
  })
}

// Resolves once cable dev is watching, which writes a development build.
function dev(t, root) {
  const child = spawn(
    process.execPath,
    [path.join(path.dirname(require.resolve('cable/package')), 'bin.js'), 'dev', '--port', '9500'],
    {
      cwd: root
    }
  )

  t.teardown(() => {
    child.kill()

    return new Promise((resolve) => child.on('exit', resolve))
  })

  let output = ''

  return new Promise((resolve, reject) => {
    child.stdout.on('data', (data) => {
      output += data

      if (output.includes('Watching')) resolve()
    })

    child.on('exit', () => reject(new Error(output)))
  })
}

function read(root, file) {
  return fs.readFileSync(path.join(root, file), 'utf8')
}
