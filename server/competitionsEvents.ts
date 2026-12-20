import { EventEmitter } from 'node:events';
import type { Response } from 'express';

export interface CompetitionsSyncPayload {
  version: number;
  updatedAt: string;
}

const emitter = new EventEmitter();
emitter.setMaxListeners(200);

let currentVersion = 1;
let currentUpdatedAt = new Date().toISOString();

export function getCompetitionsSyncState(): CompetitionsSyncPayload {
  return {
    version: currentVersion,
    updatedAt: currentUpdatedAt,
  };
}

export function broadcastCompetitionsUpdate(): CompetitionsSyncPayload {
  currentVersion += 1;
  currentUpdatedAt = new Date().toISOString();
  const payload: CompetitionsSyncPayload = {
    version: currentVersion,
    updatedAt: currentUpdatedAt,
  };
  emitter.emit('sync', payload);
  return payload;
}

/**
 * Registers an SSE client connection receiving lightweight sync version ticks.
 * Sends no private competition answers, unpublished drafts, or personal info.
 */
export function attachCompetitionsSseClient(res: Response): () => void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (eventName: string, data: unknown) => {
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      // client disconnected
    }
  };

  sendEvent('sync', getCompetitionsSyncState());

  const onSync = (payload: CompetitionsSyncPayload) => {
    sendEvent('sync', payload);
  };

  emitter.on('sync', onSync);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      // client disconnected
    }
  }, 25000);

  return () => {
    clearInterval(heartbeat);
    emitter.off('sync', onSync);
  };
}
