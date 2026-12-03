const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const separator = '[\\\\/]';
const projectPath = __dirname
  .split(/[\\/]/)
  .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join(separator);
const projectDirectory = (directory) =>
  new RegExp(`^${projectPath}${separator}${directory}(?:${separator}|$)`);

// Keep Expo's defaults and Fast Refresh. Local audit caches, Python packages
// and native build outputs are not Metro sources. Watching these trees can
// time out on Windows, leaving Metro's dependency graph uninitialized.
const defaults = config.resolver.blockList;
config.resolver.blockList = [
  ...(Array.isArray(defaults) ? defaults : defaults ? [defaults] : []),
  projectDirectory(`tmp${separator}pdfs${separator}deps`),
  projectDirectory(`\\.expo${separator}(?:audit-[^\\\\/]*|[^\\\\/]*(?:cache|preview)[^\\\\/]*)`),
  // Also covers dependency-native builds, without hiding JS package build/ dirs.
  /[\\/]android[\\/](?:\.gradle|\.kotlin|\.cxx|build|app[\\/](?:build|\.cxx))(?:[\\/]|$)/,
];

module.exports = config;
