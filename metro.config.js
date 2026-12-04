const { getDefaultConfig } = require('expo/metro-config');
const fs = require('fs');
const path = require('path');

const config = getDefaultConfig(__dirname);

// Keep Metro watching only react-native/ so it never scans sibling env/ (.tools/.cache/.pgdata)
config.watchFolders = [__dirname];

if (process.env.METRO_CACHE_ROOT) {
  const metroCacheDir = path.resolve(process.env.METRO_CACHE_ROOT);
  fs.mkdirSync(metroCacheDir, { recursive: true });
  try {
    const { FileStore } = require('metro-cache');
    config.cacheStores = [
      new FileStore({
        root: metroCacheDir,
      }),
    ];
  } catch {
    // Fallback gracefully if metro-cache internal API changes across SDK versions
  }
}

module.exports = config;
