/** 由 `pnpm mobile:audio` 生成，勿手改。13 节课。 */
import track0 from "../../../assets/audio/lessons/demo-circuit.mp3?url";
import track1 from "../../../assets/audio/lessons/demo-mechanics.mp3?url";
import track2 from "../../../assets/audio/lessons/demo-bicycle.mp3?url";
import track3 from "../../../assets/audio/lessons/doc-9ba40e1b07.mp3?url";
import track4 from "../../../assets/audio/lessons/doc-e564e23c48.mp3?url";
import track5 from "../../../assets/audio/lessons/doc-eb861195b8.mp3?url";
import track6 from "../../../assets/audio/lessons/doc-033cf706ca.mp3?url";
import track7 from "../../../assets/audio/lessons/doc-24085b2ae7.mp3?url";
import track8 from "../../../assets/audio/lessons/mobile-lesson.mp3?url";
import track9 from "../../../assets/audio/lessons/doc-b42bc1a2b5.mp3?url";
import track10 from "../../../assets/audio/lessons/doc-2c219023fc.mp3?url";
import track11 from "../../../assets/audio/lessons/doc-f32e1b902c.mp3?url";
import track12 from "../../../assets/audio/lessons/doc-08c4aafec2.mp3?url";

export interface LessonAudioClip {
  url: string;
  durationMs: number;
}

export const LESSON_AUDIO: Record<string, LessonAudioClip> = {
  "demo-circuit": { url: track0, durationMs: 5280 },
  "demo-mechanics": { url: track1, durationMs: 6160 },
  "demo-bicycle": { url: track2, durationMs: 3960 },
  "doc-9ba40e1b07": { url: track3, durationMs: 23832 },
  "doc-e564e23c48": { url: track4, durationMs: 31240 },
  "doc-eb861195b8": { url: track5, durationMs: 21572 },
  "doc-033cf706ca": { url: track6, durationMs: 16800 },
  "doc-24085b2ae7": { url: track7, durationMs: 20460 },
  "mobile-lesson": { url: track8, durationMs: 7260 },
  "doc-b42bc1a2b5": { url: track9, durationMs: 106700 },
  "doc-2c219023fc": { url: track10, durationMs: 280500 },
  "doc-f32e1b902c": { url: track11, durationMs: 124080 },
  "doc-08c4aafec2": { url: track12, durationMs: 9076 },
};
