import admin from "firebase-admin";
import { setGlobalOptions } from "firebase-functions/v2";

import { streamGenerateContent } from "./features/ai";
import { generateImage, generateImageV2 } from "./features/images";
import { streamSpeech, streamSpeechV2 } from "./features/speech";
import {
  commentPushNotification,
  friendPushNotification,
  messagePushNotification,
  subscribeTokensToTopic,
  unsubscribeTokensFromTopic,
} from "./features/notifications";
import {
  getTimestampServer,
  likeImageShare,
  verifySubscription,
} from "./features/account";
import { createVoiceSession } from "./features/voice";

admin.initializeApp();
setGlobalOptions({ region: "asia-east1" });

export {
  streamGenerateContent,
  generateImage,
  generateImageV2,
  streamSpeech,
  streamSpeechV2,
  subscribeTokensToTopic,
  unsubscribeTokensFromTopic,
  messagePushNotification,
  commentPushNotification,
  friendPushNotification,
  verifySubscription,
  getTimestampServer,
  likeImageShare,
  createVoiceSession,
};
