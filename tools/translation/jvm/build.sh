#!/usr/bin/env bash
# يصرّف كود Kotlin الحقيقي للترجمة مع بديل أندرويد الضئيل ومقياس JVM. الناتج: $1/bench.jar و$1/cp
# الاستعمال: build.sh <مجلد العمل> [إصدار onnxruntime للحاسوب=1.20.0]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; repo="$(cd "$here/../../.." && pwd)"; work="$1"; ort="${2:-1.20.0}"
mkdir -p "$work/jars"
[ -s "$work/jars/onnxruntime-$ort.jar" ] || curl -fsS -o "$work/jars/onnxruntime-$ort.jar" "https://repo1.maven.org/maven2/com/microsoft/onnxruntime/onnxruntime/$ort/onnxruntime-$ort.jar"
g="${GRADLE_USER_HOME:-$HOME/.gradle}/caches/modules-2/files-2.1"
jar() { find "$g/$1" -name '*.jar' | grep -v sources | head -1; }
k=org.jetbrains.kotlin; kv=2.2.21
compiler="$(jar $k/kotlin-compiler-embeddable/$kv):$(jar $k/kotlin-stdlib/$kv):$(jar $k/kotlin-script-runtime/$kv):$(jar $k/kotlin-daemon-embeddable/$kv):$(jar $k/kotlin-reflect/1.6.10):$(jar org.jetbrains.intellij.deps/trove4j):$(jar org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm/1.8.0):$(jar org.jetbrains/annotations/13.0)"
libs="$(jar $k/kotlin-stdlib/2.4.0):$(jar org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm/1.11.0):$(jar com.squareup.okhttp3/okhttp-jvm):$(jar com.squareup.okio/okio-jvm):$(jar org.json/json)"
src="$repo/android/app/src/main/kotlin/com/vantara/plugins/translation"
mapfile -t files < <(ls "$src"/*.kt | grep -vE '/(TranslationPlugin|TranslationJobService|DeviceKey|DeviceLuna)\.kt$')
java -Xmx2g -cp "$compiler" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -nowarn -jvm-target 17 -Xskip-metadata-version-check \
  -module-name bench -cp "$libs:$work/jars/onnxruntime-$ort.jar" -d "$work/bench.jar" "${files[@]}" "$here"/*.kt
echo "$work/bench.jar:$libs:$work/jars/onnxruntime-$ort.jar" > "$work/cp"
