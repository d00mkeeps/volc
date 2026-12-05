"use client";

import { Activity, MessageSquare, BarChart3, Calendar } from "lucide-react";
import { FadeIn } from "@/components/ui/fade-in";

const features = [
  {
    icon: Calendar,
    title: "Personalized Plans",
    description:
      "AI creates custom workout plans based on your schedule, goals, and experience level. No more cookie-cutter routines.",
  },
  {
    icon: MessageSquare,
    title: "Instant Coaching",
    description:
      "Get progress insights, form tips, and personalized workout plans right when you need them.",
  },
  {
    icon: BarChart3,
    title: "Progress Tracking",
    description:
      "Visualize your growth with our unique radar charts. Track progress across muscle groups and see exactly where you're improving.",
  },
  {
    icon: Activity,
    title: "Flexible & Adaptive",
    description:
      "Life happens. Missed a workout? Changed your goals? Your plan adapts instantly to keep you on track.",
  },
];

export function KeyFeatures() {
  return (
    <section id="features" className="py-20 md:py-24 bg-black border-t border-[#202020]">
      <div className="container mx-auto px-4 md:px-6">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {features.map((feature, index) => (
            <FadeIn key={feature.title} delay={index * 0.08} className="h-full">
              <div className="h-full bg-[#0c0c0c] border border-[#202020] hover:border-[#2e2e2e] rounded-[10px] p-6 flex flex-col gap-3 transition-colors">
                <div className="w-10 h-10 rounded-[8px] bg-[#161616] border border-[#202020] flex items-center justify-center">
                  <feature.icon className="w-5 h-5 text-[#f84f3e]" />
                </div>
                <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-white">
                  {feature.title}
                </h3>
                <p className="text-[13px] text-[#888888] leading-relaxed">
                  {feature.description}
                </p>
              </div>
            </FadeIn>
          ))}
        </div>
      </div>
    </section>
  );
}
