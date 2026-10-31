import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { ApiError } from "@/server/utils/api-helper";
import { ulid } from "ulid";
import { StatusType, ConferenceRoomType, IConferenceRoom } from "@/server/types/conferenceroom.types";
import { logger } from "@/server/utils/logger";
import { dbConnect } from "../../utils/db-connect";
import User, { IUserDocument } from "@/server/models/user-model";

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
