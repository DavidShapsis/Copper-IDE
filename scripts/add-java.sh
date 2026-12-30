#!/usr/bin/env bash
# Unpacks the Java language support (github.com/redhat-developer/vscode-java, EPL-2.0) into a plugins folder. Usage: add-java.sh <java-<platform>.vsix> <plugins folder> <win|linux|mac>
set -euo pipefail
T=$(mktemp -d); unzip -q "$1" -d "$T"; rm -rf "$2/java"; mv "$T/extension" "$2/java"; rm -rf "$T"; cd "$2/java"
find server -maxdepth 1 -type d -name 'config*' ! -name "config_$3" ! -name "config_ss_$3" ! -name "config_${3}_*" ! -name "config_ss_${3}_*" -exec rm -rf {} +; rm -rf images; [ "$3" = win ] || chmod +x jre/*/bin/* jre/*/lib/jspawnhelper
