import { useEffect, useRef } from 'react';
import { competitionsApi, isUsingLocalCompetitionsFallback } from '../utils/competitionsApi';
import { pingCompetitionsSheets } from '../utils/competitionsSheetsSync';
import { forceRefreshCompetitionsFromSheets } from '../utils/competitionsLocalFallback';

/**
 * Keeps every connected participant & admin screen synchronized in real time
 * using Server-Sent Events (`/api/competitions/events`) on Express, or
 * lightweight Google Sheets `comp_ping` polling on static GitHub Pages.
 */
export function useCompetitionsSync(
  enabled: boolean,
  onSync: (version: number) => void
): void {
  const lastVersionRef = useRef<number | null>(null);
  const lastSheetsTsRef = useRef<string>('');
  const sheetsTickRef = useRef<number>(0);
  const onSyncRef = useRef(onSync);
  onSyncRef.current = onSync;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    if (isUsingLocalCompetitionsFallback()) {
      let closedLocal = false;
      const pollSheets = async () => {
        if (closedLocal || document.visibilityState !== 'visible') return;
        const ping = await pingCompetitionsSheets();
        if (closedLocal || !ping || !ping.supported || !ping.lastUpdated) return;
        if (!lastSheetsTsRef.current) {
          lastSheetsTsRef.current = ping.lastUpdated;
          return;
        }
        if (ping.lastUpdated !== lastSheetsTsRef.current) {
          lastSheetsTsRef.current = ping.lastUpdated;
          await forceRefreshCompetitionsFromSheets();
          sheetsTickRef.current += 1;
          onSyncRef.current(sheetsTickRef.current);
        }
      };
      void pollSheets();
      const onVis = () => {
        if (document.visibilityState === 'visible') void pollSheets();
      };
      const onFocusLocal = () => void pollSheets();
      document.addEventListener('visibilitychange', onVis);
      window.addEventListener('focus', onFocusLocal);
      window.addEventListener('online', onFocusLocal);
      const timer = window.setInterval(() => void pollSheets(), 10000);
      return () => {
        closedLocal = true;
        window.clearInterval(timer);
        document.removeEventListener('visibilitychange', onVis);
        window.removeEventListener('focus', onFocusLocal);
        window.removeEventListener('online', onFocusLocal);
      };
    }

    let closed = false;
    let sseConnected = false;
    let es: EventSource | null = null;

    const handleVersion = (nextVersion: number) => {
      if (closed || !Number.isFinite(nextVersion)) return;
      if (lastVersionRef.current === null) {
        lastVersionRef.current = nextVersion;
        return;
      }
      if (nextVersion !== lastVersionRef.current) {
        lastVersionRef.current = nextVersion;
        onSyncRef.current(nextVersion);
      }
    };

    const pollVersion = async () => {
      if (closed || isUsingLocalCompetitionsFallback()) {
        es?.close();
        es = null;
        return;
      }
      try {
        const res = await competitionsApi.getVersion();
        if (isUsingLocalCompetitionsFallback()) {
          es?.close();
          es = null;
          return;
        }
        handleVersion(res.version);
      } catch {
        // ignore transient network errors
      }
    };

    // Initial baseline version
    pollVersion();

    // Primary real-time channel: SSE push from server on every DB mutation
    try {
      es = new EventSource('/api/competitions/events', { withCredentials: true });
      es.addEventListener('sync', (evt: MessageEvent) => {
        sseConnected = true;
        try {
          const data = JSON.parse(String(evt.data || '{}')) as { version?: number };
          if (typeof data.version === 'number') {
            handleVersion(data.version);
          }
        } catch {
          // ignore malformed payload
        }
      });
      es.onerror = () => {
        sseConnected = false;
        if (isUsingLocalCompetitionsFallback()) {
          es?.close();
          es = null;
        }
      };
    } catch {
      sseConnected = false;
    }

    // Fallback version check when returning to tab or when SSE drops
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        pollVersion();
      }
    };
    const onFocus = () => pollVersion();
    const onOnline = () => pollVersion();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);

    // Gentle backup interval only when SSE isn't actively open
    const interval = window.setInterval(() => {
      if (isUsingLocalCompetitionsFallback()) {
        window.clearInterval(interval);
        es?.close();
        es = null;
        return;
      }
      if (!sseConnected && document.visibilityState === 'visible') {
        pollVersion();
      }
    }, 8000);

    return () => {
      closed = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      es?.close();
    };
  }, [enabled]);
}
