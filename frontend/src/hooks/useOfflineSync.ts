import { useCallback, useEffect, useState } from 'react';
import type { ShopState } from '../../../shared/types';
import { loadOfflineQueue, syncOfflineQueueToServer } from '../lib/api';

export function useOfflineSync(
  onSynced: (state: ShopState | null, syncedCount: number) => void
) {
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [browserOffline, setBrowserOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [queuedCount, setQueuedCount] = useState(() => loadOfflineQueue().length);
  const [isSyncing, setIsSyncing] = useState(false);

  const isOffline = simulatedOffline || browserOffline;

  const refreshQueuedCount = useCallback(() => {
    setQueuedCount(loadOfflineQueue().length);
  }, []);

  useEffect(() => {
    const handleOnline = () => setBrowserOffline(false);
    const handleOffline = () => setBrowserOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const triggerSync = useCallback(async () => {
    if (isOffline) return;
    setIsSyncing(true);
    try {
      const result = await syncOfflineQueueToServer();
      setQueuedCount(loadOfflineQueue().length);
      if (result.serverReachable && result.syncedCount > 0) {
        onSynced(result.state, result.syncedCount);
      } else if (result.serverReachable && result.state) {
        onSynced(result.state, 0);
      }
    } finally {
      setIsSyncing(false);
    }
  }, [isOffline, onSynced]);

  useEffect(() => {
    if (!isOffline && queuedCount > 0) {
      void triggerSync();
    }
  }, [isOffline, queuedCount, triggerSync]);

  return {
    isOffline,
    simulatedOffline,
    setSimulatedOffline,
    queuedCount,
    isSyncing,
    refreshQueuedCount,
    triggerSync,
  };
}
