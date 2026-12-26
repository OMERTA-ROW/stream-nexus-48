import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => ({ meta: [{ title: "Reset password — OmniCast" }, { name: "robots", content: "noindex" }] }),
  component: ResetPassword,
});

function ResetPassword() {
  const [recoveryUserId, setRecoveryUserId] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [message, setMessage] = useState("Open the password reset link from your email.");
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" && session?.user.id) {
        setRecoveryUserId(session.user.id);
        setMessage("Choose a new password.");
      } else if (event === "SIGNED_OUT") {
        setRecoveryUserId(null);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!recoveryUserId || busy) return;
    if (password !== confirm) {
      setMessage("The passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || identity.user?.id !== recoveryUserId) {
        throw new Error("Your recovery session has expired. Request a new reset link.");
      }
      const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError || !assurance.currentLevel || !assurance.nextLevel) {
        throw new Error("Could not check two-step sign-in. Please try again.");
      }
      if (assurance.currentLevel !== "aal2" && assurance.nextLevel === "aal2") {
        if (!code.trim()) {
          setNeedsCode(true);
          setMessage("Enter the code from your authenticator app.");
          return;
        }
        const { data: factors, error: factorError } = await supabase.auth.mfa.listFactors();
        const factor = factors?.totp.find((item) => item.status === "verified");
        if (factorError || !factor) {
          throw new Error("A verified authenticator is required. Contact your account administrator.");
        }
        const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
        setCode("");
        if (error) throw new Error("The two-step code was not accepted. Try again.");
      }
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw new Error("The password could not be updated. Check the reset link and try again.");
      setPassword("");
      setConfirm("");
      setComplete(true);
      setRecoveryUserId(null);
      setMessage("Password updated. You can now sign in.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Password reset failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm space-y-4">
        <h1 className="text-2xl font-semibold">Reset your OmniCast password</h1>
        <p role="status" className="text-sm text-muted-foreground">{message}</p>
        {recoveryUserId && !complete && (
          <form onSubmit={submit} className="space-y-3">
            <label className="block text-sm">New password
              <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
            </label>
            <label className="block text-sm">Confirm password
              <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            </label>
            {needsCode && (
              <label className="block text-sm">Authenticator code
                <Input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
              </label>
            )}
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? "Please wait..." : "Save password"}
            </Button>
          </form>
        )}
        <Link to="/auth" className="text-sm text-primary hover:underline">Return to sign in</Link>
      </div>
    </div>
  );
}
