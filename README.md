# People Links

Personal app for people and links, stored on the tablet.

## Get the APK with GitHub (nothing to install on your computer)
1. Create a **private** repository and push this folder to it (include the hidden `.github` folder).
2. Open the repository's Actions tab, wait for "Build APK", and download `people-links-apk`.
3. Unzip it, copy `app-debug.apk` to the tablet, open it and allow installing from that source.

## Or build on your computer
Needs Node 24+ and Android Studio with JDK 21.

    npm ci
    npx cap sync android
    npx cap open android     # then Build > Build APK(s)

## Notes
- `android/app/sideload.keystore` signs every build the same way, so updates keep your data.
- Uninstalling the app deletes its data. Use "Export backup" first.
- Web code is in `www/`; the Share menu code is in `android/app/src/main/java/`.
