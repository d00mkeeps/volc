"use client";

import { PlatformAwareCTA } from "@/components/ui/platform-aware-cta";
import { FadeIn } from "@/components/ui/fade-in";
import { usePostHog } from "posthog-js/react";

export function FinalCTA() {
  const posthog = usePostHog();

  return (
    <section className="py-20 md:py-24 bg-black border-t border-[#202020]">
      <div className="container mx-auto px-4 md:px-6 max-w-3xl">
        <FadeIn>
          <div className="bg-[#0c0c0c] border border-[#202020] rounded-[10px] p-8 md:p-12 text-center">
            <h2 className="text-3xl md:text-4xl font-semibold tracking-[-0.02em] text-white mb-3">
              Ready to reach your fitness goals?
            </h2>
            <p className="text-[15px] md:text-base text-[#888888] mb-8 max-w-xl mx-auto leading-relaxed">
              Be among the first to try Volc &ndash; start your Free trial.
            </p>

            <div className="flex justify-center">
              <PlatformAwareCTA
                onAppStoreClick={() => {
                  posthog.capture("cta_click", { location: "final_cta" });
                }}
              />
            </div>
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
