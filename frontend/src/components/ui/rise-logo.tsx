import Image from "next/image";
import { cn } from "@/lib/utils/cn";

const sizes = {
  wordmark: [7550, 2033],
  monogram: [4586, 3232],
  main: [7550, 3003],
  "full-slogan": [8239, 4132],
} as const;

export interface RiseLogoProps {
  variant?: keyof typeof sizes;
  tone?: "black" | "white" | "auto";
  className?: string;
  decorative?: boolean;
}

export function RiseLogo({
  variant = "wordmark",
  tone = "auto",
  className,
  decorative,
}: RiseLogoProps) {
  function artwork(mark: keyof typeof sizes) {
    const [width, height] = sizes[mark];
    const colors = tone === "auto" ? ["black", "white"] : [tone];
    return colors.map((color) => (
      <Image
        key={mark + color}
        src={`/brand/${mark}-${color}.svg`}
        width={width}
        height={height}
        unoptimized
        loading="eager"
        alt={decorative ? "" : mark === "full-slogan" ? "RISE IELTS — Rise Beyond Limits." : "RISE IELTS"}
        className={cn(
          mark === "wordmark" ? "h-full w-full object-contain" : "h-auto w-full",
          tone !== "auto" ? "block" : color === "black" ? "block dark:hidden" : "hidden dark:block",
        )}
      />
    ));
  }

  return (
    <span
      data-rise-logo={variant}
      className={cn(
        "block shrink-0",
        variant === "wordmark" && "aspect-[7550/2033] h-[24px] min-w-[72px] sm:h-[28px] print:h-[28px]",
        variant === "monogram" && "grid size-11 min-w-7 min-h-7 place-items-center",
        variant === "main" && "w-[121px] min-w-[120px]",
        variant === "full-slogan" && "rise-lockup w-full max-w-[440px]",
        className,
      )}
    >
      {variant === "full-slogan" ? (
        <>
          <span className="rise-lockup-full">{artwork(variant)}</span>
          <span className="rise-lockup-main">{artwork("main")}</span>
        </>
      ) : variant === "monogram" ? (
        <span className="block w-[58%]">{artwork(variant)}</span>
      ) : artwork(variant)}
    </span>
  );
}
