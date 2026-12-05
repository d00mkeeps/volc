"use client";

import Image from "next/image";
import Link from "next/link";
import { PlatformAwareCTA } from "@/components/ui/platform-aware-cta";
import { FadeIn } from "@/components/ui/fade-in";
import { usePostHog } from "posthog-js/react";
import { usePlatform } from "@/hooks/usePlatform";

export function Hero() {
  const posthog = usePostHog();
  const platform = usePlatform();

  return (
    <section className="relative pt-28 pb-20 md:pt-40 md:pb-28 overflow-hidden bg-black">
      <div className="container relative z-10 mx-auto px-4 md:px-6 grid lg:grid-cols-2 gap-12 items-center">
        <div className="space-y-6 text-center lg:text-left">
          <FadeIn delay={0.1}>
            <h1 className="text-4xl md:text-6xl lg:text-7xl font-semibold tracking-[-0.03em] text-white mb-5 leading-[1.06]">
              Online Coaching <br />
              <span className="text-[#f84f3e]">without the price tag.</span>
            </h1>

            {platform !== "android" && (
              <p className="text-lg md:text-xl text-[#888888] mb-6 max-w-xl mx-auto lg:mx-0 leading-relaxed">
                Start your Free trial
              </p>
            )}
          </FadeIn>

          <FadeIn delay={0.25}>
            <div className="flex flex-col sm:flex-row items-center gap-4 justify-center lg:justify-start">
              <PlatformAwareCTA
                onAppStoreClick={() => {
                  posthog.capture("cta_click", { location: "hero" });
                }}
              />
              <Link
                href="/connect"
                className="inline-flex items-center justify-center rounded-[8px] border border-[#2e2e2e] bg-[#0c0c0c] hover:border-[#444444] text-white text-[13px] font-semibold px-4 py-3 transition-colors"
              >
                Connect AI Assistant &rarr;
              </Link>
            </div>
          </FadeIn>
        </div>

        <FadeIn
          delay={0.35}
          direction="left"
          className="relative mx-auto lg:ml-auto w-full max-w-[290px] md:max-w-[330px] aspect-[9/19.5]"
        >
          <div className="absolute inset-0 bg-[#0c0c0c] rounded-[2.75rem] border-[6px] border-[#202020] shadow-[0_24px_64px_rgba(0,0,0,0.85)] flex items-center justify-center overflow-hidden">
            <Image
              src="/images/hero-dark.png?v=2"
              alt="Volc App Home Screen"
              fill
              className="object-cover"
              priority
            />
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
