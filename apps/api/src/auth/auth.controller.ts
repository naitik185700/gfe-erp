import { Body, Controller, Delete, Get, Param, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { AuthenticatedUser, CurrentUser } from '../rbac/permissions.decorator';

class LoginDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsOptional()
  @IsString()
  deviceInfo?: string;
}

class RefreshDto {
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

class UpdateProfileDto {
  @IsOptional()
  @IsString()
  mobileNumber?: string;
}

class UploadProfilePhotoDto {
  @IsString()
  imageBase64: string;
}

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(dto.email, dto.password, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      deviceInfo: dto.deviceInfo,
    });

    const secure = process.env.COOKIE_SECURE === 'true';
    res.cookie('gfe_access_token', result.accessToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      maxAge: 15 * 60_000,
    });
    res.cookie('gfe_refresh_token', result.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/api/v1/auth',
      maxAge: 7 * 24 * 60 * 60_000,
    });

    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      expiresAt: result.expiresAt,
      user: result.user,
    };
  }

  @Post('refresh')
  async refresh(@Body() dto: RefreshDto, @Req() req: Request) {
    const token = dto.refreshToken || req.cookies?.gfe_refresh_token;
    return this.authService.refresh(token || '', {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Post('logout')
  async logout(@Body() dto: RefreshDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = dto.refreshToken || req.cookies?.gfe_refresh_token;
    res.clearCookie('gfe_access_token');
    res.clearCookie('gfe_refresh_token', { path: '/api/v1/auth' });
    return this.authService.logout(token);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return user;
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('profile')
  profile(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getProfile(user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch('profile')
  updateProfile(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateProfileDto) {
    return this.authService.updateProfile(user.id, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('profile/photo')
  uploadProfilePhoto(@CurrentUser() user: AuthenticatedUser, @Body() dto: UploadProfilePhotoDto) {
    return this.authService.saveProfilePhoto(user.id, dto.imageBase64);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('profile/photo')
  async getProfilePhoto(@CurrentUser() user: AuthenticatedUser, @Res() res: Response) {
    const file = await this.authService.getProfilePhoto(user.id);
    if (!file) {
      res.status(404).json({ message: 'No profile photo uploaded' });
      return;
    }
    res.set({
      'Content-Type': file.contentType,
      'Cache-Control': 'private, no-cache',
    });
    res.send(file.buffer);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete('profile/photo')
  deleteProfilePhoto(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.deleteProfilePhoto(user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('profile/history')
  profileHistory(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getProfileHistory(user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('sessions')
  sessions(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getMySessions(user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete('sessions/:sessionId')
  revokeSession(@CurrentUser() user: AuthenticatedUser, @Param('sessionId') sessionId: string) {
    return this.authService.revokeMySession(user.id, sessionId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('revoke-all-sessions')
  revokeAll(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.revokeAllSessions(user.id);
  }
}
