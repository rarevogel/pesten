#!/bin/sh
# Bouwt de APK zonder Gradle of Android Studio, met de losse SDK-gereedschappen:
# aapt2 -> javac -> d8 (of dalvik-exchange) -> zipalign -> apksigner.
#   ANDROID_JAR=/pad/naar/android-34.jar KEYSTORE_FILE=pesten.jks KEYSTORE_PASSWORD=... sh build-zonder-gradle.sh
# Draai eerst python3 ../build.py (dan staat de nieuwste pagina in assets/).
set -e
cd "$(dirname "$0")"
: "${ANDROID_JAR:?zet ANDROID_JAR op android.jar (platform 34 of 35)}"
: "${KEYSTORE_FILE:?}"; : "${KEYSTORE_PASSWORD:?}"; : "${KEY_ALIAS:=pesten}"
VERSION_CODE=${VERSION_CODE:-1}; VERSION_NAME=${VERSION_NAME:-1.0}
M=app/src/main; B=build-apk
rm -rf $B; mkdir -p $B/res $B/classes $B/dex $B/gen
sed 's#<manifest xmlns:android="http://schemas.android.com/apk/res/android">#<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="nl.rarevogel.pesten">#' $M/AndroidManifest.xml > $B/AndroidManifest.xml
aapt2 compile --dir $M/res -o $B/res/res.zip
aapt2 link -o $B/base.apk -I "$ANDROID_JAR" --manifest $B/AndroidManifest.xml -A $M/assets $B/res/res.zip \
  --min-sdk-version 26 --target-sdk-version 35 --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" --java $B/gen
javac -source 8 -target 8 -nowarn -bootclasspath "$ANDROID_JAR" -classpath "$ANDROID_JAR" -d $B/classes $(find $M/java $B/gen -name '*.java')
if command -v d8 >/dev/null; then d8 --min-api 26 --lib "$ANDROID_JAR" --output $B/dex $(find $B/classes -name '*.class')
else (cd $B/classes && dalvik-exchange --dex --min-sdk-version=26 --output=../dex/classes.dex .); fi
cp $B/base.apk $B/unaligned.apk
(cd $B/dex && zip -q ../unaligned.apk classes.dex)
zipalign -f 4 $B/unaligned.apk $B/aligned.apk
apksigner sign --ks "$KEYSTORE_FILE" --ks-pass "pass:$KEYSTORE_PASSWORD" --ks-key-alias "$KEY_ALIAS" --out Pesten.apk $B/aligned.apk
echo "klaar: $(pwd)/Pesten.apk"
