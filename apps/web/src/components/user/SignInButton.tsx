import { Button } from "@/components/ui/button";
import { useIdentityProvider } from "@/hooks/useIdentityProvider";
import { signIn } from "@/lib/authClient";

export function SignInButton() {
  const { configured, passwordSignInEnabled, isPending } = useIdentityProvider();
  if (isPending || (!configured && passwordSignInEnabled)) return null;

  // Without a registered OIDC client the redirect lands on Keycloak's own
  // error page, off-site. Saying so here keeps the explanation next to the
  // control that would otherwise fail.
  if (!configured) {
    return (
      <span
        className="text-sm text-muted-foreground"
        title="No OIDC client is registered for this deployment"
      >
        Sign-in unavailable
      </span>
    );
  }

  return (
    <Button size="sm" onClick={() => signIn()} className="px-5">
      Sign In
    </Button>
  );
}
