import { Body, Controller, Get, Param, Post, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ArrayMinSize, IsArray, IsIn, IsOptional, IsString } from 'class-validator';
import { Response } from 'express';
import { ChatService } from './chat.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthenticatedUser, CurrentUser } from '../rbac/permissions.decorator';

class SendRequestDto {
  @IsString()
  recipientUserId: string;

  @IsOptional()
  @IsString()
  initialMessage?: string;
}

class CreateGroupDto {
  @IsString()
  groupName: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  memberUserIds: string[];
}

class RespondRequestDto {
  @IsIn(['APPROVED', 'REJECTED'])
  decision: 'APPROVED' | 'REJECTED';
}

class SendMessageDto {
  @IsString()
  content: string;
}

@ApiTags('Employee Messaging')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('chat')
export class ChatController {
  constructor(private readonly service: ChatService) {}

  @Get('directory')
  directory(@CurrentUser() user: AuthenticatedUser) {
    return this.service.getDirectory(user);
  }

  @Get('colleagues/:userId')
  colleagueProfile(@Param('userId') userId: string) {
    return this.service.getColleagueProfile(userId);
  }

  @Get('colleagues/:userId/photo')
  async colleaguePhoto(@Param('userId') userId: string, @Res() res: Response) {
    const file = await this.service.getColleaguePhoto(userId);
    if (!file) {
      res.status(404).json({ message: 'No profile photo' });
      return;
    }
    res.set({ 'Content-Type': file.contentType, 'Cache-Control': 'private, max-age=300' });
    res.send(file.buffer);
  }

  @Get('threads')
  myThreads(@CurrentUser() user: AuthenticatedUser) {
    return this.service.listMyThreads(user);
  }

  @Post('groups')
  createGroup(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateGroupDto) {
    return this.service.createGroup(user, dto);
  }

  @Post('requests')
  sendRequest(@CurrentUser() user: AuthenticatedUser, @Body() dto: SendRequestDto) {
    return this.service.sendRequest(user, dto);
  }

  @Post('requests/:threadId/respond')
  respond(
    @CurrentUser() user: AuthenticatedUser,
    @Param('threadId') threadId: string,
    @Body() dto: RespondRequestDto,
  ) {
    return this.service.respondToRequest(user, threadId, dto.decision);
  }

  @Get('threads/:threadId/messages')
  getMessages(@CurrentUser() user: AuthenticatedUser, @Param('threadId') threadId: string) {
    return this.service.getMessages(user, threadId);
  }

  @Post('threads/:threadId/messages')
  sendMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('threadId') threadId: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.service.sendMessage(user, threadId, dto.content);
  }

  @Get('monitor')
  monitor(@CurrentUser() user: AuthenticatedUser) {
    return this.service.monitorAllThreads(user);
  }
}
