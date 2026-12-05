import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Documentation & Setup — Volc',
  description:
    'Connect Volc to Claude using the remote MCP server, sign in with Apple via OAuth, explore available workout tools, example prompts, and known limits.',
};

const MCP_URL = 'https://api.volc.uk/mcp';

const SETUP_STEPS = [
  {
    title: 'Open Claude Connectors',
    body: (
      <>
        Go to{' '}
        <a
          href="https://claude.ai/settings/connectors"
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: '#ffffff', textDecoration: 'underline', textUnderlineOffset: 3 }}
        >
          claude.ai/settings/connectors
        </a>{' '}
        and choose <strong style={{ color: '#ffffff' }}>Add custom connector</strong>.
      </>
    ),
  },
  {
    title: 'Paste the Volc MCP URL',
    body: (
      <>
        Enter <code style={{ color: '#ffffff', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{MCP_URL}</code> as the remote server URL, or use the{' '}
        <Link
          href="/connect"
          style={{ color: '#f84f3e', textDecoration: 'none', fontWeight: 500 }}
        >
          quick connect page
        </Link>{' '}
        to copy it in one tap.
      </>
    ),
  },
  {
    title: 'Authorize with Apple',
    body: (
      <>
        Select <strong style={{ color: '#ffffff' }}>Connect</strong> and complete the OAuth sign-in flow using your Volc Apple account.
      </>
    ),
  },
];

const TOOL_GROUPS = [
  {
    group: 'Interactive App UI (Read-Only)',
    tools: [
      {
        name: 'open_volc',
        desc: 'Opens the inline Volc dashboard inside Claude on the upcoming workout or progress tab.',
      },
      {
        name: 'refresh_volc',
        desc: 'Refreshes the inline Volc App UI with your latest workout and progress data.',
      },
    ],
  },
  {
    group: 'Data & Diagnostics (Read-Only)',
    tools: [
      {
        name: 'get_upcoming_workout',
        desc: 'Fetches your next scheduled workout, including exercises, target sets, and reps.',
      },
      {
        name: 'get_progress',
        desc: 'Returns training metrics, muscle balance, and consistency across 1week, 2weeks, 1month, or 2months.',
      },
      {
        name: 'check_mcp_version',
        desc: 'Checks the running MCP server build hash for diagnostics.',
      },
    ],
  },
  {
    group: 'Workout Tracking & Logging (Write)',
    tools: [
      {
        name: 'start_workout',
        desc: 'Starts your next scheduled or specified workout and initializes in-memory set tracking.',
      },
      {
        name: 'toggle_set_complete',
        desc: 'Marks a set complete or incomplete and persists the change to your workout record.',
      },
      {
        name: 'complete_workout',
        desc: 'Finishes the active session, saves completed sets and notes, and refreshes progress.',
      },
      {
        name: 'update_workout_notes',
        desc: 'Appends session notes or adjustments to your active or most recent workout.',
      },
      {
        name: 'log_workout',
        desc: 'Logs a completed or planned workout with exercises, sets, weight (kg or lbs), reps, RPE, duration, or distance.',
      },
    ],
  },
];

const EXAMPLE_PROMPTS = [
  'Open my Volc workout dashboard and show my progress over the last month.',
  "What's my next scheduled workout? Let's start it.",
  "Log today's Push workout: Bench Press 3x8 at 80kg RPE 8, Incline Dumbbell Press 3x10 at 30kg, and Tricep Pushdowns 3x12 at 25kg.",
];

const KNOWN_LIMITS = [
  {
    label: 'In-memory active session',
    detail:
      'Active set-tracking state (start_workout / toggle_set_complete) is held in server memory; a server restart clears in-progress tracking, though saved workouts persist in the database.',
  },
  {
    label: 'Rate limits',
    detail:
      'Standard account limits apply (up to 5 workout creations per 24 hours, 20 AI chat messages per 24 hours, and 1 memory bundle regeneration per hour).',
  },
  {
    label: 'Request timeouts',
    detail:
      'Backend fetches time out after 3 seconds for dashboard summaries and 4 seconds for workout queries.',
  },
  {
    label: 'Workout dates',
    detail:
      'log_workout rejects timestamps more than 5 minutes in the future.',
  },
  {
    label: 'OAuth token lifetime',
    detail:
      'MCP access tokens expire after 1 hour (3,600s) and refresh automatically; if a refresh fails, reconnect Volc in Claude Connectors.',
  },
];

const cardStyle: React.CSSProperties = {
  background: '#0c0c0c',
  border: '1px solid #202020',
  borderRadius: 10,
  padding: 18,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const badgeStyle: React.CSSProperties = {
  fontVariantNumeric: 'tabular-nums',
  fontSize: 11,
  fontWeight: 600,
  color: '#ffffff',
  background: '#161616',
  border: '1px solid #2e2e2e',
  borderRadius: 999,
  width: 22,
  height: 22,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
};

export default function DocsPage() {
  return (
    <main
      style={{
        background: '#000000',
        color: '#ffffff',
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif',
        minHeight: '100dvh',
        display: 'flex',
        justifyContent: 'center',
        padding: '28px 16px 56px',
        WebkitFontSmoothing: 'antialiased',
      }}
    >
      <div style={{ width: '100%', maxWidth: 680, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '4px 2px',
          }}
        >
          <Link
            href="/"
            style={{
              fontSize: 20,
              fontWeight: 600,
              letterSpacing: '-0.02em',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              color: '#ffffff',
              textDecoration: 'none',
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

          <nav style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 13 }}>
            <Link href="/connect" style={{ color: '#888888', textDecoration: 'none' }}>
              Quick Connect
            </Link>
            <Link href="/privacy" style={{ color: '#888888', textDecoration: 'none' }}>
              Privacy
            </Link>
          </nav>
        </header>

        <div style={{ padding: '4px 2px 2px' }}>
          <h1 style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.025em', margin: '0 0 6px' }}>
            Claude MCP Documentation &amp; Setup
          </h1>
          <p style={{ fontSize: 14, color: '#888888', lineHeight: 1.5, margin: 0 }}>
            Connect your Volc training data to Claude over the Model Context Protocol (MCP) to inspect
            upcoming workouts, track progress, and log sessions directly in chat.
          </p>
        </div>

        {/* Setup Steps */}
        <section style={cardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <h2 style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em', margin: 0 }}>
              1. Connect Volc to Claude
            </h2>
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: '#f84f3e',
                background: 'rgba(248, 79, 62, 0.12)',
                border: '1px solid rgba(248, 79, 62, 0.3)',
                borderRadius: 999,
                padding: '2px 8px',
              }}
            >
              Streamable HTTP
            </span>
          </div>

          <div
            style={{
              background: '#000000',
              border: '1px solid #2e2e2e',
              borderRadius: 8,
              padding: '10px 12px',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: 12,
              color: '#ffffff',
              wordBreak: 'break-all',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <span>{MCP_URL}</span>
            <Link
              href="/connect"
              style={{
                fontFamily:
                  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif',
                fontSize: 12,
                fontWeight: 600,
                color: '#ffffff',
                background: '#f84f3e',
                borderRadius: 6,
                padding: '5px 10px',
                textDecoration: 'none',
                flexShrink: 0,
              }}
            >
              Open Connect
            </Link>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
            {SETUP_STEPS.map((step, idx) => (
              <div
                key={step.title}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  fontSize: 13,
                  lineHeight: 1.5,
                  color: '#888888',
                }}
              >
                <span style={badgeStyle}>{idx + 1}</span>
                <div>
                  <div style={{ color: '#ffffff', fontWeight: 600, marginBottom: 2 }}>{step.title}</div>
                  <div>{step.body}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Required Plans */}
        <section style={cardStyle}>
          <h2 style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em', margin: 0 }}>
            2. Required Plans
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
            <div
              style={{
                background: '#000000',
                border: '1px solid #202020',
                borderRadius: 8,
                padding: 12,
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 600, color: '#ffffff', marginBottom: 4 }}>
                Volc Account — Free
              </div>
              <p style={{ fontSize: 12, color: '#888888', lineHeight: 1.5, margin: 0 }}>
                Volc is free to use with no paid subscription required. Sign in with Apple in the Volc iOS app
                before connecting Claude.
              </p>
            </div>
            <div
              style={{
                background: '#000000',
                border: '1px solid #202020',
                borderRadius: 8,
                padding: 12,
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 600, color: '#ffffff', marginBottom: 4 }}>
                Claude Plan — Custom Connectors
              </div>
              <p style={{ fontSize: 12, color: '#888888', lineHeight: 1.5, margin: 0 }}>
                Requires a Claude plan that supports custom remote MCP connectors at{' '}
                <code style={{ color: '#ffffff', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                  claude.ai/settings/connectors
                </code>
                .
              </p>
            </div>
          </div>
        </section>

        {/* Sign-in Guide */}
        <section style={cardStyle}>
          <h2 style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em', margin: 0 }}>
            3. OAuth Sign-In Flow
          </h2>
          <p style={{ fontSize: 13, color: '#888888', lineHeight: 1.55, margin: 0 }}>
            Volc uses OAuth 2.0 with PKCE (<code style={{ color: '#ffffff' }}>S256</code>) and Dynamic Client
            Registration so Claude never sees your Apple credentials:
          </p>
          <ul
            style={{
              margin: 0,
              paddingLeft: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 13,
              color: '#888888',
              lineHeight: 1.5,
            }}
          >
            <li>
              Claude registers a client and opens Volc&apos;s authorization endpoint, which redirects to{' '}
              <strong style={{ color: '#ffffff' }}>Sign in with Apple</strong>.
            </li>
            <li>
              After you approve, Volc issues a short-lived authorization code (5-minute single-use) and exchanges it
              for a Bearer access token with a <strong style={{ color: '#ffffff' }}>1-hour TTL</strong>.
            </li>
            <li>
              Tokens refresh automatically within 60 seconds of expiry. If a refresh fails, remove and reconnect the
              Volc connector in Claude settings.
            </li>
          </ul>
        </section>

        {/* Available Tools */}
        <section style={cardStyle}>
          <h2 style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em', margin: 0 }}>
            4. Available MCP Tools
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {TOOL_GROUPS.map((group) => (
              <div key={group.group} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    color: '#888888',
                  }}
                >
                  {group.group}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {group.tools.map((tool) => (
                    <div
                      key={tool.name}
                      style={{
                        background: '#000000',
                        border: '1px solid #202020',
                        borderRadius: 8,
                        padding: '9px 12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 3,
                      }}
                    >
                      <code
                        style={{
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          fontSize: 12,
                          fontWeight: 600,
                          color: '#f84f3e',
                        }}
                      >
                        {tool.name}
                      </code>
                      <span style={{ fontSize: 12, color: '#888888', lineHeight: 1.45 }}>{tool.desc}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Example Prompts */}
        <section style={cardStyle}>
          <h2 style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em', margin: 0 }}>
            5. Example Prompts
          </h2>
          <p style={{ fontSize: 13, color: '#888888', lineHeight: 1.5, margin: 0 }}>
            Once connected, try asking Claude any of the following:
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {EXAMPLE_PROMPTS.map((prompt, idx) => (
              <div
                key={idx}
                style={{
                  background: '#000000',
                  border: '1px solid #2e2e2e',
                  borderRadius: 8,
                  padding: '10px 12px',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: 12,
                  color: '#ffffff',
                  lineHeight: 1.5,
                }}
              >
                &ldquo;{prompt}&rdquo;
              </div>
            ))}
          </div>
        </section>

        {/* Known Limits */}
        <section style={cardStyle}>
          <h2 style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em', margin: 0 }}>
            6. Known Limits
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {KNOWN_LIMITS.map((item) => (
              <div
                key={item.label}
                style={{
                  background: '#000000',
                  border: '1px solid #202020',
                  borderRadius: 8,
                  padding: '9px 12px',
                  fontSize: 12,
                  lineHeight: 1.5,
                  color: '#888888',
                }}
              >
                <strong style={{ color: '#ffffff' }}>{item.label}:</strong> {item.detail}
              </div>
            ))}
          </div>
        </section>

        {/* Support */}
        <section style={cardStyle}>
          <h2 style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em', margin: 0 }}>
            7. Support &amp; Contact
          </h2>
          <p style={{ fontSize: 13, color: '#888888', lineHeight: 1.55, margin: 0 }}>
            Need help with the Claude connector, OAuth sign-in, or your Volc account? Email{' '}
            <a
              href="mailto:miles.i.hillary@gmail.com"
              style={{ color: '#ffffff', textDecoration: 'underline', textUnderlineOffset: 3 }}
            >
              miles.i.hillary@gmail.com
            </a>
            . For details on how your workout data is stored and deleted, see the{' '}
            <Link
              href="/privacy"
              style={{ color: '#f84f3e', textDecoration: 'none', fontWeight: 500 }}
            >
              Privacy Policy
            </Link>
            .
          </p>
        </section>
      </div>
    </main>
  );
}
