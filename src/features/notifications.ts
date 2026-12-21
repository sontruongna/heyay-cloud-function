import admin from "firebase-admin";
import { onCall } from "firebase-functions/v2/https";
import { onDocumentCreated } from "firebase-functions/v2/firestore";

export const subscribeTokensToTopic = onCall(
  { region: "asia-east1" },
  (request) =>
    admin.messaging().subscribeToTopic(request.data.tokens, request.data.topic),
);
export const unsubscribeTokensFromTopic = onCall(
  { region: "asia-east1" },
  (request) =>
    admin
      .messaging()
      .unsubscribeFromTopic(request.data.tokens, request.data.topic),
);

export const messagePushNotification = onDocumentCreated(
  { region: "asia-east1", document: "Threads/{threadId}/Messages/{messageId}" },
  async (event) => {
    const change = event.data;
    if (!change) return null;
    try {
      const threadDoc = await admin
        .firestore()
        .collection("Threads")
        .doc(event.params.threadId)
        .get();
      const threadData = threadDoc.data() as any;
      const messageData = change.data();
      const thread = withDocumentData(threadData, threadDoc);
      const message = withDocumentData(messageData, change);
      const uids = thread.uids?.filter(
        (item: any) =>
          item !== message.createBy && !thread.offNotiUids?.includes(item),
      );
      if (
        thread.delete ||
        message.createBy === "system" ||
        message.offNoti ||
        threadDoc.id.includes("_art") ||
        !uids?.length
      )
        return null;
      const tokens = await getUserTokens(uids);
      const title = thread.name;
      const body = `${message.name}: ${message.message}`;
      return pushNotification(
        tokens,
        title,
        body,
        {
          type: "1",
          referenceId: event.params.threadId,
          createBy: message.createBy,
          title,
          body,
          eData: JSON.stringify({ message, thread }),
          image: message.photo ?? "",
        },
        message.photo,
      );
    } catch {
      return null;
    }
  },
);

export const commentPushNotification = onDocumentCreated(
  {
    region: "asia-east1",
    document: "Threads/{threadId}/Messages/{messageId}/Comments/{commentId}",
  },
  async (event) => {
    const change = event.data;
    if (!change) return null;
    try {
      const messageDoc = await admin
        .firestore()
        .collection("Threads")
        .doc(event.params.threadId)
        .collection("Messages")
        .doc(event.params.messageId)
        .get();
      const message = withDocumentData(messageDoc.data(), messageDoc);
      const comment = withDocumentData(change.data(), change);
      let uids = message.commentUids as string[] | undefined;
      if (!uids?.includes(message.createBy))
        uids = [...(uids ?? []), message.createBy];
      uids = uids?.filter(
        (item: any) =>
          item !== comment.createBy && !message.offNotiUids?.includes(item),
      );
      if (!uids?.length || !message.isShared) return null;
      const tokens = await getUserTokens(uids);
      const title = "Image";
      const body = `${comment.name}: ${comment.message}`;
      return pushNotification(
        tokens,
        title,
        body,
        {
          type: "3",
          referenceId: message.id,
          createBy: comment.createBy,
          title,
          body,
          eData: JSON.stringify(message),
          image: comment.photo ?? "",
        },
        comment.photo,
      );
    } catch {
      return null;
    }
  },
);

export const friendPushNotification = onDocumentCreated(
  {
    region: "asia-east1",
    document: "Users/{userId}/Notifications/{notificationId}",
  },
  async (event) => {
    const change = event.data;
    if (!change) return null;
    const user = await admin
      .firestore()
      .collection("Users")
      .doc(event.params.userId)
      .get();
    const tokens = Object.values(
      (user.data()?.fcmDeviceTokens as Record<string, string> | undefined) ??
        {},
    );
    const data = change.data();
    return pushNotification(
      tokens,
      data.title,
      data.body,
      {
        ...data,
        id: change.id,
        createAt: data?.createAt?.toMillis()?.toString(),
        updateAt: data?.updateAt?.toMillis()?.toString(),
      },
      data.image,
    );
  },
);

function withDocumentData(data: any, doc: any) {
  return {
    ...data,
    createAt: data?.createAt?.toMillis(),
    updateAt: data?.updateAt?.toMillis(),
    id: doc.id,
    parentId: doc.ref.parent?.parent?.id,
    refPath: doc.ref.path,
    grandparentId: doc.ref.parent?.parent?.parent?.parent?.id,
  };
}
async function getUserTokens(uids: string[]) {
  const snapshot = await admin
    .firestore()
    .collection("Users")
    .where(admin.firestore.FieldPath.documentId(), "in", uids)
    .get();
  return snapshot.docs.flatMap((doc) =>
    Object.values(
      (doc.data().fcmDeviceTokens as Record<string, string> | undefined) ?? {},
    ).filter(Boolean),
  );
}
function pushNotification(
  tokens: string[],
  title: string,
  body: string,
  data?: any,
  photo?: string,
) {
  return admin
    .messaging()
    .sendEachForMulticast({
      tokens,
      data,
      android: { priority: "high", notification: {} },
      apns: {
        payload: {
          aps: {
            "mutable-content": 1,
            "content-available": 1,
            alert: { title, body },
            sound: "default",
          },
        },
        headers: { "apns-priority": "10" },
        fcmOptions: { imageUrl: photo },
      },
    });
}
