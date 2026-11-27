import { registerAdapter } from "./registry";
import {
  contentModelAdapter,
  derivationBundleAdapter,
  directionPlanAdapter,
  knowledgePackAdapter,
  sceneRepresentationAdapter,
  sourceBundleAdapter,
} from "./authoring";
import { compiledArtifactAdapter } from "./build";
import { coverageReportAdapter, verificationReportAdapter } from "./horizontal";
import { figurePlanBundleAdapter, flowPlanBundleAdapter, scenarioBundleAdapter } from "./visual";

registerAdapter(sourceBundleAdapter);
registerAdapter(knowledgePackAdapter);
registerAdapter(derivationBundleAdapter);
registerAdapter(contentModelAdapter);
registerAdapter(directionPlanAdapter);
registerAdapter(sceneRepresentationAdapter);
registerAdapter(compiledArtifactAdapter);
registerAdapter(coverageReportAdapter);
registerAdapter(verificationReportAdapter);
registerAdapter(figurePlanBundleAdapter);
registerAdapter(scenarioBundleAdapter);
registerAdapter(flowPlanBundleAdapter);

export { adapterFor, artifactKinds, registerAdapter } from "./registry";
export * from "./helpers";
