/**
 * Metro：pnpm workspace + 直接消费 `packages/*` 的 TS 源码（这些包没有构建产物，`exports` 指向 ./src/index.ts）。
 *
 * pnpm 的 node_modules 是隔离布局：`react-native` 自己的依赖（invariant 等）在 `.pnpm/.../node_modules` 里，
 * 只有 Metro 按真实路径逐级向上查找才能找到。因此保留默认的 hierarchical lookup；
 * Expo 文档里 npm/yarn 用的 `disableHierarchicalLookup = true` 会把 RN 的依赖切成孤儿。
 */
const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];

module.exports = config;
