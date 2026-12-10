"use client";

import { createClient } from "@/utils/supabase/client";

export function SignOut() {
  return (
    <button
      className="btn text-xs"
      onClick={async () => {
        await createClient().auth.signOut();
        // A full navigation drops cached private pages before the browser's Back button can show them.
        window.location.assign("/login");
      }}
    >
      Sign out
    </button>
  );
}
