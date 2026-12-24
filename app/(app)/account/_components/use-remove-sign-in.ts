"use client";

import { useClerk, useReverification, useUser } from "@clerk/nextjs";
import { useRouter } from "next/navigation";

/**
 * D5 step 2: remove the sign-in and leave. Call it only when we hold no data for this user.
 * Resolves to false when the sign-in is still there; trying again is safe.
 */
export function useRemoveSignIn(): () => Promise<boolean> {
  const { user } = useUser();
  const { signOut } = useClerk();
  const router = useRouter();
  // Clerk may ask for a fresh sign-in before it deletes a user; this shows that prompt.
  const deleteUser = useReverification(async () => {
    if (!user) throw new Error("no signed-in user");
    await user.delete();
    return true;
  });

  return async () => {
    try {
      await deleteUser();
    } catch {
      return false;
    }
    try {
      await signOut({ redirectUrl: "/" });
    } catch {
      // The identity IS deleted; the session is dead either way, so leave the app.
      router.push("/");
    }
    return true;
  };
}
