import { Body, Controller, Get, Headers, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { NetworkEventType } from '@prisma/client';
import { IsArray, IsBoolean, IsEnum, IsNumber, IsObject, IsOptional, IsString } from 'class-validator';
import { NetworkService } from './network.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class UpdateNetworkIpsDto {
  @IsArray() allowedPublicIps: string[];
}

class UpdateGeofenceDto {
  @IsNumber() latitude: number;
  @IsNumber() longitude: number;
  @IsNumber() geofenceRadiusMeters: number;
  @IsBoolean() requireGeofence: boolean;
}

class RegisterAgentDto {
  @IsString() officeId: string;
  @IsOptional() @IsString() officeNetworkId?: string;
  @IsString() name: string;
}

class IngestNetworkEventDto {
  @IsString() idempotencyKey: string;
  @IsEnum(NetworkEventType) eventType: NetworkEventType;
  @IsOptional() @IsString() macAddress?: string;
  @IsOptional() @IsString() ipAddress?: string;
  @IsOptional() @IsNumber() confidence?: number;
  @IsOptional() @IsObject() rawPayload?: Record<string, unknown>;
}

@ApiTags('Smart Office Network')
@Controller('network')
export class NetworkController {
  constructor(private readonly service: NetworkService) {}

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('network.read')
  @Get('offices')
  listNetworks() {
    return this.service.listNetworks();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('network.manage')
  @Patch('offices/:id/ips')
  updateIps(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateNetworkIpsDto,
  ) {
    return this.service.updateNetworkIps(user.id, id, dto.allowedPublicIps);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('network.manage')
  @Patch('offices/:id/geofence')
  updateGeofence(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateGeofenceDto,
  ) {
    return this.service.updateOfficeGeofence(user.id, id, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('network.manage')
  @Post('agents')
  registerAgent(@CurrentUser() user: AuthenticatedUser, @Body() dto: RegisterAgentDto) {
    return this.service.registerAgent(user.id, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('network.read')
  @Get('agents')
  listAgents() {
    return this.service.listAgents();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('network.read')
  @Get('events')
  recentEvents(@Query('limit') limit?: string) {
    return this.service.recentEvents(limit ? parseInt(limit, 10) : 50);
  }

  // Authenticated outbound-HTTPS endpoint for local network monitoring agent
  @Post('agent-events')
  ingestAgentEvent(
    @Headers('x-gfe-agent-key') agentKey: string,
    @Headers('x-gfe-timestamp') timestamp: string,
    @Headers('x-gfe-signature') signature: string,
    @Body() dto: IngestNetworkEventDto,
  ) {
    return this.service.ingestEvent({
      agentKey: agentKey || '',
      timestamp: timestamp || '',
      signature: signature || '',
      ...dto,
    });
  }
}
