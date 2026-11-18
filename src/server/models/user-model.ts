import mongoose, { Schema } from "mongoose";
import { config } from "../utils/config";

export interface IWallet {
  coins: number;
}

export interface IUser {
  email: string;
  name: string;
  image?: string;
  googleId: string;
  wallet: IWallet;
  createdAt: Date;
  updatedAt: Date;
}

export interface IUserDocument extends mongoose.Document {
  email: string;
  name: string;
  image?: string;
  googleId: string;
  wallet: IWallet;
  createdAt: Date;
  updatedAt: Date;
}

const WalletSchema = new Schema<IWallet>(
  {
    coins: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { _id: false },
);

const UserSchema = new Schema<IUserDocument>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    image: {
      type: String,
      default: null,
    },
    googleId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    wallet: {
      type: WalletSchema,
      default: () => ({ coins: 0 }),
    },
  },
  {
    timestamps: true,
  },
);

if (config.NODE_ENV === "development" && mongoose.models.User) {
  delete mongoose.models.User;
}

export default mongoose.models.User || mongoose.model<IUserDocument>("User", UserSchema);
