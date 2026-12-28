import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

/**
 * Real-time Socket.IO gateway for live attendance, breaks, WFH, and network status.
 * IMPORTANT: PostgreSQL is ALWAYS the single source of truth; Socket.IO only broadcasts committed events.
 */
@WebSocketGateway({
  cors: {
    origin: process.env.CORS_ORIGINS?.split(',') || ['http://localhost:3000'],
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  handleConnection(_client: Socket) {
    // Clients sync full authoritative state from REST API on connect/reconnect.
  }

  handleDisconnect(_client: Socket) {
    // No authoritative state kept in socket memory.
  }

  broadcast(event: string, payload: unknown) {
    if (this.server) {
      this.server.emit(event, { event, payload, emittedAt: new Date().toISOString() });
    }
  }
}
