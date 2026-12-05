"use client";

import { FadeIn } from "@/components/ui/fade-in";

export function ProblemSolution() {
  return (
    <section className="py-20 md:py-24 bg-black border-t border-[#202020]">
      <div className="container mx-auto px-4 md:px-6 max-w-3xl text-center space-y-6">
        <FadeIn delay={0.1}>
          <h2 className="text-3xl md:text-5xl font-semibold tracking-[-0.02em] text-white leading-tight">
            Generic plans don&apos;t fit <br className="hidden md:block" /> real life.
          </h2>
        </FadeIn>

        <FadeIn delay={0.2}>
          <p className="text-base md:text-lg text-[#888888] leading-relaxed max-w-xl mx-auto">
            Built to make fitness work for you, not the other way around.
          </p>
        </FadeIn>

        <FadeIn delay={0.3}>
          <div className="pt-4">
            <p className="text-xl md:text-2xl font-medium tracking-[-0.01em] text-white">
              Volc adapts to your lifestyle,{" "}
              <span className="text-[#f84f3e] font-semibold">whatever that looks like.</span>
            </p>
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
