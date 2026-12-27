import express from "express";
import { verifyAdmin, verifyToken } from "../middlewares/auth.middleware.js";
import {
  listDocuments, getDocument, saveDocument, deleteDocument,
  listMemories, saveMemory, deleteMemory,
} from "../services/qqLibrary.service.js";

const router = express.Router();
const handle = fn => async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json(await fn(req));
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });
    console.error("[qq.library]", error.code);
    res.status(500).json({ message: "Không truy cập được thư viện QQ. Vui lòng thử lại." });
  }
};

router.use(verifyToken);
router.get("/documents", verifyAdmin, handle(listDocuments));
router.get("/documents/:id", verifyAdmin, handle(req => getDocument(req.params.id)));
router.post("/documents", verifyAdmin, handle(req => saveDocument(req.body)));
router.put("/documents/:id", verifyAdmin, handle(req => saveDocument(req.body, req.params.id)));
router.delete("/documents/:id", verifyAdmin, handle(req => deleteDocument(req.params.id)));
router.get("/memories", handle(req => listMemories(req.user.user_id)));
router.post("/memories", handle(req => saveMemory(req.user.user_id, req.body?.content)));
router.delete("/memories/:id", handle(req => deleteMemory(req.user.user_id, req.params.id)));

export default router;
