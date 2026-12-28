'use client'

export default function ContentShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="main-content" style={{ flex: 1, minWidth: 0, minHeight: '100vh', overflowX: 'hidden', background: 'var(--th-bg)', zoom: 1.07 }}>
      {children}
    </main>
  )
}
