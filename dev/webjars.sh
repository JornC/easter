#!/usr/bin/env sh
# Fetches the OpenLayers build the calculator serves (the org.webjars:openlayers webjar) into dev/webjars/.
set -e
OL_VERSION=6.14.1
cd "$(dirname "$(readlink -f "$0")")"
[ -f "webjars/openlayers/${OL_VERSION}/ol.js" ] && exit 0
JAR=$(mktemp)
curl -fsSL -o "$JAR" "https://repo1.maven.org/maven2/org/webjars/openlayers/${OL_VERSION}/openlayers-${OL_VERSION}.jar"
mkdir -p webjars
unzip -qo "$JAR" "META-INF/resources/webjars/openlayers/*" -d webjars/.unpack
cp -r webjars/.unpack/META-INF/resources/webjars/openlayers webjars/
rm -rf webjars/.unpack "$JAR"
