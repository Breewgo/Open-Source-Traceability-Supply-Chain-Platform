import LoginScreen from "@/components/LoginScreen";

// The login form creates its Supabase connection in the browser. Don't pass one
// from here: this page renders on the server, where there is no browser client.
export default function LoginPage() {
    return <LoginScreen />;
}
