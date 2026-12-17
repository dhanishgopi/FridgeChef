import "react-native-url-polyfill/auto";
import { createClient } from "@supabase/supabase-js";
import AsyncStorage from "@react-native-async-storage/async-storage";
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
export const cloud =
  url && key
    ? createClient(url, key, {
        auth: {
          storage: AsyncStorage,
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      })
    : null;
export async function aiHeaders() {
  const session = (await cloud?.auth.getSession())?.data.session;
  if (!session) throw Error("Sign in under Account first.");
  return {
    "Content-Type": "application/json",
    Authorization: "Bearer " + session.access_token,
  };
}
