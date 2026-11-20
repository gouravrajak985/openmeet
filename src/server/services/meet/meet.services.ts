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
import User from "@/server/models/user-model";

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

export const COINS_PER_MEET = 1;

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: number }).code === 11000
  );
}

/**
 * Checks the user has enough coins and deducts COINS_PER_MEET, atomically —
 * the balance check and the decrement are one findOneAndUpdate, guarded by
 * `coins >= COINS_PER_MEET` in the filter, so two concurrent charges against
 * a balance of exactly 1 coin can't both succeed and drive it negative.
 * Shared by every session-creation path (dashboard and API-key-created
 * webinars) so they're billed identically.
 */
export async function chargeOneCoin(userId: string): Promise<void> {
  const updatedUser = await User.findOneAndUpdate(
    { _id: userId, "wallet.coins": { $gte: COINS_PER_MEET } },
    { $inc: { "wallet.coins": -COINS_PER_MEET } },
    { new: true },
  );
  if (updatedUser) {
    return;
  }

  // Either the user doesn't exist, or they do but didn't have enough coins —
  // a second read only on this (already-failing) path to report which.
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError("User not found", 404);
  }
  throw new ApiError(
    `Insufficient coins. You need ${COINS_PER_MEET} coin(s) to create a session. Current balance: ${user.wallet.coins}`,
    402,
  );
}

/** Refunds a coin charged by chargeOneCoin, e.g. when room creation fails. */
export async function refundOneCoin(userId: string): Promise<void> {
  await User.findByIdAndUpdate(userId, { $inc: { "wallet.coins": COINS_PER_MEET } });
}

/**
 * Creates a meet for a dashboard user.
 * Deducts coins from user wallet.
 */
export async function createMeet({ userId }: CreateMeetOptions): Promise<CreateMeetResult> {
  await dbConnect();

  await chargeOneCoin(userId);

  // Create the meet - roomId and roomCode are the same (ULID)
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

  await chargeOneCoin(userId);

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

export interface SessionWithCreator extends IConferenceRoom {
  creator: { name: string; email: string } | null;
}

async function attachCreators(sessions: IConferenceRoom[]): Promise<SessionWithCreator[]> {
  const creatorIds = [
    ...new Set(sessions.map((s) => s.createdBy).filter((id): id is string => Boolean(id))),
  ];
  const creators =
    creatorIds.length > 0
      ? await User.find({ _id: { $in: creatorIds } })
          .select("name email")
          .lean()
      : [];
  const creatorMap = new Map(
    creators.map((c) => [String(c._id), { name: c.name, email: c.email }]),
  );
  return sessions.map((s) => ({
    ...s,
    creator: s.createdBy ? (creatorMap.get(s.createdBy) ?? null) : null,
  }));
}

/**
 * Admin-only: every session across every user, newest first, each tagged
 * with its creator. Unlike getUserSessions there's no ownership filter.
 */
export async function getAllSessions(type?: "meet" | "webinar"): Promise<SessionWithCreator[]> {
  await dbConnect();

  const filter: Record<string, unknown> = {};
  if (type === "meet") {
    filter.type = ConferenceRoomType.Meeting;
  } else if (type === "webinar") {
    filter.type = ConferenceRoomType.Webinar;
  }

  const sessions = await ConferenceRoomDao.getConferenceRooms(filter);
  return attachCreators(sessions);
}

/**
 * Finds a session by roomId/roomCode, scoped to the requesting user unless
 * they're an admin (who may look up any session). Shared by the meet
 * details, end, and per-session-recordings routes so "full control for
 * admin" is enforced in exactly one place.
 */
export async function getSessionForUser(
  userId: string,
  meetId: string,
  isAdmin: boolean,
): Promise<IConferenceRoom | null> {
  await dbConnect();
  const filter: Record<string, unknown> = { $or: [{ roomId: meetId }, { roomCode: meetId }] };
  if (!isAdmin) {
    filter.createdBy = userId;
  }
  return await ConferenceRoomDao.getConferenceRoom(filter, undefined, { withTimestamps: true });
}

export interface SessionOverviewCounts {
  liveMeetings: number;
  totalMeetings: number;
  liveWebinars: number;
  totalWebinars: number;
}

/** Admin-only overview: live + total counts, separately for meetings and webinars. */
export async function getSessionOverviewCounts(): Promise<SessionOverviewCounts> {
  await dbConnect();
  const [liveMeetings, totalMeetings, liveWebinars, totalWebinars] = await Promise.all([
    ConferenceRoomDao.countConferenceRooms({
      type: ConferenceRoomType.Meeting,
      status: StatusType.Active,
    }),
    ConferenceRoomDao.countConferenceRooms({ type: ConferenceRoomType.Meeting }),
    ConferenceRoomDao.countConferenceRooms({
      type: ConferenceRoomType.Webinar,
      status: StatusType.Active,
    }),
    ConferenceRoomDao.countConferenceRooms({ type: ConferenceRoomType.Webinar }),
  ]);
  return { liveMeetings, totalMeetings, liveWebinars, totalWebinars };
}
