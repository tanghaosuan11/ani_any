import React from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import App from "../App";

/** 根组件：安全区上下文。入口 index.ts 不做 JSX，避免入口文件被改名后 Metro 缓存对不上。 */
export default function Root(): React.JSX.Element {
  return (
    <SafeAreaProvider>
      <App />
    </SafeAreaProvider>
  );
}
