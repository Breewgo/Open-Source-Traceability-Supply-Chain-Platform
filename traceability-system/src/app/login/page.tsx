import LoginScreen from "@/components/LoginScreen";
import { supabase } from "@/lib/supabase";

export default function LoginPage() {
  return <LoginScreen client={supabase} />;
}
