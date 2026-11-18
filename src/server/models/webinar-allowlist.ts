import mongoose from "mongoose";
import { config } from "../utils/config";

export enum AllowlistType {
  Email = "email",
  Phone = "phone",
}

export interface IWebinarAllowlist {
  webinarId: string;
  type: AllowlistType;
  value: string;
  createdAt?: Date;
}

export interface IWebinarAllowlistDocument extends mongoose.Document {
  webinarId: string;
  type: AllowlistType;
  value: string;
  createdAt: Date;
}

const WebinarAllowlistSchema = new mongoose.Schema<IWebinarAllowlistDocument>(
  {
    webinarId: {
      type: String,
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: Object.values(AllowlistType),
      required: true,
    },
    value: {
      type: String,
      required: true,
      trim: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

// Fast lookup: is this email/phone pre-approved for this webinar?
WebinarAllowlistSchema.index({ webinarId: 1, type: 1, value: 1 }, { unique: true });

if (config.NODE_ENV === "development" && mongoose.models.WebinarAllowlist) {
  delete mongoose.models.WebinarAllowlist;
}

export default mongoose.models.WebinarAllowlist ||
  mongoose.model<IWebinarAllowlistDocument>("WebinarAllowlist", WebinarAllowlistSchema);
