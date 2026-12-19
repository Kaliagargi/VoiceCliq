import { Router } from "express";
import {
  askTutor,
  deleteConversationHandler,
  getConversation,
  listConversations,
} from "../controllers/tutor.controller";
import { authenticate } from "../middleware/authenticate";
import { validateRequest } from "../middleware/validateRequest";
import {
  conversationIdParamSchema,
  listConversationsQuerySchema,
  tutorAskSchema,
} from "../validators/tutor.validator";

const router = Router();

router.use(authenticate);

router.post("/ask", validateRequest({ body: tutorAskSchema }), askTutor);
router.get("/conversations", validateRequest({ query: listConversationsQuerySchema }), listConversations);
router.get(
  "/conversations/:conversationId",
  validateRequest({ params: conversationIdParamSchema }),
  getConversation
);
router.delete(
  "/conversations/:conversationId",
  validateRequest({ params: conversationIdParamSchema }),
  deleteConversationHandler
);

export default router;
