import { Router } from 'express';
import { DecideController } from '../controllers/decide.controller.js';

export function createDecideRouter(controller: DecideController): Router {
  const router = Router();
  router.post('/decide', controller.handleDecide);
  return router;
}
