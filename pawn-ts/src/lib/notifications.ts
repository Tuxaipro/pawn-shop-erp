// Messaging moved to src/modules/notifications (WhatsApp via Meta Cloud API).
export {
  processPendingNotifications,
  queueMessage,
} from '../modules/notifications/notification.service.js';
export { notifyLoanEvent } from '../modules/notifications/notification-events.js';
