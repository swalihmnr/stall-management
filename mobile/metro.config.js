// metro.config.js
// Extends Metro's watch folders to include the shared/ module
// that lives outside the mobile/ project root.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

// Monorepo root is one level up from mobile/
const monorepoRoot = path.resolve(__dirname, '..');

const config = getDefaultConfig(__dirname);

// 1. Tell Metro to also watch the shared/ folder
config.watchFolders = [
  ...config.watchFolders,
  path.resolve(monorepoRoot, 'shared'),
];

// 2. Allow Metro to resolve modules from both mobile/node_modules
//    and (fallback) the monorepo root node_modules
config.resolver.nodeModulesPaths = [
  path.resolve(__dirname, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

module.exports = config;

