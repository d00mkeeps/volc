"use client";

import { FadeIn } from "@/components/ui/fade-in";

const steps = [
  {
    step: "01",
    title: "Set Your Goals",
    description:
      "Tell Volc about your fitness level, available equipment, and what you want to achieve.",
  },
  {
    step: "02",
    title: "Get Your Plan",
    description:
      "Receive a completely personalized workout plan tailored to your schedule.",
  },
  {
    step: "03",
    title: "Start Training",
    description:
      "Follow guided workouts with real-time AI coaching and track your progress.",
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="py-20 md:py-24 bg-black border-t border-[#202020]">
      <div className="container mx-auto px-4 md:px-6">
        <div className="text-center mb-12">
          <FadeIn>
            <h2 className="text-3xl md:text-4xl font-semibold tracking-[-0.02em] text-white mb-3">
              How it works
            </h2>
            <p className="text-[15px] text-[#888888] max-w-xl mx-auto leading-relaxed">
              Getting started with Volc is simple. No complex assessments, just straight to your goals.
            </p>
          </FadeIn>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {steps.map((item, index) => (
            <FadeIn key={item.step} delay={index * 0.1} className="h-full">
              <div className="h-full bg-[#0c0c0c] border border-[#202020] rounded-[10px] p-6 flex flex-col gap-3">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#161616] border border-[#2e2e2e] text-[12px] font-semibold text-[#f84f3e] tabular-nums">
                  {item.step}
                </span>
                <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-white">
                  {item.title}
                </h3>
                <p className="text-[13px] text-[#888888] leading-relaxed">
                  {item.description}
                </p>
              </div>
            </FadeIn>
          ))}
        </div>
      </div>
    </section>
  );
}
