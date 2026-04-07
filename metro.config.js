// metro.config.js
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// --- Exclude CMake / native build temp folders ---
// These are created during `expo run:android` native compilation and deleted
// afterward. Metro crashes with ENOENT if it tries to watch them post-deletion.
config.resolver.blockList = [
  // Exclude .cxx CMake build directories (react-native-worklets-core, etc.)
  /.*\/android\/\.cxx\/.*/,
  /.*\\android\\\.cxx\\.*/,
  /.*\/\.cxx\/.*/,
  /.*\\\.cxx\\.*/,
  // Exclude MediaPipe files from the bundle
  /node_modules\/@tensorflow-models\/pose-detection\/dist\/blazepose_mediapipe\/.*/,
  /node_modules\/@mediapipe\/.*/,
];

module.exports = config;