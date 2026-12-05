import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy — Volc",
  description:
    "How Volc collects, uses, retains, and deletes your account, workout, AI coaching, and MCP connector data.",
};

const LAST_UPDATED = "December 2025";
const CONTACT_EMAIL = "miles.i.hillary@gmail.com";

const cardStyle: React.CSSProperties = {
  background: "#0c0c0c",
  border: "1px solid #202020",
  borderRadius: 10,
  padding: 20,
  display: "flex",
  flexDirection: "column",
  gap: 12,
};

const sectionHeadingStyle: React.CSSProperties = {
  fontSize: 15,
  fontWeight: 600,
  letterSpacing: "-0.01em",
  color: "#ffffff",
  margin: 0,
};

const bodyTextStyle: React.CSSProperties = {
  fontSize: 13,
  color: "#a1a1a1",
  lineHeight: 1.55,
  margin: 0,
};

const listStyle: React.CSSProperties = {
  margin: 0,
  paddingLeft: 18,
  display: "flex",
  flexDirection: "column",
  gap: 8,
  fontSize: 13,
  color: "#a1a1a1",
  lineHeight: 1.55,
};

const codePillStyle: React.CSSProperties = {
  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
  fontSize: 12,
  color: "#ffffff",
  background: "#000000",
  border: "1px solid #2e2e2e",
  borderRadius: 5,
  padding: "1px 6px",
};

export default function PrivacyPage() {
  return (
    <main
      style={{
        background: "#000000",
        color: "#ffffff",
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif',
        minHeight: "100dvh",
        display: "flex",
        justifyContent: "center",
        padding: "24px 16px 56px",
        WebkitFontSmoothing: "antialiased",
      }}
    >
      <div style={{ width: "100%", maxWidth: 680, display: "flex", flexDirection: "column", gap: 14 }}>
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "4px 2px",
          }}
        >
          <Link
            href="/"
            style={{
              fontSize: 20,
              fontWeight: 600,
              letterSpacing: "-0.02em",
              display: "flex",
              alignItems: "center",
              gap: 8,
              color: "#ffffff",
              textDecoration: "none",
            }}
          >
            <svg width="20" height="20" viewBox="0 0 100 100" fill="none" aria-hidden="true">
              <polygon
                points="10,84 41,16 44.5,31 24.5,74 75.5,74 55.5,31 59,16 90,84"
                fill="#f84f3e"
              />
            </svg>
            <span>Volc</span>
          </Link>

          <nav aria-label="Secondary navigation" style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <Link
              href="/connect"
              style={{ fontSize: 12, color: "#888888", textDecoration: "none", fontWeight: 500 }}
            >
              Connect
            </Link>
            <Link
              href="/docs"
              style={{ fontSize: 12, color: "#888888", textDecoration: "none", fontWeight: 500 }}
            >
              Docs
            </Link>
          </nav>
        </header>

        <section style={cardStyle}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: "#f84f3e", letterSpacing: "0.02em", textTransform: "uppercase" }}>
              Privacy Policy
            </div>
            <h1 style={{ fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em", margin: 0, color: "#ffffff" }}>
              Your data, handled transparently
            </h1>
            <p style={{ fontSize: 12, color: "#666666", margin: 0 }}>
              Last updated: {LAST_UPDATED}
            </p>
          </div>
          <p style={bodyTextStyle}>
            Volc is an AI-powered workout coaching application. This Privacy Policy explains what personal,
            workout, and health-related data Volc collects, how it is processed (including through our
            Model Context Protocol connector for Claude and other AI assistants), how long it is retained,
            and how you can permanently delete your data.
          </p>
        </section>

        <section style={cardStyle}>
          <h2 style={sectionHeadingStyle}>1. Data We Collect</h2>
          <p style={bodyTextStyle}>
            We collect only the information needed to authenticate your account, generate and track your
            workouts, and provide personalized coaching:
          </p>
          <ul style={listStyle}>
            <li>
              <strong style={{ color: "#ffffff" }}>Account &amp; Authentication:</strong> When you sign in
              with Apple via Supabase Auth, we receive your unique user ID, your email address (or Apple
              private relay address), and standard authentication metadata.
            </li>
            <li>
              <strong style={{ color: "#ffffff" }}>Profile &amp; Biometric Details:</strong> Information you
              provide in your profile, including first and last name, date of birth, height (cm), current
              weight (kg), unit preference (metric or imperial), training history, bio, avatar image, and
              onboarding completion status.
            </li>
            <li>
              <strong style={{ color: "#ffffff" }}>Workout &amp; Fitness Logs:</strong> Workout names,
              descriptions, notes, templates, scheduled times, exercises (names, order, notes), and set-level
              metrics (set number, weight, reps, RPE, duration, distance, and completion status). Volc does
              not currently read from or write to Apple Health / HealthKit.
            </li>
            <li>
              <strong style={{ color: "#ffffff" }}>AI Coaching &amp; Long-Term Memory:</strong> Messages you
              exchange with the AI coach, along with structured coaching notes extracted to personalize
              future sessions—covering goals, injuries or physical limitations, training preferences,
              available equipment, nutrition, recovery, and general profile context.
            </li>
            <li>
              <strong style={{ color: "#ffffff" }}>Images &amp; Operational Telemetry:</strong> Images you
              upload (stored in Supabase Storage), basic website usage analytics via PostHog, and backend
              rate-limit and error telemetry to keep the service reliable.
            </li>
          </ul>
        </section>

        <section style={cardStyle}>
          <h2 style={sectionHeadingStyle}>2. How We Use Your Data &amp; AI / MCP Connectors</h2>
          <ul style={listStyle}>
            <li>
              <strong style={{ color: "#ffffff" }}>Core Coaching &amp; Tracking:</strong> Your profile,
              workouts, and coaching memory are used to build training plans, adapt exercises around
              injuries or equipment, and compute progress metrics such as volume and muscle balance.
            </li>
            <li>
              <strong style={{ color: "#ffffff" }}>AI Model Processing:</strong> Coaching conversations are
              processed using Google Gemini / Vertex AI to generate responses and coaching context. We do
              not sell your personal or fitness data to third parties or advertisers.
            </li>
            <li>
              <strong style={{ color: "#ffffff" }}>Claude &amp; Remote MCP Connector:</strong> If you connect
              your Volc account to Claude (or another compatible AI client) via our remote MCP endpoint at{" "}
              <span style={codePillStyle}>https://api.volc.uk/mcp</span>, the connector accesses your
              authenticated Volc data only when you invoke tools—such as viewing upcoming workouts and
              progress, or starting, updating, and logging workouts. Any prompts or workout summaries
              sent into your conversation with Claude or another AI provider are also governed by that
              provider&apos;s privacy policy.
            </li>
          </ul>
        </section>

        <section style={cardStyle}>
          <h2 style={sectionHeadingStyle}>3. Data Retention &amp; OAuth Token Lifecycle</h2>
          <ul style={listStyle}>
            <li>
              <strong style={{ color: "#ffffff" }}>Account &amp; Workout Storage:</strong> Your profile,
              workouts, coaching conversations, memory notes, and uploaded images are retained in Supabase
              (PostgreSQL and Storage) for as long as your account is active, until you delete individual
              items or delete your account. Ephemeral in-memory backend conversation caches expire
              automatically every 30 minutes.
            </li>
            <li>
              <strong style={{ color: "#ffffff" }}>MCP OAuth 2.0 Flow &amp; Token TTL:</strong> Connecting an
              AI client uses OAuth 2.0 with PKCE (<span style={codePillStyle}>S256</span>) and Sign in
              with Apple. Authorization codes are single-use and expire after 5 minutes. Issued MCP Bearer
              access tokens (<span style={codePillStyle}>volc_mcp_...</span>) have a{" "}
              <strong style={{ color: "#ffffff" }}>1-hour lifetime (3,600 seconds)</strong> and are paired
              with a refresh token.
            </li>
            <li>
              <strong style={{ color: "#ffffff" }}>Automatic Refresh &amp; Revocation:</strong> Active MCP
              sessions automatically refresh within 60 seconds of token expiry. If a refresh fails or a
              session is invalidated, the session is purged. Server-side OAuth session state is stored with
              restricted file permissions (<span style={codePillStyle}>0600</span>).
            </li>
          </ul>
        </section>

        <section style={cardStyle}>
          <h2 style={sectionHeadingStyle}>4. Deleting Your Data &amp; Account</h2>
          <p style={bodyTextStyle}>
            You are in control of your data and can delete individual records or your entire account at any
            time:
          </p>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 10,
              paddingTop: 10,
              borderTop: "1px solid #202020",
            }}
          >
            {[
              <>
                Open the Volc app and go to <strong style={{ color: "#ffffff" }}>Settings &rarr; Delete Account</strong>.
              </>,
              <>
                Type <span style={codePillStyle}>DELETE MY ACCOUNT</span> to confirm permanent deletion.
                This permanently removes your account and all associated profile, workout, conversation,
                memory, and image data.
              </>,
              <>
                To delete individual workouts, conversations, coaching notes, or images without closing your
                account, use the delete actions directly in the app.
              </>,
            ].map((step, idx) => (
              <div
                key={idx}
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: 10,
                  fontSize: 13,
                  color: "#a1a1a1",
                  lineHeight: 1.5,
                }}
              >
                <span
                  style={{
                    fontVariantNumeric: "tabular-nums",
                    fontSize: 11,
                    fontWeight: 600,
                    color: "#ffffff",
                    background: "#161616",
                    border: "1px solid #2e2e2e",
                    borderRadius: 999,
                    width: 20,
                    height: 20,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  {idx + 1}
                </span>
                <span>{step}</span>
              </div>
            ))}
          </div>
          <p style={bodyTextStyle}>
            If you cannot access the app or would like to request data access, export, or deletion by email,
            contact us at{" "}
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              style={{ color: "#f84f3e", textDecoration: "none", fontWeight: 500 }}
            >
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </section>

        <section style={cardStyle}>
          <h2 style={sectionHeadingStyle}>5. Contact &amp; Privacy Requests</h2>
          <p style={bodyTextStyle}>
            For any questions about this Privacy Policy, your workout or health data, or account deletion
            requests, please email{" "}
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              style={{ color: "#f84f3e", textDecoration: "none", fontWeight: 500 }}
            >
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </section>

        <footer
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 4px",
            fontSize: 12,
            color: "#666666",
            borderTop: "1px solid #161616",
          }}
        >
          <span>&copy; 2025 Volc</span>
          <div style={{ display: "flex", gap: 14 }}>
            <Link href="/connect" style={{ color: "#888888", textDecoration: "none" }}>
              Connect
            </Link>
            <Link href="/docs" style={{ color: "#888888", textDecoration: "none" }}>
              Docs
            </Link>
            <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: "#888888", textDecoration: "none" }}>
              Contact
            </a>
          </div>
        </footer>
      </div>
    </main>
  );
}
