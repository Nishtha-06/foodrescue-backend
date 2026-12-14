const mongoose = require("mongoose");
const Notification = require("../models/Notification");

const getPagination = (query) => ({
  page: Math.max(1, Number.parseInt(query.page, 10) || 1),
  limit: Math.min(50, Math.max(1, Number.parseInt(query.limit, 10) || 20)),
});

const listNotifications = async (req, res) => {
  try {
    const { page, limit } = getPagination(req.query);
    const filter = { recipient: req.user.id };
    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(filter).populate("relatedReservation", "_id status").populate("relatedListing", "_id title").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      Notification.countDocuments(filter),
      Notification.countDocuments({ ...filter, isRead: false }),
    ]);
    return res.status(200).json({ success: true, notifications, unreadCount, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("List notifications error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load notifications." });
  }
};

const getUnreadCount = async (req, res) => {
  try {
    const count = await Notification.countDocuments({ recipient: req.user.id, isRead: false });
    return res.status(200).json({ success: true, unreadCount: count });
  } catch (error) {
    console.error("Count notifications error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load unread notification count." });
  }
};

const markRead = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.notificationId)) return res.status(400).json({ success: false, message: "Invalid notification ID." });
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.notificationId, recipient: req.user.id },
      { $set: { isRead: true } },
      { returnDocument: 'after' }
    );
    if (!notification) return res.status(404).json({ success: false, message: "Notification not found." });
    return res.status(200).json({ success: true, notification });
  } catch (error) {
    console.error("Mark notification read error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to update notification." });
  }
};

const markAllRead = async (req, res) => {
  try {
    const result = await Notification.updateMany({ recipient: req.user.id, isRead: false }, { $set: { isRead: true } });
    return res.status(200).json({ success: true, updatedCount: result.modifiedCount });
  } catch (error) {
    console.error("Mark all notifications read error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to update notifications." });
  }
};

const deleteNotification = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.notificationId)) return res.status(400).json({ success: false, message: "Invalid notification ID." });
    const notification = await Notification.findOneAndDelete({ _id: req.params.notificationId, recipient: req.user.id });
    if (!notification) return res.status(404).json({ success: false, message: "Notification not found." });
    return res.status(200).json({ success: true, message: "Notification deleted." });
  } catch (error) {
    console.error("Delete notification error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to delete notification." });
  }
};

module.exports = { listNotifications, getUnreadCount, markRead, markAllRead, deleteNotification };
