import mongoose from "mongoose";
import { config } from "../utils/config";

export enum RegistrationStatus {
  Pending = "pending",
  Approved = "approved",
  Rejected = "rejected",
}

export interface IWebinarRegistration {
  webinarId: string;
  userId?: string | null;
  name: string;
  email?: string | null;
  phone?: string | null;
  status: RegistrationStatus;
  registeredAt: Date;
  approvedAt?: Date;
  approvedBy?: string;
  rejectedAt?: Date;
  rejectedBy?: string;
}

export interface IWebinarRegistrationDocument extends mongoose.Document {
  webinarId: string;
  userId?: string | null;
  name: string;
  email?: string | null;
  phone?: string | null;
  status: RegistrationStatus;
  registeredAt: Date;
  approvedAt?: Date;
  approvedBy?: string;
  rejectedAt?: Date;
  rejectedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const WebinarRegistrationSchema = new mongoose.Schema<IWebinarRegistrationDocument>(
  {
    webinarId: {
      type: String,
      required: true,
      index: true,
    },
    userId: {
      type: String,
      default: null,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      default: null,
      trim: true,
      lowercase: true,
    },
    phone: {
      type: String,
      default: null,
      trim: true,
    },
    status: {
      type: String,
      enum: Object.values(RegistrationStatus),
      default: RegistrationStatus.Pending,
      index: true,
    },
    registeredAt: {
      type: Date,
      default: Date.now,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    approvedBy: {
      type: String,
      default: null,
    },
    rejectedAt: {
      type: Date,
      default: null,
    },
    rejectedBy: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

// One registration per user per webinar (for Google registrations)
WebinarRegistrationSchema.index(
  { webinarId: 1, userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $ne: null } } },
);
// Index for email lookups within a webinar
WebinarRegistrationSchema.index({ webinarId: 1, email: 1 });
// One registration per phone per webinar (for phone registrations)
WebinarRegistrationSchema.index(
  { webinarId: 1, phone: 1 },
  { unique: true, partialFilterExpression: { phone: { $ne: null } } },
);

if (config.NODE_ENV === "development" && mongoose.models.WebinarRegistration) {
  delete mongoose.models.WebinarRegistration;
}

export default mongoose.models.WebinarRegistration ||
  mongoose.model<IWebinarRegistrationDocument>("WebinarRegistration", WebinarRegistrationSchema);
