import type { DomainProfile } from "../module";
import { circuitProfile } from "./circuit";
import { generalProfile } from "./general";
import { mechanicsProfile } from "./mechanics";
import { physicsProfile } from "./physics";
import { structuredProfile } from "./structured";

export * from "./shared";
export * from "./general";
export * from "./circuit";
export * from "./mechanics";
export * from "./physics";
export * from "./structured";

/** 注册顺序即路由优先级；general 必须最后。 */
export const DOMAIN_PROFILES: readonly DomainProfile[] = [
  physicsProfile,
  circuitProfile,
  mechanicsProfile,
  structuredProfile,
  generalProfile,
];
