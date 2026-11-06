import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { ApiError } from "@/server/utils/api-helper";
import { ulid } from "ulid";
import {
  StatusType,
  ConferenceRoomType,
  JoinType,
  RegistrationMethod,
  IConferenceRoom,
} from "@/server/types/conferenceroom.types";
import { logger } from "@/server/utils/logger";
import { dbConnect } from "../../utils/db-connect";
import User, { IUserDocument } from "@/server/models/user-model";

export interface CreateSessionOptions {
  userId: string;
  type: "meet" | "webinar";
  joinType?: "anonymous" | "registered";
  registrationMethod?: "google" | "phone" | "either";
}

export interface CreateSessionResult {
  sessionCode: string;
  roomId: string;
  type: ConferenceRoomType;
}

// Legacy interface for backward compatibility
export interface CreateMeetOptions {
  userId: string;
}

export interface CreateMeetResult {
  meetCode: string;
  roomId: string;
}

const COINS_PER_MEET = 1;

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: number }).code === 11000
  );
}

/**
 * Creates a meet for a dashboard user.
 * Deducts coins from user wallet.
 */
export async function createMeet({ userId }: CreateMeetOptions): Promise<CreateMeetResult> {
  await dbConnect();

  // 1. Get user and check coins
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError("User not found", 404);
  }

  if (user.wallet.coins < COINS_PER_MEET) {
    throw new ApiError(
      `Insufficient coins. You need ${COINS_PER_MEET} coin(s) to create a meet. Current balance: ${user.wallet.coins}`,
      402,
    );
  }

  // 2. Deduct coins
  const updatedUser = await User.findByIdAndUpdate(
    userId,
    { $inc: { "wallet.coins": -COINS_PER_MEET } },
    { new: true },
  );

  if (!updatedUser) {
    throw new ApiError("Failed to update user wallet", 500);
  }

  // 3. Create the meet - roomId and roomCode are the same (ULID)
  const MAX_ATTEMPTS = 5;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const roomId = ulid(); // Unique room ID = room code

    try {
      const meet = await ConferenceRoomDao.createConferenceRoom({
        roomId,
        roomCode: roomId, // Same as roomId for meet type
        status: StatusType.Scheduled,
        type: ConferenceRoomType.Meeting,
        startedAt: null,
        endedAt: null,
        passcode: null,
        isRecording: false,
        isTranscription: false,
        createdBy: userId,
      });

      if (meet) {
        return {
          meetCode: roomId, // Same as roomId
          roomId,
        };
      }

      throw new ApiError("Failed to create meet", 500);
    } catch (err) {
      if (isDuplicateKeyError(err) && attempt < MAX_ATTEMPTS) {
        logger.warn(`Meet ID collision on attempt ${attempt}, retrying`);
        continue;
      }

      // Refund coins on failure
      await User.findByIdAndUpdate(userId, { $inc: { "wallet.coins": COINS_PER_MEET } });

      throw err;
    }
  }

  // Refund coins if all attempts failed
  await User.findByIdAndUpdate(userId, { $inc: { "wallet.coins": COINS_PER_MEET } });
  throw new ApiError("Failed to create meet after multiple attempts", 500);
}

/**
 * Get user's meets
 */
export async function getUserMeets(userId: string): Promise<IConferenceRoom[]> {
  await dbConnect();
  const meets = await ConferenceRoomDao.getConferenceRooms({
    createdBy: userId,
    type: ConferenceRoomType.Meeting,
  });
  return meets;
}

/**
 * Creates a session (meet or webinar) for a dashboard user.
 * Deducts coins from user wallet.
 */
export async function createSession({
  userId,
  type,
  joinType,
  registrationMethod,
}: CreateSessionOptions): Promise<CreateSessionResult> {
  await dbConnect();

  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError("User not found", 404);
  }

  if (user.wallet.coins < COINS_PER_MEET) {
    throw new ApiError(
      `Insufficient coins. You need ${COINS_PER_MEET} coin(s) to create a session. Current balance: ${user.wallet.coins}`,
      402,
    );
  }

  const updatedUser = await User.findByIdAndUpdate(
    userId,
    { $inc: { "wallet.coins": -COINS_PER_MEET } },
    { new: true },
  );

  if (!updatedUser) {
    throw new ApiError("Failed to update user wallet", 500);
  }

  const conferenceType =
    type === "webinar" ? ConferenceRoomType.Webinar : ConferenceRoomType.Meeting;
  const sessionJoinType =
    joinType === "anonymous"
      ? JoinType.Anonymous
      : joinType === "registered"
        ? JoinType.Registered
        : null;

  // registrationMethod only applies to webinars with registered joinType
  let sessionRegistrationMethod: RegistrationMethod | null = null;
  if (
    conferenceType === ConferenceRoomType.Webinar &&
    sessionJoinType === JoinType.Registered &&
    registrationMethod
  ) {
    sessionRegistrationMethod =
      registrationMethod === "google"
        ? RegistrationMethod.Google
        : registrationMethod === "phone"
          ? RegistrationMethod.Phone
          : registrationMethod === "either"
            ? RegistrationMethod.Either
            : null;
  }

  const MAX_ATTEMPTS = 5;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const roomId = ulid();

    try {
      const session = await ConferenceRoomDao.createConferenceRoom({
        roomId,
        roomCode: roomId,
        status: StatusType.Scheduled,
        type: conferenceType,
        joinType: sessionJoinType,
        registrationMethod: sessionRegistrationMethod,
        startedAt: null,
        endedAt: null,
        passcode: null,
        isRecording: false,
        isTranscription: false,
        createdBy: userId,
      });

      if (session) {
        return {
          sessionCode: roomId,
          roomId,
          type: conferenceType,
        };
      }

      throw new ApiError("Failed to create session", 500);
    } catch (err) {
      if (isDuplicateKeyError(err) && attempt < MAX_ATTEMPTS) {
        logger.warn(`Session ID collision on attempt ${attempt}, retrying`);
        continue;
      }

      await User.findByIdAndUpdate(userId, { $inc: { "wallet.coins": COINS_PER_MEET } });
      throw err;
    }
  }

  await User.findByIdAndUpdate(userId, { $inc: { "wallet.coins": COINS_PER_MEET } });
  throw new ApiError("Failed to create session after multiple attempts", 500);
}

/**
 * Get user's sessions (both meets and webinars)
 */
export async function getUserSessions(
  userId: string,
  type?: "meet" | "webinar",
): Promise<IConferenceRoom[]> {
  await dbConnect();

  const filter: Record<string, unknown> = { createdBy: userId };
  if (type === "meet") {
    filter.type = ConferenceRoomType.Meeting;
  } else if (type === "webinar") {
    filter.type = ConferenceRoomType.Webinar;
  }

  const sessions = await ConferenceRoomDao.getConferenceRooms(filter);
  return sessions;
}
