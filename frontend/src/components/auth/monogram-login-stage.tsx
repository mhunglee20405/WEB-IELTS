"use client";

import { useCallback, useRef, type MouseEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

/**
 * Exact RISE Monogram & Wordmark vector paths extracted 1:1 from Option2.dc.html.
 */
const R_PATH =
  "M 238.3 202.0 C 220.0 201.9 216.7 201.9 216.3 201.6 C 215.8 201.2 215.2 200.5 207.9 191.5 C 205.9 189.1 204.2 187.0 204.1 186.9 C 203.9 186.8 201.3 183.5 198.1 179.6 C 196.5 177.6 194.3 175.1 193.5 174.2 C 193.3 174.0 192.1 172.6 190.9 171.1 C 189.7 169.6 188.7 168.3 188.6 168.2 C 188.4 168.1 186.2 165.4 178.3 155.6 C 175.8 152.5 173.7 149.9 173.6 149.8 C 173.1 149.5 167.2 142.0 167.1 141.5 C 167.0 141.2 167.2 140.7 168.2 139.5 C 168.9 138.7 179.6 127.8 192.0 115.5 C 204.3 103.1 214.8 92.5 215.2 92.0 C 216.4 90.6 216.9 89.5 217.7 87.3 C 219.3 82.6 219.3 70.2 217.7 65.9 C 216.5 62.7 214.1 60.5 210.8 59.5 L 209.4 59.1 L 120.5 58.9 L 31.6 58.8 L 31.4 58.2 C 31.2 57.4 30.8 49.5 30.5 41.2 C 30.4 37.7 30.1 31.9 29.9 28.3 C 29.7 24.8 29.4 19.2 29.2 15.8 C 29.1 12.4 28.9 9.0 28.8 8.2 C 28.8 6.8 28.8 6.6 29.2 6.4 C 30.0 6.0 226.7 6.1 228.9 6.5 C 229.8 6.7 231.6 7.0 233.0 7.2 C 237.3 7.8 242.5 9.5 247.1 11.7 C 259.2 17.5 268.5 28.0 272.8 41.0 C 274.0 44.8 275.0 48.7 275.5 52.3 C 275.7 53.7 275.9 54.9 276.0 55.0 C 276.3 55.5 276.7 64.9 276.7 70.0 C 276.7 81.3 275.3 90.4 272.4 97.7 C 272.2 98.4 271.7 99.5 271.5 100.2 C 270.9 101.6 268.5 106.2 267.8 107.3 C 267.5 107.6 266.8 108.7 266.2 109.7 C 262.2 115.8 256.5 122.2 250.0 128.0 C 248.9 129.0 247.5 130.2 246.9 130.8 C 245.4 132.2 240.1 136.3 237.3 138.4 C 234.6 140.4 234.5 140.8 236.0 142.8 C 237.1 144.1 239.5 147.2 240.3 148.5 C 241.1 149.5 242.9 151.9 243.3 152.4 C 243.5 152.6 244.4 153.8 245.3 155.0 C 246.2 156.2 247.4 157.6 247.9 158.2 C 248.4 158.8 250.3 161.2 252.2 163.6 C 257.3 170.1 259.0 172.4 265.3 180.3 C 271.8 188.6 279.3 198.0 279.7 198.7 C 279.9 198.9 280.4 199.5 280.8 200.0 C 281.6 201.1 281.6 201.2 281.2 201.6 C 280.8 201.9 264.9 202.1 238.3 202.0 Z M 0.1 197.4 C 0.0 197.1 0.4 196.5 1.3 195.6 C 2.0 194.8 3.3 193.3 4.3 192.3 C 7.4 189.0 11.7 184.4 11.9 184.1 C 12.2 183.8 17.4 178.4 22.3 173.4 C 24.2 171.5 27.6 167.8 30.0 165.3 C 36.2 158.8 39.1 155.8 42.5 152.3 C 44.1 150.6 46.5 148.1 47.7 146.8 C 49.0 145.4 50.7 143.7 51.5 142.8 C 56.3 137.9 57.9 136.2 61.8 132.0 C 64.3 129.5 67.7 125.9 69.4 124.2 C 71.1 122.4 73.0 120.5 73.6 119.8 C 74.1 119.2 77.0 116.2 79.9 113.2 C 82.8 110.2 86.0 106.8 87.0 105.7 C 88.1 104.7 89.0 103.7 89.0 103.6 C 89.1 103.6 91.0 101.5 93.3 99.1 C 95.6 96.7 97.9 94.2 98.5 93.7 C 99.0 93.1 99.7 92.5 100.0 92.4 C 100.8 92.0 175.4 91.9 175.9 92.3 C 176.5 92.8 176.4 93.0 175.0 94.7 C 173.2 96.7 171.4 98.6 164.9 105.4 C 163.1 107.2 160.8 109.6 159.7 110.8 C 158.6 111.9 156.3 114.4 154.5 116.2 C 151.7 119.1 143.2 128.1 142.5 128.8 C 142.4 129.0 139.6 131.8 136.3 135.2 C 133.1 138.6 129.4 142.4 128.2 143.7 C 127.0 144.9 125.5 146.5 124.9 147.1 C 124.3 147.8 123.0 149.1 122.1 150.1 C 121.1 151.1 119.1 153.2 117.5 154.9 C 114.4 158.1 105.8 167.2 104.7 168.4 C 104.2 168.8 102.0 171.1 99.7 173.4 C 97.4 175.8 92.4 181.0 88.6 185.0 C 84.9 188.9 80.5 193.4 79.0 195.0 L 76.3 197.7 L 38.3 197.7 C 4.4 197.7 0.2 197.7 0.1 197.4 Z";

const ISE_PATH =
  "M 442.1 203.6 C 427.3 203.3 419.0 201.9 407.6 197.9 C 405.7 197.1 399.7 194.1 397.7 192.8 C 391.0 188.4 387.1 184.5 382.3 177.3 C 380.9 175.3 378.3 170.3 377.5 168.0 C 374.8 160.3 373.3 152.8 372.8 144.3 L 372.7 141.0 L 374.1 140.1 L 396.0 140.2 C 408.9 140.2 418.6 140.3 419.8 140.4 C 422.7 140.8 424.1 142.2 424.8 145.5 C 425.2 147.3 426.7 150.1 428.1 151.6 C 431.7 155.7 437.8 157.8 448.8 158.7 C 454.1 159.2 485.4 159.2 491.0 158.7 C 503.6 157.7 509.4 154.6 511.7 147.8 C 513.0 144.0 512.9 137.6 511.4 134.5 C 509.4 130.4 505.5 128.0 498.9 126.9 C 497.8 126.7 496.8 126.5 496.7 126.4 C 496.5 126.3 495.1 126.1 493.4 126.0 C 491.7 125.9 489.8 125.6 489.0 125.5 C 488.3 125.4 484.4 125.1 480.3 124.9 C 476.2 124.7 472.5 124.5 471.9 124.4 C 471.4 124.3 467.9 124.2 464.1 124.0 C 443.5 123.3 429.4 122.5 425.0 121.8 C 420.5 121.1 418.9 120.8 417.5 120.5 C 416.7 120.3 415.8 120.1 415.6 120.1 C 414.7 120.1 408.7 118.2 406.2 117.2 C 405.2 116.7 404.0 116.3 403.6 116.1 C 402.3 115.6 397.6 113.1 395.9 112.0 C 391.5 109.0 388.9 106.7 386.0 102.9 C 383.9 100.3 384.0 100.5 383.2 99.2 C 382.8 98.6 382.3 97.8 382.1 97.5 C 381.5 96.6 379.0 91.4 378.5 90.1 C 377.0 86.0 376.8 85.0 375.9 80.9 C 373.8 70.0 373.8 56.6 376.2 46.4 C 376.4 45.2 376.7 43.9 376.8 43.5 C 377.0 42.5 378.5 37.8 379.0 36.7 C 379.2 36.3 379.7 35.0 380.2 33.9 C 383.4 26.5 388.5 19.7 394.8 14.8 C 400.9 9.9 406.3 7.1 414.5 4.5 C 420.5 2.6 423.1 2.0 428.7 1.3 C 430.2 1.1 432.1 0.8 433.1 0.7 C 436.1 0.2 445.8 0.0 465.9 0.0 C 487.1 0.0 500.2 0.2 502.9 0.7 C 503.9 0.8 506.1 1.1 507.8 1.3 C 512.2 1.8 515.8 2.5 520.6 3.9 C 522.7 4.5 525.5 5.4 526.1 5.8 C 526.5 6.0 526.8 6.1 527.0 6.1 C 527.3 6.1 529.3 7.0 531.7 8.2 C 536.9 10.9 543.0 15.6 546.3 19.5 C 547.2 20.6 548.0 21.5 548.2 21.7 C 548.3 21.8 548.8 22.6 549.4 23.4 C 553.7 29.6 556.2 35.8 558.0 44.2 C 558.3 45.8 558.6 47.7 558.6 48.2 C 558.6 48.8 558.8 50.1 559.0 51.1 C 559.1 52.1 559.4 54.5 559.5 56.4 L 559.6 59.8 L 558.6 61.0 L 509.8 61.2 L 509.4 60.8 C 509.2 60.6 508.9 59.2 508.7 57.8 C 507.4 50.6 502.6 47.0 491.8 45.1 L 488.7 44.6 L 470.3 44.5 C 459.1 44.4 450.8 44.5 449.0 44.7 C 443.4 45.1 439.2 45.9 435.2 47.2 C 431.8 48.3 428.9 50.6 427.6 53.2 C 425.6 57.1 425.6 64.0 427.6 67.4 C 429.6 71.0 432.2 72.6 438.4 74.2 C 445.9 76.1 461.6 77.3 485.0 77.9 C 491.2 78.0 497.7 78.2 499.3 78.3 C 501.0 78.5 504.8 78.7 507.6 78.8 C 512.2 79.0 514.7 79.3 519.6 80.1 C 530.9 81.9 540.4 85.7 546.8 90.9 C 553.0 95.9 557.7 102.4 560.7 110.0 C 562.7 114.9 564.1 121.1 564.5 126.4 C 564.6 128.1 564.9 130.4 565.0 131.4 C 565.7 136.0 564.8 149.9 563.5 155.7 C 562.5 160.4 562.3 160.8 561.9 162.1 C 557.8 175.5 551.1 184.7 540.1 192.1 C 536.6 194.5 530.4 197.5 525.5 199.2 C 520.7 200.8 513.1 202.4 507.3 202.9 C 505.7 203.1 503.4 203.3 502.2 203.4 C 499.3 203.7 452.2 203.9 442.1 203.6 Z M 582.3 201.5 L 582.0 201.1 L 582.0 101.1 C 582.1 16.7 582.1 1.0 582.4 0.6 L 582.8 0.2 L 668.0 0.2 C 738.1 0.2 753.3 0.3 753.5 0.5 C 753.9 1.0 754.0 46.3 753.5 46.8 C 753.3 47.1 745.4 47.1 695.1 47.1 C 658.7 47.1 636.8 47.2 636.5 47.4 C 636.2 47.6 636.2 49.5 636.2 63.1 C 636.3 73.9 636.4 78.8 636.6 79.0 C 636.8 79.3 645.6 79.3 685.5 79.3 C 729.2 79.3 734.3 79.4 734.8 79.7 L 735.4 80.1 L 735.4 121.8 L 734.9 122.2 L 734.5 122.6 L 637.0 122.6 L 636.5 123.0 L 636.1 123.5 L 636.1 138.8 C 636.1 150.9 636.1 154.1 636.4 154.4 L 636.7 154.8 L 695.5 154.9 C 744.9 154.9 754.3 154.9 754.6 155.2 L 755.0 155.5 L 755.0 201.6 L 754.6 201.8 C 754.4 201.8 715.7 201.9 668.5 201.9 L 582.7 201.9 Z M 307.7 201.5 C 304.3 201.4 302.2 201.3 302.0 201.1 C 301.5 200.7 301.5 5.7 302.0 5.0 L 302.4 4.5 L 352.3 4.5 L 352.8 5.0 L 353.2 5.4 L 353.2 103.2 C 353.2 183.0 353.1 201.0 352.9 201.2 C 352.6 201.5 348.7 201.5 332.8 201.6 C 322.0 201.6 310.7 201.5 307.7 201.5 Z";

const IELTS_SUBTEXT_PATH =
  "M 726.5 299.1 C 723.5 298.7 722.0 298.2 719.1 296.8 C 717.2 295.8 716.4 295.3 714.6 293.4 C 712.3 291.2 712.1 290.9 710.9 288.4 C 710.1 286.7 709.5 284.0 709.8 283.4 L 710.1 283.0 L 715.3 283.0 C 719.2 283.0 720.6 283.1 720.8 283.3 C 720.9 283.5 721.2 284.1 721.5 284.8 C 722.1 286.3 724.0 288.4 725.5 289.3 C 726.2 289.7 727.5 290.1 729.3 290.4 L 732.0 290.8 L 734.6 290.5 C 738.2 289.9 739.8 289.0 741.0 286.8 C 741.7 285.4 741.7 283.5 741.0 282.1 C 739.6 279.5 737.6 278.3 732.0 276.9 C 728.2 275.9 725.6 275.1 724.9 274.7 C 724.5 274.5 724.0 274.4 723.8 274.4 C 723.5 274.4 723.2 274.3 720.3 273.0 C 715.6 270.8 712.8 267.9 711.6 263.9 C 710.7 260.8 711.2 255.6 712.8 253.1 C 715.7 248.2 719.7 245.8 726.6 244.7 C 730.3 244.0 731.5 244.0 735.3 244.7 C 739.4 245.3 740.6 245.7 744.5 247.8 C 744.9 248.0 746.2 249.0 747.2 250.1 C 749.2 252.1 750.8 254.9 751.4 257.6 C 752.0 260.1 752.1 260.0 746.0 260.1 C 740.3 260.2 740.3 260.2 739.7 258.2 C 739.2 256.9 737.9 255.2 736.7 254.5 C 735.5 253.7 732.6 253.0 730.7 253.0 C 726.0 253.0 722.8 255.6 722.8 259.2 C 722.8 260.6 723.1 261.1 724.4 262.6 C 725.5 263.8 727.5 264.7 731.3 265.6 C 732.1 265.8 733.7 266.2 734.8 266.5 C 735.8 266.8 737.3 267.2 738.0 267.4 C 746.0 269.5 750.8 273.1 752.6 278.5 C 753.4 280.7 753.4 284.8 752.7 287.0 C 751.7 290.2 750.5 292.2 748.2 294.3 C 743.7 298.4 735.3 300.3 726.5 299.1 Z M 544.1 298.5 C 536.7 298.5 535.6 298.4 535.2 298.0 L 534.8 297.7 L 534.8 246.1 L 535.2 245.6 L 535.7 245.2 L 545.1 245.2 L 545.6 245.7 L 546.1 246.2 L 546.0 267.3 L 545.9 288.4 L 546.4 288.8 C 546.8 289.1 548.9 289.1 559.1 289.1 C 565.8 289.1 571.4 289.2 571.6 289.4 C 571.9 289.5 571.9 289.9 571.7 291.6 C 571.5 292.8 571.3 294.5 571.2 295.5 C 571.1 296.8 570.9 297.4 570.5 297.9 L 570.0 298.5 L 561.3 298.5 C 556.5 298.6 548.8 298.6 544.1 298.5 Z M 377.5 298.3 C 376.7 298.2 375.9 298.1 375.8 297.9 C 375.5 297.7 375.4 292.6 375.4 271.8 L 375.4 245.9 L 375.9 245.7 C 376.2 245.5 378.2 245.4 380.8 245.4 C 383.5 245.4 385.5 245.5 385.8 245.7 L 386.2 245.9 L 386.2 298.0 L 385.6 298.2 C 385.0 298.5 380.8 298.5 377.5 298.3 Z M 443.3 298.0 L 442.7 297.5 L 442.7 271.8 C 442.7 252.7 442.8 246.0 443.0 245.8 C 443.5 245.3 447.0 245.2 463.0 245.2 C 476.9 245.2 478.9 245.2 479.4 245.5 L 479.9 245.9 L 479.9 249.9 C 479.9 252.1 479.8 254.0 479.7 254.2 C 479.5 254.6 477.7 254.6 466.8 254.7 L 454.2 254.7 L 453.9 255.2 C 453.5 255.8 453.6 265.6 454.1 266.1 C 454.3 266.3 456.9 266.4 466.0 266.5 C 474.0 266.5 477.7 266.6 477.9 266.8 C 478.1 267.0 478.2 268.0 478.1 271.3 L 478.1 275.5 L 466.2 275.6 C 456.1 275.7 454.3 275.8 454.0 276.1 C 453.7 276.4 453.6 277.5 453.6 282.5 L 453.6 288.5 L 454.0 288.8 C 454.4 289.1 457.2 289.1 467.5 289.1 C 478.1 289.1 480.7 289.2 480.9 289.5 C 481.3 290.0 480.3 297.4 479.7 298.1 C 479.4 298.4 477.1 298.5 461.6 298.5 L 443.8 298.5 Z M 636.7 298.3 L 632.3 298.2 L 632.1 297.6 C 632.0 297.2 631.9 288.4 631.9 276.2 C 631.8 259.0 631.8 255.3 631.5 255.0 C 631.2 254.8 629.8 254.7 624.1 254.7 C 618.0 254.8 616.9 254.7 616.4 254.4 L 615.9 254.0 L 615.9 245.9 L 616.4 245.5 C 616.9 245.2 619.3 245.2 637.7 245.2 C 653.0 245.2 658.5 245.2 659.0 245.4 C 659.4 245.6 659.7 246.0 659.8 246.3 C 659.9 246.6 659.9 248.4 659.8 250.4 C 659.8 253.7 659.7 254.1 659.3 254.4 C 658.9 254.7 657.4 254.7 651.4 254.7 C 645.8 254.7 643.9 254.8 643.7 255.0 C 643.6 255.2 643.4 263.2 643.3 276.6 C 643.2 288.2 643.1 297.9 643.0 298.0 C 642.7 298.3 641.2 298.4 636.7 298.3 Z";

const ECHO_LAYERS = [
  { delay: "1100ms", transform: "translate(32 -72)", opacity: 0.2 },
  { delay: "1000ms", transform: "translate(24 -54)", opacity: 0.35 },
  { delay: "900ms", transform: "translate(16 -36)", opacity: 0.55 },
  { delay: "800ms", transform: "translate(8 -18)", opacity: 0.8 },
] as const;

export function RiseMonogramBadge({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 760 310"
      aria-label="RISE IELTS"
      className={cn("h-10 w-auto", className)}
    >
      <path d={R_PATH} fillRule="evenodd" fill="currentColor" />
      <path d={ISE_PATH} fillRule="evenodd" fill="currentColor" />
      <path d={IELTS_SUBTEXT_PATH} fillRule="evenodd" fill="currentColor" />
    </svg>
  );
}

interface MonogramLoginStageProps {
  children: ReactNode;
}

export function MonogramLoginStage({ children }: MonogramLoginStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);

  const handleMouseMove = useCallback((event: MouseEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const scale = rect.width / (el.offsetWidth || rect.width || 1) || 1;
    el.style.setProperty("--x", `${(event.clientX - rect.left) / scale}px`);
    el.style.setProperty("--y", `${(event.clientY - rect.top) / scale}px`);
  }, []);

  return (
    <div
      ref={stageRef}
      onMouseMove={handleMouseMove}
      className="opt2-stage relative min-h-dvh w-full overflow-x-hidden bg-[#0B0B0F] text-[#0B0B0F] min-[900px]:h-dvh min-[900px]:overflow-hidden print:h-auto print:min-h-0 print:overflow-visible print:bg-white"
    >
      {/* Desktop Animated Monogram Canvas (Left Stage — 1:1 Option2.dc.html) */}
      <div className="relative hidden h-full w-full min-[900px]:block print:hidden">
        <svg
          role="img"
          aria-label="RISE IELTS – Rise Beyond Limits."
          viewBox="0 0 898 900"
          preserveAspectRatio="xMidYMid meet"
          className="pointer-events-none absolute top-0 left-0 h-full overflow-visible"
          style={{ width: "calc(100% - var(--opt2-col) - 24px)" }}
        >
          {/* Architectural horizontal hairline guides */}
          <g aria-hidden="true" fill="#FFFFFF">
            <rect
              className="opt2-lim"
              style={{ animationDelay: "2300ms" }}
              x="-1200"
              y="196"
              width="3400"
              height="1"
              fillOpacity="0.14"
            />
            <rect
              className="opt2-lim"
              style={{ animationDelay: "2400ms" }}
              x="-1200"
              y="266"
              width="3400"
              height="1"
              fillOpacity="0.32"
            />
            <rect
              className="opt2-lim"
              style={{ animationDelay: "2500ms" }}
              x="-1200"
              y="536"
              width="3400"
              height="1"
              fillOpacity="0.32"
            />
            <rect
              className="opt2-lim"
              style={{ animationDelay: "2600ms" }}
              x="-1200"
              y="620"
              width="3400"
              height="1"
              fillOpacity="0.14"
            />
          </g>

          {/* Architectural ascending diagonal slashes */}
          <polygon
            className="opt2-e2"
            aria-hidden="true"
            points="138,940 218,940 523.5,620 443.5,620"
            fill="#15151C"
          />
          <polygon
            className="opt2-e1"
            aria-hidden="true"
            points="268,940 348,940 653.5,620 573.5,620"
            fill="#1F1D2C"
          />
          <polygon
            className="opt2-zip"
            aria-hidden="true"
            points="398,940 548,940 1423,24 1273,24"
            fill="#4B32D6"
          />

          {/* Centered-to-left R monogram + echoes + ISE & IELTS reveal */}
          <g className="opt2-mv">
            {ECHO_LAYERS.map((layer) => (
              <g key={layer.delay} className="opt2-echo" style={{ animationDelay: layer.delay }}>
                <g className="opt2-drop">
                  <g transform={layer.transform}>
                    <path
                      d={R_PATH}
                      fillRule="evenodd"
                      fill="none"
                      stroke="#8D7BFF"
                      strokeOpacity={layer.opacity}
                      strokeWidth="0.6"
                    />
                  </g>
                </g>
              </g>
            ))}

            <g className="opt2-fill">
              <path d={R_PATH} fillRule="evenodd" fill="#F6F3F4" />
            </g>
            <path
              d={R_PATH}
              fillRule="evenodd"
              className="opt2-tr"
              pathLength={1}
              fill="none"
              stroke="#F6F3F4"
              strokeWidth="0.7"
            />
            <g className="opt2-ise">
              <path d={ISE_PATH} fillRule="evenodd" fill="#F6F3F4" />
            </g>
            <g className="opt2-slog">
              <path d={IELTS_SUBTEXT_PATH} fillRule="evenodd" fill="#F6F3F4" />
            </g>
          </g>

          <text
            className="opt2-sg"
            x="449"
            y="584"
            textAnchor="middle"
            fill="#F6F3F4"
            style={{
              fontFamily: "var(--font-reading)",
              fontSize: "28px",
              fontWeight: 300,
              letterSpacing: "0.14em",
            }}
          >
            Rise Beyond Limits.
          </text>
        </svg>

        {/* Interactive Cursor Spotlight illuminating crisp white RISE vector outline */}
        <div
          className="opt2-spot pointer-events-none absolute top-0 bottom-0 left-0"
          aria-hidden="true"
          style={{ width: "calc(100% - var(--opt2-col) - 24px)" }}
        >
          <svg viewBox="0 0 898 900" preserveAspectRatio="xMidYMid meet" className="h-full w-full">
            <g transform="translate(200 302) scale(.66)">
              <path
                d={`${R_PATH} ${ISE_PATH}`}
                fillRule="evenodd"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="2"
              />
            </g>
          </svg>
        </div>

        {/* Bottom-left brand caption */}
        <p className="opt2-late absolute right-auto bottom-8 left-16 z-10 m-0 text-xs font-medium tracking-[0.18em] text-[#8F8C9E]">
          HỆ THỐNG HỌC TRỰC TUYẾN
        </p>
      </div>

      {/* Mobile / Narrow Viewport Animated Monogram Header */}
      <div className="relative overflow-hidden border-b border-white/10 bg-[#0B0B0F] px-6 py-8 text-[#F6F3F4] min-[900px]:hidden print:hidden">
        <div
          aria-hidden="true"
          className="opt2-mob-slash pointer-events-none absolute -right-10 -bottom-10 h-44 w-60 bg-[#4B32D6]/90"
          style={{ clipPath: "polygon(36% 0, 100% 0, 64% 100%, 0 100%)" }}
        />
        <div className="relative z-10 mx-auto flex max-w-md flex-col gap-2.5">
          <svg
            viewBox="0 0 760 310"
            role="img"
            aria-label="RISE IELTS"
            className="h-12 w-auto overflow-visible"
          >
            {ECHO_LAYERS.map((layer) => (
              <g key={layer.delay} className="opt2-echo" style={{ animationDelay: layer.delay }}>
                <g className="opt2-drop">
                  <g transform={layer.transform}>
                    <path
                      d={R_PATH}
                      fillRule="evenodd"
                      fill="none"
                      stroke="#8D7BFF"
                      strokeOpacity={layer.opacity}
                      strokeWidth="1.2"
                    />
                  </g>
                </g>
              </g>
            ))}
            <g className="opt2-fill">
              <path d={R_PATH} fillRule="evenodd" fill="#F6F3F4" />
            </g>
            <path
              d={R_PATH}
              fillRule="evenodd"
              className="opt2-tr"
              pathLength={1}
              fill="none"
              stroke="#F6F3F4"
              strokeWidth="1.4"
            />
            <g className="opt2-mob-ise">
              <path d={ISE_PATH} fillRule="evenodd" fill="#F6F3F4" />
            </g>
            <g className="opt2-mob-slog">
              <path d={IELTS_SUBTEXT_PATH} fillRule="evenodd" fill="#F6F3F4" />
            </g>
          </svg>
          <p className="opt2-mob-sg m-0 text-xs font-light tracking-[0.16em] text-[#C9C7D1]">
            Rise Beyond Limits.
          </p>
        </div>
      </div>

      {/* Right Chamfered Login Card (Option 2: #F6F3F4, 56px bottom-right chamfer, slides in cleanly) */}
      <main
        id="main-content"
        className="opt2-card relative z-10 w-full bg-[#F6F3F4] min-[900px]:absolute min-[900px]:top-6 min-[900px]:right-6 min-[900px]:bottom-6 min-[900px]:w-[var(--opt2-col)] min-[900px]:overflow-y-auto print:static print:w-full print:bg-white"
      >
        <div className="flex min-h-[calc(100dvh-136px)] flex-col justify-center px-6 py-10 sm:px-10 min-[900px]:min-h-full min-[900px]:py-12">
          <div className="mx-auto flex w-full max-w-[384px] flex-col gap-8">{children}</div>
        </div>
      </main>
    </div>
  );
}
