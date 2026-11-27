/** 由 `pnpm mobile:audio` 生成，勿手改。13 节课，3.8 MB。 */
export interface LessonAudio {
  source: number;
  durationMs: number;
}

export const LESSON_AUDIO: Record<string, LessonAudio> = {
  "demo-circuit": { source: require("../../../../assets/audio/lessons/demo-circuit.mp3"), durationMs: 5280 },
  "demo-mechanics": { source: require("../../../../assets/audio/lessons/demo-mechanics.mp3"), durationMs: 6160 },
  "demo-bicycle": { source: require("../../../../assets/audio/lessons/demo-bicycle.mp3"), durationMs: 3960 },
  "doc-9ba40e1b07": { source: require("../../../../assets/audio/lessons/doc-9ba40e1b07.mp3"), durationMs: 23832 },
  "doc-e564e23c48": { source: require("../../../../assets/audio/lessons/doc-e564e23c48.mp3"), durationMs: 31240 },
  "doc-eb861195b8": { source: require("../../../../assets/audio/lessons/doc-eb861195b8.mp3"), durationMs: 21572 },
  "doc-033cf706ca": { source: require("../../../../assets/audio/lessons/doc-033cf706ca.mp3"), durationMs: 16800 },
  "doc-24085b2ae7": { source: require("../../../../assets/audio/lessons/doc-24085b2ae7.mp3"), durationMs: 20460 },
  "mobile-lesson": { source: require("../../../../assets/audio/lessons/mobile-lesson.mp3"), durationMs: 7260 },
  "doc-b42bc1a2b5": { source: require("../../../../assets/audio/lessons/doc-b42bc1a2b5.mp3"), durationMs: 106700 },
  "doc-2c219023fc": { source: require("../../../../assets/audio/lessons/doc-2c219023fc.mp3"), durationMs: 280500 },
  "doc-f32e1b902c": { source: require("../../../../assets/audio/lessons/doc-f32e1b902c.mp3"), durationMs: 124080 },
  "doc-08c4aafec2": { source: require("../../../../assets/audio/lessons/doc-08c4aafec2.mp3"), durationMs: 9076 },
};
