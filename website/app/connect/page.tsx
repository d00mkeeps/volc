'use client';

import React, { useEffect, useRef, useState } from 'react';

const MCP_URL = 'https://api.volc.uk/mcp';

const CONNECTOR_LINKS = [
  { label: 'Claude', sub: 'claude.ai/settings/connectors', href: 'https://claude.ai/settings/connectors' },
  { label: 'ChatGPT', sub: 'chatgpt.com/#settings/Connectors', href: 'https://chatgpt.com/#settings/Connectors' },
  { label: 'Gemini', sub: 'gemini.google.com/apps', href: 'https://gemini.google.com/apps' },
];

export default function ConnectPage() {
  const [copiedBtn, setCopiedBtn] = useState(false);
  const [copiedIcon, setCopiedIcon] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const copyText = async (source: 'btn' | 'icon') => {
    try {
      await navigator.clipboard.writeText(MCP_URL);
      if (source === 'btn') {
        setCopiedBtn(true);
        setTimeout(() => setCopiedBtn(false), 1800);
      } else {
        setCopiedIcon(true);
        setTimeout(() => setCopiedIcon(false), 1800);
      }
    } catch {
      window.prompt('Copy to clipboard:', MCP_URL);
    }
  };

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
        padding: '24px 16px 40px',
        WebkitFontSmoothing: 'antialiased',
      }}
    >
      <div style={{ width: '100%', maxWidth: 440, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <header style={{ display: 'flex', alignItems: 'center', padding: '4px 2px' }}>
          <div
            style={{
              fontSize: 20,
              fontWeight: 600,
              letterSpacing: '-0.02em',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <svg width="20" height="20" viewBox="0 0 100 100" fill="none" aria-hidden="true">
              <polygon
                points="10,84 41,16 44.5,31 24.5,74 75.5,74 55.5,31 59,16 90,84"
                fill="#f84f3e"
              />
            </svg>
            <span>Volc</span>
          </div>
        </header>

        <section
          style={{
            background: '#0c0c0c',
            border: '1px solid #202020',
            borderRadius: 10,
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em' }}>
            Claude, ChatGPT &amp; Gemini
          </div>
          <p style={{ fontSize: 13, color: '#888888', lineHeight: 1.45, margin: 0 }}>
            Add Volc as a custom connector to view your upcoming workouts and progress inline.
          </p>

          <div
            style={{
              background: '#000000',
              border: '1px solid #2e2e2e',
              borderRadius: 8,
              padding: '8px 10px 8px 12px',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: 12,
              color: '#ffffff',
              wordBreak: 'break-all',
              lineHeight: 1.4,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span>{MCP_URL}</span>
            <button
              type="button"
              onClick={() => copyText('icon')}
              aria-label="Copy URL to clipboard"
              title="Copy URL"
              style={{
                appearance: 'none',
                border: `1px solid ${copiedIcon ? '#2e2e2e' : '#202020'}`,
                background: '#0c0c0c',
                color: copiedIcon ? '#ffffff' : '#888888',
                borderRadius: 6,
                width: 30,
                height: 30,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                cursor: 'pointer',
              }}
            >
              {copiedIcon ? (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
              )}
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              type="button"
              onClick={() => copyText('btn')}
              style={{
                appearance: 'none',
                border: 'none',
                borderRadius: 8,
                padding: '11px 14px',
                fontFamily: 'inherit',
                fontSize: 13,
                fontWeight: 600,
                textAlign: 'center',
                cursor: 'pointer',
                background: '#f84f3e',
                color: '#ffffff',
              }}
            >
              {copiedBtn ? '✓ Copied' : 'Copy URL'}
            </button>
            <div ref={menuRef} style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                style={{
                  width: '100%',
                  borderRadius: 8,
                  padding: '11px 14px',
                  fontFamily: 'inherit',
                  fontSize: 13,
                  fontWeight: 600,
                  textAlign: 'center',
                  cursor: 'pointer',
                  background: '#000000',
                  color: '#ffffff',
                  border: '1px solid #2e2e2e',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <span>Open Connectors</span>
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{
                    transform: menuOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                    transition: 'transform 0.15s ease',
                  }}
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    right: 0,
                    minWidth: '100%',
                    width: 230,
                    background: '#0c0c0c',
                    border: '1px solid #2e2e2e',
                    borderRadius: 8,
                    padding: 4,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    zIndex: 30,
                    boxShadow: '0 12px 28px rgba(0, 0, 0, 0.75)',
                  }}
                >
                  {CONNECTOR_LINKS.map((item) => (
                    <a
                      key={item.label}
                      role="menuitem"
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setMenuOpen(false)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '8px 10px',
                        borderRadius: 6,
                        textDecoration: 'none',
                        color: '#ffffff',
                        background: 'transparent',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = '#191919';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'transparent';
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{item.label}</span>
                        <span style={{ fontSize: 10, color: '#666666' }}>{item.sub}</span>
                      </div>
                      <span style={{ fontSize: 12, color: '#888888' }}>&rarr;</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              paddingTop: 10,
              borderTop: '1px solid #202020',
            }}
          >
            {[
              <>
                Tap <strong style={{ color: '#ffffff' }}>Copy URL</strong> above.
              </>,
              <>
                Open <strong style={{ color: '#ffffff' }}>Connectors &rarr; Add custom connector</strong>{' '}
                and paste the URL.
              </>,
              <>
                Tap <strong style={{ color: '#ffffff' }}>Connect</strong> and sign in with Apple.
              </>,
            ].map((content, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 10,
                  fontSize: 12,
                  color: '#888888',
                }}
              >
                <span
                  style={{
                    fontVariantNumeric: 'tabular-nums',
                    fontSize: 11,
                    fontWeight: 600,
                    color: '#ffffff',
                    background: '#161616',
                    border: '1px solid #2e2e2e',
                    borderRadius: 999,
                    width: 20,
                    height: 20,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {idx + 1}
                </span>
                <span>{content}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
