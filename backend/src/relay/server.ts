import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import twilio from 'twilio';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import type { AccountStore } from '../accounts/accounts.js';
import { sessionToken } from '../accounts/auth.js';
import { config, relayUrl, spaceRelayUrl } from '../config.js';
import { callGreeting } from '../spaces/callPrompt.js';
import type { SpaceHub } from '../spaces/hub.js';
import { handleRelaySession } from './session.js';
import type { RelayDependencies } from './session.js';
import { handleSpaceCall } from './spaceSession.js';
import type { CallSetup, SpaceCall, SpaceCallDependencies } from './spaceSession.js';

const PRACTICE_PATH = /^\/api\/spaces\/([\w-]+)\/call$/;
const HOUR_MS = 60 * 60_000;
/** Practice calls use the AI, so one account can't run up the bill. */
const MAX_PRACTICE_PER_HOUR = 40;

export interface RelayServerDependencies extends RelayDependencies {
  spaceCalls: SpaceCallDependencies;
  accounts: AccountStore;
}

type Connect = (ws: WebSocket) => void;

/**
 * Live conversations, over WebSockets:
 * - /relay and /relay/space: Twilio's ConversationRelay, for circles and for spaces
 * - /api/spaces/:space/call: a practice call from the web page
 */
export function attachRelayServer(server: Server, { provider, hub, spaceCalls, accounts }: RelayServerDependencies): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const practice = new Map<string, number[]>();

  const fromTwilio: Record<string, [url: string, connect: Connect]> = {
    '/relay': [
      relayUrl(),
      (ws) => {
        handleRelaySession(ws, { provider, hub });
      },
    ],
    '/relay/space': [
      spaceRelayUrl(),
      (ws) => {
        handleSpaceCall(ws, spaceCalls, (setup) => callFrom(spaceCalls.hub, setup));
      },
    ],
  };

  /** A refusal is an HTTP status the browser or Twilio can log. */
  const choose = (req: IncomingMessage): Connect | string => {
    const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost');
    const relay = Object.hasOwn(fromTwilio, pathname) ? fromTwilio[pathname] : undefined;
    if (relay) {
      const [url, connect] = relay;
      if (isFromTwilio(req, url, pathname)) return connect;
      console.warn('Rejected ConversationRelay connection with a bad Twilio signature');
      return '403 Forbidden';
    }

    const spaceId = PRACTICE_PATH.exec(pathname)?.[1];
    if (!spaceId) return '404 Not Found';
    // Browsers send cookies to WebSockets from any page, so only our own page may connect.
    if (!isSameSite(req)) return '403 Forbidden';
    const account = accounts.bySession(sessionToken(req.headers.cookie));
    if (!account) return '401 Unauthorized';
    const space = spaceCalls.hub.get(spaceId);
    const me = space && spaceCalls.hub.memberOf(space, account.id);
    if (!space || !me) return '404 Not Found';
    const member = space.members.get(searchParams.get('as') ?? me.id);
    // In practice, the owner can call as anyone. In a live space, people speak for themselves.
    const mayPlay = member?.id === me.id || (!space.info.live && space.info.ownerId === account.id);
    if (!member || member.status === 'declined' || !mayPlay) return '403 Forbidden';

    const now = Date.now();
    const recent = (practice.get(account.id) ?? []).filter((at) => now - at < HOUR_MS);
    if (recent.length >= MAX_PRACTICE_PER_HOUR) return '429 Too Many Requests';
    practice.set(account.id, [...recent, now]);
    const callers = [{ space, member }];
    return (ws) => {
      handleSpaceCall(ws, spaceCalls, { callers, greeting: callGreeting(spaceCalls.hub, callers), about: null });
    };
  };

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const result = choose(req);
    if (typeof result === 'string') {
      socket.end(`HTTP/1.1 ${result}\r\nConnection: close\r\n\r\n`);
      return;
    }
    wss.handleUpgrade(req, socket, head, result);
  });
}

/** Who a real call is with: the person we called about a task, or whoever is calling us. */
function callFrom(hub: SpaceHub, { from, customParameters = {} }: CallSetup): SpaceCall | null {
  const { space: spaceId, task, member: memberId, greeting = '' } = customParameters;
  if (spaceId && task && memberId) {
    const space = hub.get(spaceId);
    const member = space?.members.get(memberId);
    return space && member ? { callers: [{ space, member }], greeting, about: task } : null;
  }
  const callers = hub.callers(from);
  return callers.length > 0 ? { callers, greeting, about: null } : null;
}

// Twilio signs the WebSocket handshake with X-Twilio-Signature over the URL it dialled.
function isFromTwilio(req: IncomingMessage, publicUrl: string, path: string): boolean {
  if (!config.validateTwilioSignature) return true;

  const header = req.headers['x-twilio-signature'];
  const signature = Array.isArray(header) ? (header[0] ?? '') : (header ?? '');
  const wsUrl = publicUrl + (req.url ?? '').slice(path.length);
  const httpsUrl = wsUrl.replace(/^ws/, 'http');

  return [wsUrl, httpsUrl].some((url) => twilio.validateRequest(config.twilio.authToken, signature, url, {}));
}

function isSameSite({ headers }: IncomingMessage): boolean {
  try {
    return new URL(headers.origin ?? '').host === headers.host;
  } catch {
    return false;
  }
}
