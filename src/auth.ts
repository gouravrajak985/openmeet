import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { dbConnect } from "@/server/utils/db-connect";
import User from "@/server/models/user-model";

export const { handlers, signIn, signOut, auth } = NextAuth({
  basePath: "/api/v1/auth",
  trustHost: true,
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
  ],
  callbacks: {
    async signIn({ user, account }) {
      if (account?.provider === "google") {
        try {
          await dbConnect();

          // Check if user exists, if not create one
          const existingUser = await User.findOne({ googleId: account.providerAccountId });

          if (!existingUser) {
            await User.create({
              email: user.email,
              name: user.name,
              image: user.image,
              googleId: account.providerAccountId,
              wallet: { coins: 0 },
            });
          } else {
            // Update user info if changed
            await User.findOneAndUpdate(
              { googleId: account.providerAccountId },
              {
                name: user.name,
                image: user.image,
              },
            );
          }

          return true;
        } catch (error) {
          console.error("Error during sign in:", error);
          return false;
        }
      }
      return true;
    },
    async jwt({ token, account }) {
      if (account?.providerAccountId) {
        token.googleId = account.providerAccountId;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.googleId) {
        try {
          await dbConnect();
          const dbUser = await User.findOne({ googleId: token.googleId });
          if (dbUser) {
            session.user.id = dbUser._id.toString();
            session.user.wallet = dbUser.wallet;
          }
        } catch (error) {
          console.error("Error fetching user in session:", error);
        }
      }
      return session;
    },
  },
  pages: {
    signIn: "/dashboard",
  },
});
