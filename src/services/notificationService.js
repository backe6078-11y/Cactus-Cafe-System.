import {
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";

const createNotificationData = ({
  userId,
  type,
  itemId,
  title,
  message,
}) => ({
  userId,
  type,
  itemId,
  title,
  message,
  isRead: false,
  createdAt: serverTimestamp(),
});

export async function createCustomerNotification({
  database,
  userId,
  type,
  itemId,
  title,
  message,
}) {
  if (!database) throw new Error("A Firestore database instance is required.");
  if (typeof userId !== "string" || !userId.trim()) {
    throw new Error("A customer user ID is required for a notification.");
  }
  if (!["order", "reservation"].includes(type)) {
    throw new Error("Notification type must be order or reservation.");
  }
  if (typeof itemId !== "string" || !itemId.trim()) {
    throw new Error("A notification item ID is required.");
  }
  if (typeof title !== "string" || !title.trim()) {
    throw new Error("A notification title is required.");
  }
  if (typeof message !== "string" || !message.trim()) {
    throw new Error("A notification message is required.");
  }

  const notificationRef = doc(collection(database, "notifications"));
  const batch = writeBatch(database);
  batch.set(
    notificationRef,
    createNotificationData({ userId, type, itemId, title, message }),
  );
  await batch.commit();
  return notificationRef.id;
}

export async function markCustomerNotificationsAsRead({
  database,
  userId,
  types,
}) {
  if (!database) throw new Error("A Firestore database instance is required.");
  if (typeof userId !== "string" || !userId.trim()) {
    throw new Error("A customer user ID is required to mark notifications read.");
  }
  if (
    !Array.isArray(types)
    || types.length === 0
    || types.some((type) => typeof type !== "string" || !type.trim())
  ) {
    throw new Error("At least one notification type is required.");
  }

  const notificationTypes = [...new Set(
    types.map((type) => type.trim().toLowerCase()),
  )];
  const snapshots = await Promise.all(
    notificationTypes.map((type) => getDocs(query(
      collection(database, "notifications"),
      where("userId", "==", userId),
      where("type", "==", type),
      where("isRead", "==", false),
    ))),
  );
  const unreadNotifications = snapshots.flatMap((snapshot) => snapshot.docs);

  for (let offset = 0; offset < unreadNotifications.length; offset += 500) {
    const batch = writeBatch(database);
    unreadNotifications
      .slice(offset, offset + 500)
      .forEach((notification) => {
        batch.update(notification.ref, { isRead: true });
      });
    await batch.commit();
  }
}

export async function updateStatusWithNotification({
  database,
  collectionName,
  itemId,
  userIdField,
  type,
  newStatus,
  initializeDeliveryClaimQueue = false,
  getAdditionalUpdateFields = () => ({}),
  title,
  message,
}) {
  if (!database) throw new Error("A Firestore database instance is required.");
  if (!["orders", "reservations"].includes(collectionName)) {
    throw new Error("Unsupported notification item collection.");
  }
  if (!["customerId", "userId"].includes(userIdField)) {
    throw new Error("Unsupported notification owner field.");
  }
  if (!["order", "reservation"].includes(type)) {
    throw new Error("Notification type must be order or reservation.");
  }
  if (typeof initializeDeliveryClaimQueue !== "boolean") {
    throw new Error("Delivery claim queue initialization must be a boolean.");
  }
  if (typeof getAdditionalUpdateFields !== "function") {
    throw new Error("Additional update fields must be provided as a function.");
  }
  if (
    initializeDeliveryClaimQueue
    && (collectionName !== "orders" || newStatus !== "Ready")
  ) {
    throw new Error("Only Ready delivery orders can initialize the rider claim queue.");
  }

  const itemRef = doc(database, collectionName, itemId);
  const notificationRef = doc(collection(database, "notifications"));

  return runTransaction(database, async (transaction) => {
    const itemSnapshot = await transaction.get(itemRef);
    if (!itemSnapshot.exists()) {
      throw new Error(`The ${type} no longer exists.`);
    }

    const item = itemSnapshot.data();
    const previousStatus = item.status || "Pending";
    const additionalUpdateFields = getAdditionalUpdateFields(item, newStatus);
    if (
      !additionalUpdateFields
      || typeof additionalUpdateFields !== "object"
      || Array.isArray(additionalUpdateFields)
      || Object.hasOwn(additionalUpdateFields, "status")
      || Object.hasOwn(additionalUpdateFields, "assignedRiderId")
    ) {
      throw new Error("Additional update fields are invalid.");
    }

    const paymentStatusUpdated =
      additionalUpdateFields.paymentStatus === "paid";
    const statusChanged = previousStatus !== newStatus;
    if (!statusChanged && Object.keys(additionalUpdateFields).length === 0) {
      return {
        changed: false,
        previousStatus,
        paymentStatusUpdated: false,
      };
    }
    if (
      initializeDeliveryClaimQueue
      && (
        (item.orderType !== "delivery" && item.fulfillmentType !== "delivery")
        || Object.hasOwn(item, "assignedRiderId")
      )
    ) {
      throw new Error("This order is not eligible for rider claim queue initialization.");
    }

    transaction.update(itemRef, {
      ...(initializeDeliveryClaimQueue ? { assignedRiderId: null } : {}),
      ...additionalUpdateFields,
      ...(statusChanged ? { status: newStatus } : {}),
    });

    if (!statusChanged) {
      return {
        changed: false,
        previousStatus,
        paymentStatusUpdated,
        notificationCreated: false,
      };
    }

    const userId = item[userIdField];
    if (typeof userId !== "string" || !userId.trim()) {
      return {
        changed: true,
        previousStatus,
        paymentStatusUpdated,
        notificationCreated: false,
      };
    }

    transaction.set(
      notificationRef,
      createNotificationData({
        userId,
        type,
        itemId,
        title,
        message: message(newStatus),
      }),
    );

    return {
      changed: true,
      previousStatus,
      paymentStatusUpdated,
      notificationCreated: true,
    };
  });
}
