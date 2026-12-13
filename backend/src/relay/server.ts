import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import twilio from 'twilio';
import { WebSocketServer } from 'ws';
import type { AiProvider } from '../ai/providers/types.js';
import { config, relayUrl } from '../config.js';
import { handleRelaySession } from './session.js';

const RELAY_PATH = '/relay';

/** Accepts ConversationRelay WebSocket connections on /relay. */
export function attachRelayServer(server: Server, provider: AiProvider): void {
  const wss = new WebSocketServer({ noServer: true });
  wss.on('connection', (ws) => {
    handleRelaySession(ws, provider);
  });

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (path !== RELAY_PATH) {
      socket.destroy();
      return;
    }

    if (!isFromTwilio(req)) {
      console.warn('Rejected ConversationRelay connection with a bad Twilio signature');
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });
}

// Twilio signs the WebSocket handshake with X-Twilio-Signature over the URL it dialled.
function isFromTwilio(req: IncomingMessage): boolean {
  if (!config.validateTwilioSignature || !config.publicUrl) return true;

  const header = req.headers['x-twilio-signature'];
  const signature = Array.isArray(header) ? (header[0] ?? '') : (header ?? '');
  const query = (req.url ?? '').slice(RELAY_PATH.length);
  const wsUrl = relayUrl() + query;
  const httpsUrl = wsUrl.replace(/^ws/, 'http');

  return [wsUrl, httpsUrl].some((url) => twilio.validateRequest(config.twilio.authToken, signature, url, {}));
}
