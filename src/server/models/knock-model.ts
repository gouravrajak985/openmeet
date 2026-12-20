import mongoose, { Schema } from "mongoose";

// Someone asking to join a locked meeting, from the moment they ask until a host answers.
export enum KnockStatus {
  Waiting = "waiting",
  Admitted = "admitted",
  Denied = "denied",
  Cancelled = "cancelled",
}

export interface KnockRecord {
  _id: mongoose.Types.ObjectId;
  roomId: string;
  // Held only by the knocker's page; it proves ownership when polling or cancelling.
  secret: string;
  name: string;
  status: KnockStatus;
  // Room token handed to the knocker once admitted; issued once and reused on later polls.
  token: string | null;
  lastSeenAt: Date;
  decidedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<KnockRecord>(
  {
    roomId: { type: String, required: true },
    secret: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    status: { type: String, enum: Object.values(KnockStatus), default: KnockStatus.Waiting },
    token: { type: String, default: null },
    lastSeenAt: { type: Date, default: () => new Date() },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// The host's live waiting list.
schema.index({ roomId: 1, status: 1, lastSeenAt: -1 });
// Housekeeping only: a knock whose page stopped checking in a day ago is long gone.
schema.index({ lastSeenAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export const Knock =
  (mongoose.models.Knock as mongoose.Model<KnockRecord>) ||
  mongoose.model<KnockRecord>("Knock", schema);
