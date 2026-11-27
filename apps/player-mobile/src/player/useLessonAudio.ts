import { useEffect } from "react";
import { setAudioModeAsync, useAudioPlayer } from "expo-audio";
import type { PlaybackEngine } from "@aniany/runtime";
import { LESSON_AUDIO } from "../fixtures/audio";

export interface LessonAudioOptions {
  engine: PlaybackEngine;
  time: number;
  playing: boolean;
  muted?: boolean;
}

/** 整节课一条音轨：换课件才换源，之后只跟播放头对齐。 */
export function useLessonAudio({ engine, time, playing, muted = false }: LessonAudioOptions): void {
  const player = useAudioPlayer(null);
  const clip = LESSON_AUDIO[engine.document.documentId];

  // iOS 静音开关默认会把播放静掉；旁白属于内容，按媒体音量出声。
  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true, interruptionMode: "mixWithOthers" }).catch(() => undefined);
  }, []);

  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);

  useEffect(() => {
    if (!clip) {
      player.pause();
      return;
    }
    player.replace(clip.source);
    player.shouldCorrectPitch = true;
  }, [clip, player]);

  useEffect(() => {
    if (!clip) return;
    if (!playing) {
      player.pause();
      return;
    }
    // 换源后还没加载完时 play() 可能被忽略，下一帧会重试（音源不变，不会重播）。
    if (!player.playing) player.play();
    const target = time / 1000;
    if (Math.abs(player.currentTime - target) > 0.2) player.seekTo(target).catch(() => undefined);
  }, [clip, playing, time, player]);
}
