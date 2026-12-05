"use client";

import Image from "next/image";
import { FadeIn } from "@/components/ui/fade-in";
import { useState, useEffect, useRef } from "react";
import { ChevronRight, ChevronLeft } from "lucide-react";

export function AppShowcase() {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const checkScroll = () => {
    if (scrollContainerRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = scrollContainerRef.current;
      setCanScrollLeft(scrollLeft > 0);
      setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 10);
    }
  };

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (container) {
      container.addEventListener("scroll", checkScroll);
      checkScroll();
      return () => container.removeEventListener("scroll", checkScroll);
    }
  }, []);

  const scroll = (direction: "left" | "right") => {
    if (scrollContainerRef.current) {
      const scrollAmount = 300;
      scrollContainerRef.current.scrollBy({
        left: direction === "left" ? -scrollAmount : scrollAmount,
        behavior: "smooth",
      });
    }
  };

  return (
    <section id="showcase" className="py-20 md:py-24 bg-black border-t border-[#202020] overflow-hidden">
      <div className="container mx-auto px-4 md:px-6 mb-12 text-center">
        <FadeIn>
          <h2 className="text-3xl md:text-4xl font-semibold tracking-[-0.02em] text-white mb-3">
            Experience the difference
          </h2>
          <p className="text-[15px] text-[#888888] max-w-xl mx-auto leading-relaxed">
            See how Volc transforms your fitness journey with intuitive design and powerful insights.
          </p>
        </FadeIn>
      </div>

      <div className="relative">
        <div
          ref={scrollContainerRef}
          className="flex flex-nowrap md:justify-center gap-4 md:gap-8 overflow-x-auto pb-8 px-4 md:px-0 snap-x snap-mandatory scrollbar-hide"
        >
          {[1, 2, 3].map((item, index) => (
            <FadeIn
              key={item}
              delay={index * 0.12}
              direction="up"
              className="snap-center shrink-0 md:first:pl-0 md:last:pr-0"
            >
              <div className="relative w-[270px] h-[560px] bg-[#0c0c0c] rounded-[2.5rem] border-[6px] border-[#202020] shadow-[0_20px_50px_rgba(0,0,0,0.8)] overflow-hidden flex items-center justify-center">
                <Image
                  src={`/images/screen-${item}-dark.png?v=2`}
                  alt={`App Screen ${item}`}
                  fill
                  className="object-cover"
                />
              </div>
            </FadeIn>
          ))}
        </div>

        {canScrollLeft && (
          <button
            type="button"
            onClick={() => scroll("left")}
            className="absolute left-4 top-1/2 -translate-y-1/2 z-10 md:hidden bg-[#0c0c0c]/90 backdrop-blur-sm p-2 rounded-full border border-[#2e2e2e] text-white hover:border-[#444444] transition-colors"
            aria-label="Scroll left"
          >
            <ChevronLeft className="w-5 h-5 text-[#f84f3e]" />
          </button>
        )}

        {canScrollRight && (
          <button
            type="button"
            onClick={() => scroll("right")}
            className="absolute right-4 top-1/2 -translate-y-1/2 z-10 md:hidden bg-[#0c0c0c]/90 backdrop-blur-sm p-2 rounded-full border border-[#2e2e2e] text-white hover:border-[#444444] transition-colors"
            aria-label="Scroll right"
          >
            <ChevronRight className="w-5 h-5 text-[#f84f3e]" />
          </button>
        )}
      </div>
    </section>
  );
}
