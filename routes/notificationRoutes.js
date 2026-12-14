const express = require("express");
const auth = require("../middleware/auth");
const controller = require("../controllers/notificationController");

const router = express.Router();
router.use(auth);
router.get("/", controller.listNotifications);
router.get("/unread-count", controller.getUnreadCount);
router.patch("/read-all", controller.markAllRead);
router.patch("/:notificationId/read", controller.markRead);
router.delete("/:notificationId", controller.deleteNotification);

module.exports = router;
