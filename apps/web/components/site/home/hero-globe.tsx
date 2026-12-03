"use client";

import type { COBEOptions } from "cobe";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useState } from "react";
import { Globe } from "@/components/ui/globe";
import { NumberTicker } from "@/components/ui/number-ticker";

/** Biggest WhatsApp markets, sized roughly by users. */
const MARKERS: [number, number, number][] = [
  [20.6, 78.9, 0.11], // India
  [-14.2, -51.9, 0.08], // Brazil
  [-0.8, 113.9, 0.07], // Indonesia
  [23.6, -102.5, 0.06], // Mexico
  [37.1, -95.7, 0.05], // United States
  [9.1, 8.7, 0.05], // Nigeria
  [30.4, 69.3, 0.05], // Pakistan
  [61.5, 105.3, 0.04], // Russia
  [12.9, 121.8, 0.04], // Philippines
  [38.96, 35.2, 0.04], // Türkiye
  [40.5, -3.7, 0.04], // Spain
  [41.9, 12.6, 0.04], // Italy
  [51.2, 10.5, 0.04], // Germany
  [26.8, 30.8, 0.04], // Egypt
  [-38.4, -63.6, 0.04], // Argentina
  [4.6, -74.3, 0.04], // Colombia
  [-30.6, 22.9, 0.03], // South Africa
  [23.9, 45.1, 0.03], // Saudi Arabia
  [55.4, -3.4, 0.03], // United Kingdom
  [-9.2, -75.0, 0.03], // Peru
];

/** Illustrative messages per second across waba.cloud. Not live data: the label says so. */
const BASE_RATE = 22_000;

export function HeroGlobe() {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const [rate, setRate] = useState(BASE_RATE);

  useEffect(() => {
    const t = setInterval(() => setRate(Math.round(BASE_RATE * (0.97 + Math.random() * 0.06))), 1800);
    return () => clearInterval(t);
  }, []);

  const config = useMemo<COBEOptions>(
    () => ({
      width: 800,
      height: 800,
      onRender: () => {},
      devicePixelRatio: 2,
      phi: 0,
      theta: 0.25,
      dark: dark ? 1 : 0,
      diffuse: dark ? 1.2 : 0.4,
      mapSamples: 16000,
      mapBrightness: dark ? 5 : 1.2,
      baseColor: dark ? [0.25, 0.25, 0.25] : [1, 1, 1],
      markerColor: [37 / 255, 211 / 255, 102 / 255],
      glowColor: dark ? [0.12, 0.12, 0.12] : [1, 1, 1],
      markers: MARKERS.map(([lat, lng, size]) => ({ location: [lat, lng], size })),
    }),
    [dark],
  );

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[520px]">
      <Globe config={config} className="max-w-none" />
      <div className="absolute inset-x-0 bottom-2 flex justify-center">
        <div className="flex items-center gap-2 rounded-full border bg-background/80 px-3.5 py-1.5 text-sm shadow-sm backdrop-blur">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand opacity-60" />
            <span className="relative inline-flex size-2 rounded-full bg-brand" />
          </span>
          <NumberTicker value={rate} startValue={BASE_RATE * 0.9} className="font-mono font-medium tabular-nums tracking-tight" />
          <span className="text-muted-foreground">messages / sec</span>
          <span className="text-xs text-muted-foreground/70">· illustrative</span>
        </div>
      </div>
    </div>
  );
}
