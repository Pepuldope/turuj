"use client";

import { useEffect, useRef } from "react";
import { TABLET_QUERY, WIDE_QUERY } from "@/lib/layoutQuery";

/**
 * The trip's big photo. The page ships Wikimedia's 500 px thumbnail (small and quick, fine on a phone); on a computer
 * the header is three times as wide and it looked pixelated (Peter, 23 Dec 2026), so a bigger thumbnail is loaded
 * after and swapped in only once it has arrived. When Wikimedia refuses it (it limits new thumbnail sizes), the small
 * one simply stays.
 */
export function HeroPhoto(props: React.ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const { src } = props;
  useEffect(() => {
    // Also on a tablet held upright (phone layout, but the header runs the full 700-1030 px width: Peter, 27 Dec 2026).
    if (!src.includes("/500px-") || !(window.matchMedia(WIDE_QUERY).matches || window.matchMedia(TABLET_QUERY).matches)) return;
    // Wikimedia's standard steps: 960 for an ordinary screen, 1920 for a sharp (retina) one, 960 if 1920 fails.
    const sizes = window.devicePixelRatio >= 1.5 ? [1920, 960] : [960];
    let gone = false;
    const tryNext = (i: number) => {
      if (i >= sizes.length) return;
      const big = new Image();
      big.crossOrigin = "anonymous";
      big.referrerPolicy = "no-referrer";
      big.decoding = "async";
      big.onload = () => {
        if (!gone && ref.current && big.naturalWidth > 500) ref.current.src = big.src;
      };
      big.onerror = () => !gone && tryNext(i + 1);
      big.src = src.replace("/500px-", `/${sizes[i]}px-`);
    };
    tryNext(0);
    return () => {
      gone = true;
    };
  }, [src]);
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- plain img, no cookies or referrer to Wikimedia; alt comes in props
  return <img ref={ref} {...props} />;
}
