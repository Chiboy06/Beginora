// Plays a list of sentences with the phone's voice: play, pause, back and
// forward one sentence, and speed. Android's voice cannot pause mid-sentence,
// so pause stops and play starts again from the current sentence.

import { useCallback, useEffect, useRef, useState } from "react";
import * as Speech from "expo-speech";

export function useReader(sentences: string[]) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const run = useRef(0);
  // Each sentence starts the next when it ends, so the player calls itself
  // through a ref that always holds the current sentence list.
  const speakRef = useRef<(i: number, r: number) => void>(() => {});

  useEffect(() => {
    speakRef.current = (i, r) => {
      const id = ++run.current;
      Speech.stop();
      if (i >= sentences.length) {
        setPlaying(false);
        setIndex(0);
        return;
      }
      setIndex(i);
      setPlaying(true);
      Speech.speak(sentences[i], {
        rate: r,
        // A newer play, pause or skip has taken over when the run ids differ.
        onDone: () => {
          if (run.current === id) speakRef.current(i + 1, r);
        },
        onError: () => {
          if (run.current === id) setPlaying(false);
        },
      });
    };
  }, [sentences]);

  const stop = useCallback(() => {
    run.current++;
    Speech.stop();
    setPlaying(false);
  }, []);

  useEffect(() => stop, [stop]);

  const speakFrom = (i: number, r: number) => speakRef.current(i, r);

  return {
    index,
    playing,
    rate,
    play: () => speakFrom(index, rate),
    pause: stop,
    back: () => speakFrom(Math.max(0, index - 1), rate),
    forward: () => speakFrom(Math.min(sentences.length - 1, index + 1), rate),
    setRate: (r: number) => {
      setRate(r);
      if (playing) speakFrom(index, r);
    },
    restart: () => speakFrom(0, rate),
  };
}
