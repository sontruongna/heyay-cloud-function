import admin from "firebase-admin";
import moment from "moment";
import { google } from "googleapis";
import { onCall } from "firebase-functions/v2/https";
import key from "../service-account.json";

const authClient = new google.auth.JWT({
  email: key.client_email,
  key: key.private_key,
  scopes: ["https://www.googleapis.com/auth/androidpublisher"],
});
const playDeveloperApiClient = google.androidpublisher({
  version: "v3",
  auth: authClient,
});

export const verifySubscription = onCall(
  { region: "asia-east1" },
  async (request) => {
    const {
      sku_id: skuId,
      purchase_token: purchaseToken,
      package_name: packageName,
    } = request.data;
    try {
      const subscription =
        await playDeveloperApiClient.purchases.subscriptions.get({
          packageName,
          subscriptionId: skuId,
          token: purchaseToken,
        });
      if (subscription.status === 200)
        return {
          status: 200,
          message: "Subscription verification successfuly!",
          data: subscription.data,
        };
    } catch (error) {
      console.log(error);
    }
    return {
      status: 500,
      message: "Failed to verify subscription, Try again!",
    };
  },
);

export const getTimestampServer = onCall({ region: "asia-east1" }, () =>
  Date.now(),
);

export const likeImageShare = onCall(
  { region: "asia-east1" },
  async (request) => {
    const { userId, threadId, messageId } = request.data;
    const messageDoc = admin
      .firestore()
      .collection("Threads")
      .doc(threadId)
      .collection("Messages")
      .doc(messageId);
    const userDocument = admin.firestore().collection("Users").doc(userId);
    const message = (await messageDoc.get()).data();
    await messageDoc.update({
      likesCount: (message?.likesCount ?? 0) + 1,
      updateAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    await userDocument.update({
      favoriteImages: admin.firestore.FieldValue.arrayUnion(
        `${threadId}|${messageId}`,
      ),
    });
    const shareImageDoc = admin
      .firestore()
      .collection("ShareImages")
      .doc(`${threadId}_share_${messageId}`);
    const snapshot = await shareImageDoc.get();
    if (!snapshot.exists) return;
    const imageShare = snapshot.data();
    const likeTimes = imageShare?.likeTimes as
      Record<string, number> | undefined;
    if (likeTimes?.[userId]) return;
    const oneMonthAgo = moment().subtract(1, "months");
    const recent = Object.values(imageShare?.likeTimes ?? {}).filter((item) =>
      moment(item as number).isAfter(oneMonthAgo),
    );
    await shareImageDoc.update({
      recentMonthLikes: recent.length + 1,
      [`likeTimes.${userId}`]: moment().valueOf(),
      updateAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  },
);
