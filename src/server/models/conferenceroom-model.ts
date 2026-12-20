import mongoose, { Schema } from "mongoose";
import { config } from "../utils/config";
import {
  ConferenceRoomType,
  IConferenceRoomDocument,
  JoinType,
  RegistrationMethod,
  StatusType,
} from "../types/conferenceroom.types";

const ConferenceRoomSchema = new Schema<IConferenceRoomDocument>(
  {
    roomId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    roomCode: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    passcode: {
      type: String,
      default: null,
    },
    status: {
      type: String,
      enum: Object.values(StatusType),
      default: StatusType.Scheduled,
    },
    type: {
      type: String,
      enum: Object.values(ConferenceRoomType),
      default: ConferenceRoomType.Meeting,
    },
    joinType: {
      type: String,
      enum: Object.values(JoinType),
      default: null,
    },
    registrationMethod: {
      type: String,
      enum: Object.values(RegistrationMethod),
      default: null,
    },
    isRecording: {
      type: Boolean,
      default: false,
    },
    isTranscription: {
      type: Boolean,
      default: false,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    createdBy: {
      type: String,
      default: null,
      index: true,
    },
    // Meetings only: newcomers who open the link wait in the waiting room until a host lets them in.
    locked: {
      type: Boolean,
      default: false,
    },
    // API client name shown on the brand screen (no camera on, nothing shared).
    brandName: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

if (config.NODE_ENV === "development" && mongoose.models.ConferenceRoom) {
  delete mongoose.models.ConferenceRoom;
}

export default mongoose.models.ConferenceRoom ||
  mongoose.model<IConferenceRoomDocument>("ConferenceRoom", ConferenceRoomSchema);
