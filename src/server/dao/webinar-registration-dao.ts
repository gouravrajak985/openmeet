import { dbConnect } from "@/server/utils/db-connect";
import WebinarRegistration, {
  IWebinarRegistrationDocument,
  RegistrationStatus,
} from "@/server/models/webinar-registration";
import { QueryFilter, QuerySelect } from "@/server/types/dao.types";

export interface ICreateRegistrationInput {
  webinarId: string;
  userId?: string | null;
  name: string;
  email?: string | null;
  phone?: string | null;
  status?: RegistrationStatus;
}

export interface IRegistrationStats {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
}

export class WebinarRegistrationDao {
  /**
   * Creates a new webinar registration.
   * Returns null if registration already exists (unique constraint).
   */
  static async createRegistration(
    data: ICreateRegistrationInput,
  ): Promise<IWebinarRegistrationDocument | null> {
    await dbConnect();
    try {
      const registration = new WebinarRegistration({
        ...data,
        status: data.status ?? RegistrationStatus.Pending,
        registeredAt: new Date(),
      });
      return await registration.save();
    } catch (error: unknown) {
      // Handle duplicate key error (user already registered)
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: number }).code === 11000
      ) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Get a single registration by filter.
   */
  static async getRegistration(
    filter: QueryFilter<IWebinarRegistrationDocument>,
    select?: QuerySelect,
  ): Promise<IWebinarRegistrationDocument | null> {
    await dbConnect();
    let query = WebinarRegistration.findOne(filter);
    if (select) {
      query = query.select(select);
    }
    return await query;
  }

  /**
   * Get registration by webinar and user ID.
   */
  static async getRegistrationByUser(
    webinarId: string,
    userId: string,
  ): Promise<IWebinarRegistrationDocument | null> {
    await dbConnect();
    return await WebinarRegistration.findOne({ webinarId, userId });
  }

  /**
   * Get registration by webinar and phone number.
   */
  static async getRegistrationByPhone(
    webinarId: string,
    phone: string,
  ): Promise<IWebinarRegistrationDocument | null> {
    await dbConnect();
    return await WebinarRegistration.findOne({ webinarId, phone });
  }

  /**
   * Get registration by webinar and email.
   */
  static async getRegistrationByEmail(
    webinarId: string,
    email: string,
  ): Promise<IWebinarRegistrationDocument | null> {
    await dbConnect();
    return await WebinarRegistration.findOne({ webinarId, email: email.toLowerCase() });
  }

  /**
   * Get all registrations for a webinar.
   */
  static async getWebinarRegistrations(
    webinarId: string,
    status?: RegistrationStatus,
  ): Promise<IWebinarRegistrationDocument[]> {
    await dbConnect();
    const filter: QueryFilter<IWebinarRegistrationDocument> = { webinarId };
    if (status) {
      filter.status = status;
    }
    return await WebinarRegistration.find(filter).sort({ registeredAt: -1 });
  }

  /**
   * Get registration statistics for a webinar.
   */
  static async getRegistrationStats(webinarId: string): Promise<IRegistrationStats> {
    await dbConnect();
    const [stats] = await WebinarRegistration.aggregate([
      { $match: { webinarId } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          pending: {
            $sum: { $cond: [{ $eq: ["$status", RegistrationStatus.Pending] }, 1, 0] },
          },
          approved: {
            $sum: { $cond: [{ $eq: ["$status", RegistrationStatus.Approved] }, 1, 0] },
          },
          rejected: {
            $sum: { $cond: [{ $eq: ["$status", RegistrationStatus.Rejected] }, 1, 0] },
          },
        },
      },
    ]);

    return stats || { total: 0, pending: 0, approved: 0, rejected: 0 };
  }

  /**
   * Approve a registration.
   */
  static async approveRegistration(
    registrationId: string,
    approvedBy: string,
  ): Promise<IWebinarRegistrationDocument | null> {
    await dbConnect();
    return await WebinarRegistration.findByIdAndUpdate(
      registrationId,
      {
        $set: {
          status: RegistrationStatus.Approved,
          approvedAt: new Date(),
          approvedBy,
          rejectedAt: null,
          rejectedBy: null,
        },
      },
      { new: true },
    );
  }

  /**
   * Reject a registration.
   */
  static async rejectRegistration(
    registrationId: string,
    rejectedBy: string,
  ): Promise<IWebinarRegistrationDocument | null> {
    await dbConnect();
    return await WebinarRegistration.findByIdAndUpdate(
      registrationId,
      {
        $set: {
          status: RegistrationStatus.Rejected,
          rejectedAt: new Date(),
          rejectedBy,
          approvedAt: null,
          approvedBy: null,
        },
      },
      { new: true },
    );
  }

  /**
   * Get registration by ID.
   */
  static async getRegistrationById(
    registrationId: string,
  ): Promise<IWebinarRegistrationDocument | null> {
    await dbConnect();
    return await WebinarRegistration.findById(registrationId);
  }
}
