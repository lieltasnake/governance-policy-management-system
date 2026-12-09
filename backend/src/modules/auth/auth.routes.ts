import { Router } from 'express';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthRepository } from './auth.repository';
import { PrismaClient } from '@prisma/client';
import { validate } from '../../common/middleware/validate';
import { authenticate } from '../../common/middleware/authenticate';
import { loginSchema } from './dtos/login.dto';
import { refreshSchema } from './dtos/refresh.dto';
import { changePasswordSchema } from './dtos/changePassword.dto';

const prisma = new PrismaClient();
const authRepository = new AuthRepository(prisma);
const authService = new AuthService(prisma, authRepository);
const authController = new AuthController(authService);

export const authRouter = Router();

authRouter.post('/login', validate(loginSchema), authController.login);
authRouter.post('/refresh', validate(refreshSchema), authController.refresh);
authRouter.post('/logout', validate(refreshSchema), authController.logout);
authRouter.get('/me', authenticate, authController.me);
authRouter.patch('/change-password', authenticate, validate(changePasswordSchema), authController.changePassword);

export { authService, authRepository };