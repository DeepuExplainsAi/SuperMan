import { redirect } from "next/navigation";
import { APP_HOME } from "@/lib/supabase/config";

/** The desktop app has no landing page: the root opens the workspace. */
export default function Root() {
  redirect(APP_HOME);
}
