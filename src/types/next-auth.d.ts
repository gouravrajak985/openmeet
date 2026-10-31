import { DefaultSession } from "next-auth";
import { IWallet } from "@/server/models/user-model";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      wallet: IWallet;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    googleId?: string;
  }
}
