"use client";

import { useState } from "react";
import { FadeIn } from "@/components/ui/fade-in";
import { Loader2, CheckCircle2 } from "lucide-react";
import { usePostHog } from "posthog-js/react";

export function EmailCapture() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const posthog = usePostHog();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;

    setStatus("loading");
    setErrorMessage("");
    posthog.capture("email_signup_attempt");

    try {
      const response = await fetch("/api/email-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      if (!response.ok) {
        throw new Error("Something went wrong. Please try again.");
      }

      setStatus("success");
      setEmail("");
      posthog.capture("email_signup");
    } catch {
      setStatus("error");
      setErrorMessage("Something went wrong. Please try again.");
    }
  };

  return (
    <section className="py-20 md:py-24 bg-black border-t border-[#202020]">
      <div className="container mx-auto px-4 md:px-6 max-w-xl">
        <FadeIn delay={0.1}>
          <div className="bg-[#0c0c0c] border border-[#202020] rounded-[10px] p-6 md:p-8 text-center">
            <h2 className="text-2xl md:text-3xl font-semibold tracking-[-0.02em] text-white mb-2">
              Stay in the loop
            </h2>
            <p className="text-[13px] md:text-[14px] text-[#888888] mb-6 leading-relaxed">
              Get the latest updates on Volc features and availability.
            </p>

            {status === "success" ? (
              <div className="flex flex-col items-center justify-center p-5 bg-black rounded-[8px] border border-[#202020]">
                <CheckCircle2 className="w-8 h-8 text-green-500 mb-2" />
                <p className="text-[14px] font-medium text-white">
                  Thanks! We&apos;ll keep you updated.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="email"
                  placeholder="Your email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  disabled={status === "loading"}
                  className="flex-1 h-11 px-3.5 rounded-[8px] bg-black border border-[#2e2e2e] text-[13px] text-white placeholder:text-[#666666] focus:outline-none focus:border-[#f84f3e] transition-colors disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={status === "loading"}
                  className="h-11 px-6 rounded-[8px] bg-[#f84f3e] hover:bg-[#f84f3e]/90 text-white text-[13px] font-semibold inline-flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {status === "loading" ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Subscribing...
                    </>
                  ) : (
                    "Subscribe"
                  )}
                </button>
              </form>
            )}
            {status === "error" && (
              <p className="text-[#f84f3e] mt-3 text-[12px]">{errorMessage}</p>
            )}
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
