# expo-cable

[Expo config plugin](https://docs.expo.dev/config-plugins/introduction/) for [Cable](https://github.com/holepunchto/cable). It builds the `expo` target of the app on every prebuild and wires the cores into the native projects that prebuild generates.

```
npm i -D cable expo-cable
npm i react-native-bare-kit
```

## Usage

Set up Cable in the app, which adds the `expo` target and lists the plugin in `app.json`:

```sh
npx cable init
```

Then run prebuild, which builds the cores:

```sh
npx expo prebuild
```

The app imports each core by its name, as for any React Native app with Cable:

```js
import core from 'core'

const { rpc } = await core.start()
```

## What the plugin does

On every prebuild, the plugin:

- Builds the `expo` target, as `cable build --target expo` does, unless `cable dev` left a development build in its output. What Cable builds is kept out of git, so a build from a fresh clone, such as on EAS Build, needs no other step.
- Adds the Swift package in `<out>/ios` to the app target in Xcode, which links the addons and assets of the cores along with Bare Kit.
- Applies `<out>/android/include.gradle` in the settings of the Gradle build and `<out>/android/dependencies.gradle` in the app module, which do the same on Android.
- Adds JitPack (<https://jitpack.io>) to the repositories of the project, and raises the minimum SDK version to 29 and the Kotlin version to 2.4.20 if needed.
- With V8 on iOS, adds the `com.apple.developer.kernel.extended-virtual-addressing` entitlement, as V8 reserves more virtual memory when it starts than an iOS app may use by default. EAS Build enables the matching capability for the App ID on its own. If you manage signing yourself, enable Extended Virtual Addressing for the App ID in the Apple Developer portal.

The plugin takes no options. The engines and the Kotlin package are options of the `expo` target in `cable.config.js`.

For workers without the rest of Cable, see <https://github.com/holepunchto/expo-bare-kit>.

## License

Apache-2.0
