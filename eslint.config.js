import tseslint from "typescript-eslint";

/**
 * 依赖红线（§2.6），CI 直接失败：
 * 1. 创作阶段（authoring）禁止 import compile / engine / workflow。
 * 2. compile（engine）禁止 import 任何创作阶段（authoring / workflow）。
 * 3. runtime / renderer 禁止 import layout（暂无 runtime/renderer 包，后续补）。
 */
export default [
  { ignores: ["**/node_modules/**", "**/dist/**", "**/coverage/**"] },
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaVersion: "latest", sourceType: "module" },
    },
  },
  {
    files: ["packages/authoring/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@aniany/engine", "@aniany/engine/*"], message: "红线：创作阶段禁止 import compile/engine" },
            { group: ["@aniany/workflow", "@aniany/workflow/*"], message: "红线：创作阶段禁止 import 装配层(compile)" },
          ],
        },
      ],
    },
  },
  {
    files: ["packages/engine/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@aniany/authoring", "@aniany/authoring/*"], message: "红线：compile 禁止 import 创作阶段" },
            { group: ["@aniany/workflow", "@aniany/workflow/*"], message: "红线：compile 禁止 import 装配层" },
          ],
        },
      ],
    },
  },
];
