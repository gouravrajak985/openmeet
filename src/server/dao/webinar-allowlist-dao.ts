import { dbConnect } from "@/server/utils/db-connect";
import WebinarAllowlist, {
  AllowlistType,
  IWebinarAllowlistDocument,
} from "@/server/models/webinar-allowlist";

export interface IAllowlistStats {
  emails: number;
  phones: number;
}

export class WebinarAllowlistDao {
  /**
   * Check if a value is in the allowlist for a webinar.
   */
  static async isAllowed(webinarId: string, type: AllowlistType, value: string): Promise<boolean> {
    await dbConnect();
    const entry = await WebinarAllowlist.findOne({
      webinarId,
      type,
      value: value.toLowerCase().trim(),
    });
    return entry !== null;
  }

  /**
   * Add entries to the allowlist. Ignores duplicates.
   * Returns the count of new entries added.
   */
  static async addEntries(
    webinarId: string,
    type: AllowlistType,
    values: string[],
  ): Promise<number> {
    await dbConnect();

    const normalizedValues = values.map((v) => v.toLowerCase().trim()).filter((v) => v.length > 0);

    if (normalizedValues.length === 0) {
      return 0;
    }

    const docs = normalizedValues.map((value) => ({
      webinarId,
      type,
      value,
    }));

    try {
      const result = await WebinarAllowlist.insertMany(docs, { ordered: false });
      return result.length;
    } catch (error: unknown) {
      // Handle duplicate key errors - some entries already exist
      if (typeof error === "object" && error !== null && "insertedDocs" in error) {
        return (error as { insertedDocs?: unknown[] }).insertedDocs?.length ?? 0;
      }
      // If it's a bulk write error with some successes
      if (
        typeof error === "object" &&
        error !== null &&
        "result" in error &&
        typeof (error as { result?: { nInserted?: number } }).result?.nInserted === "number"
      ) {
        return (error as { result: { nInserted: number } }).result.nInserted;
      }
      throw error;
    }
  }

  /**
   * Remove an entry from the allowlist.
   */
  static async removeEntry(
    webinarId: string,
    type: AllowlistType,
    value: string,
  ): Promise<boolean> {
    await dbConnect();
    const result = await WebinarAllowlist.deleteOne({
      webinarId,
      type,
      value: value.toLowerCase().trim(),
    });
    return result.deletedCount > 0;
  }

  /**
   * Clear all entries of a specific type for a webinar.
   */
  static async clearByType(webinarId: string, type: AllowlistType): Promise<number> {
    await dbConnect();
    const result = await WebinarAllowlist.deleteMany({ webinarId, type });
    return result.deletedCount;
  }

  /**
   * Clear all entries for a webinar.
   */
  static async clearAll(webinarId: string): Promise<number> {
    await dbConnect();
    const result = await WebinarAllowlist.deleteMany({ webinarId });
    return result.deletedCount;
  }

  /**
   * Get all entries for a webinar.
   */
  static async getEntries(
    webinarId: string,
    type?: AllowlistType,
    limit?: number,
  ): Promise<Pick<IWebinarAllowlistDocument, "value" | "createdAt">[]> {
    await dbConnect();
    const filter: { webinarId: string; type?: AllowlistType } = { webinarId };
    if (type) {
      filter.type = type;
    }
    // The limit is applied by the database, so a huge list is never loaded whole.
    const query = WebinarAllowlist.find(filter).sort({ createdAt: -1 }).select("value createdAt");
    if (limit) query.limit(limit);
    return await query.lean<Pick<IWebinarAllowlistDocument, "value" | "createdAt">[]>();
  }

  /**
   * Get entry counts for a webinar.
   */
  static async getStats(webinarId: string): Promise<IAllowlistStats> {
    await dbConnect();
    const [stats] = await WebinarAllowlist.aggregate([
      { $match: { webinarId } },
      {
        $group: {
          _id: null,
          emails: {
            $sum: { $cond: [{ $eq: ["$type", AllowlistType.Email] }, 1, 0] },
          },
          phones: {
            $sum: { $cond: [{ $eq: ["$type", AllowlistType.Phone] }, 1, 0] },
          },
        },
      },
    ]);

    return stats || { emails: 0, phones: 0 };
  }
}
