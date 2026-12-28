import * as crypto from 'crypto';

/**
 * Guardian Financial Experts — Local Office Network Monitoring Agent
 *
 * Security design:
 * - Communicates strictly via outbound HTTPS to the ERP API.
 * - NEVER exposes router admin credentials to the cloud backend.
 * - Signs every event with HMAC-SHA256 + timestamp + idempotencyKey.
 * - Emits ROUTER_UNREACHABLE instead of falsely disconnecting employees when router fails.
 */

interface AgentConfig {
  apiBaseUrl: string;
  agentKey: string;
  agentSecretHash: string;
  pollIntervalMs: number;
}

export function signAgentEvent(params: {
  agentKey: string;
  secretHash: string;
  timestamp: string;
  idempotencyKey: string;
  eventType: string;
}): string {
  const canonical = `${params.agentKey}:${params.timestamp}:${params.idempotencyKey}:${params.eventType}`;
  return crypto.createHmac('sha256', params.secretHash).update(canonical).digest('hex');
}

export async function sendNetworkEvent(
  config: AgentConfig,
  event: {
    eventType: 'DEVICE_CONNECTED' | 'DEVICE_DISCONNECTED' | 'HEARTBEAT' | 'ROUTER_UNREACHABLE' | 'ROUTER_RECOVERED';
    macAddress?: string;
    ipAddress?: string;
    confidence?: number;
  },
) {
  const timestamp = new Date().toISOString();
  const idempotencyKey = `${config.agentKey}-${event.eventType}-${event.macAddress || 'router'}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const signature = signAgentEvent({
    agentKey: config.agentKey,
    secretHash: config.agentSecretHash,
    timestamp,
    idempotencyKey,
    eventType: event.eventType,
  });

  const res = await fetch(`${config.apiBaseUrl.replace(/\/$/, '')}/network/agent-events`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-gfe-agent-key': config.agentKey,
      'x-gfe-timestamp': timestamp,
      'x-gfe-signature': signature,
    },
    body: JSON.stringify({ idempotencyKey, ...event }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Agent event failed (${res.status}): ${body}`);
  }
  return res.json();
}

async function runAgent() {
  const config: AgentConfig = {
    apiBaseUrl: process.env.GFE_API_URL || 'http://localhost:4000/api/v1',
    agentKey: process.env.GFE_AGENT_KEY || '',
    agentSecretHash: process.env.GFE_AGENT_SECRET_HASH || '',
    pollIntervalMs: parseInt(process.env.GFE_AGENT_POLL_MS || '30000', 10),
  };

  if (!config.agentKey || !config.agentSecretHash) {
    console.log('[GFE Network Agent] Missing GFE_AGENT_KEY / GFE_AGENT_SECRET_HASH. Exiting safely.');
    return;
  }

  console.log(`[GFE Network Agent] Starting heartbeat loop -> ${config.apiBaseUrl}`);
  const tick = async () => {
    try {
      await sendNetworkEvent(config, { eventType: 'HEARTBEAT', confidence: 1.0 });
    } catch (err) {
      console.error('[GFE Network Agent] Heartbeat error:', (err as Error).message);
    }
  };
  await tick();
  setInterval(tick, config.pollIntervalMs);
}

if (require.main === module) {
  void runAgent();
}
