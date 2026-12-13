// ──────────────────────────────────────────────
// platform.routes.ts — /api/platform: panel del super administrador
// Todo (salvo el login) exige un token de plataforma; los de restaurante no entran.
// ──────────────────────────────────────────────
import { Router } from 'express';
import { platformController as c } from './platform.controller.js';
import { authenticatePlatform } from '../../middleware/platform-auth.js';
import { asyncHandler } from '../../lib/async-handler.js';

const router = Router();

router.post('/auth/login', asyncHandler(c.login));

router.use(authenticatePlatform);
router.get('/auth/me', asyncHandler(c.me));

router.get('/restaurants', asyncHandler(c.listRestaurants));
router.post('/restaurants', asyncHandler(c.createRestaurant));
router.patch('/restaurants/:id', asyncHandler(c.updateRestaurant));
router.post('/restaurants/:id/status', asyncHandler(c.setRestaurantStatus));

router.get('/restaurants/:id/users', asyncHandler(c.listUsers));
router.post('/restaurants/:id/users', asyncHandler(c.createUser));
router.post('/restaurants/:id/users/:userId/status', asyncHandler(c.setUserStatus));
router.post('/restaurants/:id/users/:userId/password', asyncHandler(c.setUserPassword));

export { router as platformRouter };
